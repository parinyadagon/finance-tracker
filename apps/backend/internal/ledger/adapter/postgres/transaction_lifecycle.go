package postgres

import (
	"context"
	"database/sql"
	"errors"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"time"
)

var _ application.TransactionLifecycleTransaction = (*ledgerTransaction)(nil)
var _ application.TransactionLifecycleUnitOfWork = (*Repository)(nil)
var _ application.TransactionCleanupStore = (*Repository)(nil)

const transactionLifecycleQuery = `SELECT t.id::text,t.type,t.amount_minor,t.source_account_id::text,
 s.name AS source_account_name,t.destination_account_id::text,d.name AS destination_account_name,
 t.category_id::text,c.name AS category_name,t.note,t.occurred_at,t.version,
 t.deleted_at,t.undo_expires_at,t.undo_token_hash,
 (s.archived_at IS NOT NULL) AS source_account_archived,
 (d.archived_at IS NOT NULL) AS destination_account_archived,
 (c.archived_at IS NOT NULL) AS category_archived
 FROM transactions t
 LEFT JOIN accounts s ON s.user_id=t.user_id AND s.id=t.source_account_id
 LEFT JOIN accounts d ON d.user_id=t.user_id AND d.id=t.destination_account_id
 LEFT JOIN categories c ON c.user_id=t.user_id AND c.id=t.category_id
 WHERE t.user_id=$1 AND `

func (r *Repository) WithinTransactionLifecycle(ctx context.Context, fn func(application.TransactionLifecycleTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionLifecycleBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := fn(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionLifecycleCommit, err)
	}
	return nil
}

func (t *ledgerTransaction) lifecycleSnapshot(ctx context.Context, owner domain.UserID, predicate string, value any, lock bool) (application.TransactionLifecycleSnapshot, error) {
	query := transactionLifecycleQuery + predicate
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
		return application.TransactionLifecycleSnapshot{}, diagnostics.Failure(diagnostics.LedgerTransactionLifecycleQuery, err)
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
		return time.Time{}, diagnostics.Failure(diagnostics.LedgerTransactionClockQuery, err)
	}
	return now, nil
}
func (t *ledgerTransaction) DeleteTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID, expected domain.Version, next domain.TransactionLifecycle) (bool, error) {
	hash := next.TokenHash()
	r, err := t.tx.ExecContext(ctx, `UPDATE transactions SET deleted_at=$4,undo_expires_at=$5,undo_token_hash=$6,version=$7,updated_at=clock_timestamp()
	 WHERE user_id=$1 AND id=$2 AND version=$3 AND deleted_at IS NULL`, owner, id, int32(expected), next.DeletedAt(), next.ExpiresAt(), hash[:], int32(next.Version()))
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionDelete, err)
	}
	n, err := r.RowsAffected()
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionDeleteRowsAffected, err)
	}
	return n == 1, nil
}
func (t *ledgerTransaction) RestoreTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID, expected domain.Version, hash [32]byte, next domain.TransactionLifecycle) (bool, error) {
	r, err := t.tx.ExecContext(ctx, `UPDATE transactions SET deleted_at=NULL,undo_expires_at=NULL,undo_token_hash=NULL,version=$5,updated_at=clock_timestamp()
	 WHERE user_id=$1 AND id=$2 AND version=$3 AND undo_token_hash=$4 AND deleted_at IS NOT NULL AND undo_expires_at>clock_timestamp()`, owner, id, int32(expected), hash[:], int32(next.Version()))
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionRestore, err)
	}
	n, err := r.RowsAffected()
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionRestoreRowsAffected, err)
	}
	return n == 1, nil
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
		return 0, diagnostics.Failure(diagnostics.LedgerTransactionCleanup, err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.LedgerTransactionCleanupRowsAffected, err)
	}
	return count, nil
}
