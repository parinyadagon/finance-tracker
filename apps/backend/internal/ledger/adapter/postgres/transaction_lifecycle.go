package postgres

import (
	"context"
	"database/sql"
	"errors"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"strings"
	"time"
)

var _ application.TransactionLifecycleTransaction = (*ledgerTransaction)(nil)
var _ application.TransactionLifecycleUnitOfWork = (*Repository)(nil)
var _ application.TransactionCleanupStore = (*Repository)(nil)

func (r *Repository) WithinTransactionLifecycle(ctx context.Context, fn func(application.TransactionLifecycleTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("transaction lifecycle begin failed")
	}
	defer func() { _ = tx.Rollback() }()
	if err := fn(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return errors.New("transaction lifecycle commit failed")
	}
	return nil
}

func (t *ledgerTransaction) lifecycleSnapshot(ctx context.Context, owner domain.UserID, predicate string, value any, lock bool) (application.TransactionLifecycleSnapshot, error) {
	query := strings.Replace(transactionDetailQuery, "t.version,", "t.version,t.deleted_at,t.undo_expires_at,t.undo_token_hash,", 1)
	query = strings.Replace(query, "t.id=$2 AND t.deleted_at IS NULL", predicate, 1)
	if lock {
		query += ` FOR UPDATE OF t`
	}
	var row struct {
		transactionRow
		SourceAccountArchived      bool         `db:"source_account_archived"`
		DestinationAccountArchived bool         `db:"destination_account_archived"`
		CategoryArchived           bool         `db:"category_archived"`
		DeletedAt                  sql.NullTime `db:"deleted_at"`
		ExpiresAt                  sql.NullTime `db:"undo_expires_at"`
		Hash                       []byte       `db:"undo_token_hash"`
	}
	if err := t.tx.GetContext(ctx, &row, query, owner, value); errors.Is(err, sql.ErrNoRows) {
		return application.TransactionLifecycleSnapshot{}, application.ErrTransactionNotFound
	} else if err != nil {
		return application.TransactionLifecycleSnapshot{}, errors.New("transaction lifecycle query failed")
	}
	state, err := domain.ReconstituteTransactionLifecycle(domain.Version(row.Version), row.DeletedAt.Time, row.ExpiresAt.Time, row.Hash)
	if err != nil {
		return application.TransactionLifecycleSnapshot{}, err
	}
	return application.TransactionLifecycleSnapshot{Detail: application.TransactionDetailResult{TransactionResult: row.result(), SourceAccountArchived: row.SourceAccountArchived, DestinationAccountArchived: row.DestinationAccountArchived, CategoryArchived: row.CategoryArchived}, Lifecycle: state}, nil
}
func (t *ledgerTransaction) ReadLifecycle(ctx context.Context, owner domain.UserID, id domain.TransactionID, lock bool) (application.TransactionLifecycleSnapshot, error) {
	return t.lifecycleSnapshot(ctx, owner, "t.id=$2", id, lock)
}
func (t *ledgerTransaction) FindUndo(ctx context.Context, owner domain.UserID, hash [32]byte) (application.TransactionLifecycleSnapshot, error) {
	return t.lifecycleSnapshot(ctx, owner, "t.undo_token_hash=$2 AND t.deleted_at IS NOT NULL", hash[:], false)
}
func (t *ledgerTransaction) DatabaseNow(ctx context.Context) (time.Time, error) {
	var now time.Time
	if err := t.tx.GetContext(ctx, &now, `SELECT clock_timestamp()`); err != nil {
		return time.Time{}, errors.New("transaction clock query failed")
	}
	return now, nil
}
func (t *ledgerTransaction) DeleteTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID, expected domain.Version, next domain.TransactionLifecycle) (bool, error) {
	hash := next.TokenHash()
	r, err := t.tx.ExecContext(ctx, `UPDATE transactions SET deleted_at=$4,undo_expires_at=$5,undo_token_hash=$6,version=$7,updated_at=clock_timestamp()
	 WHERE user_id=$1 AND id=$2 AND version=$3 AND deleted_at IS NULL`, owner, id, int32(expected), next.DeletedAt(), next.ExpiresAt(), hash[:], int32(next.Version()))
	if err != nil {
		return false, errors.New("transaction delete failed")
	}
	n, err := r.RowsAffected()
	return n == 1, err
}
func (t *ledgerTransaction) RestoreTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID, expected domain.Version, hash [32]byte, next domain.TransactionLifecycle) (bool, error) {
	r, err := t.tx.ExecContext(ctx, `UPDATE transactions SET deleted_at=NULL,undo_expires_at=NULL,undo_token_hash=NULL,version=$5,updated_at=clock_timestamp()
	 WHERE user_id=$1 AND id=$2 AND version=$3 AND undo_token_hash=$4 AND deleted_at IS NOT NULL AND undo_expires_at>clock_timestamp()`, owner, id, int32(expected), hash[:], int32(next.Version()))
	if err != nil {
		return false, errors.New("transaction restore failed")
	}
	n, err := r.RowsAffected()
	return n == 1, err
}
func (r *Repository) CleanupExpiredTransactions(ctx context.Context, limit int) (int64, error) {
	if limit < 1 || limit > 500 {
		return 0, errors.New("invalid transaction cleanup batch size")
	}
	result, err := r.db.ExecContext(ctx, `WITH expired AS (
	 SELECT id,version FROM transactions WHERE deleted_at IS NOT NULL AND undo_expires_at<=clock_timestamp()
	 ORDER BY undo_expires_at,id LIMIT $1 FOR UPDATE SKIP LOCKED
	) DELETE FROM transactions t USING expired e WHERE t.id=e.id AND t.version=e.version
	 AND t.deleted_at IS NOT NULL AND t.undo_expires_at<=clock_timestamp()`, limit)
	if err != nil {
		return 0, errors.New("transaction cleanup failed")
	}
	return result.RowsAffected()
}
