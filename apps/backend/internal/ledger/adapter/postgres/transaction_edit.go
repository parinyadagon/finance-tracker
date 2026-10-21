package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"github.com/jmoiron/sqlx"
)

var _ application.TransactionEditUnitOfWork = (*Repository)(nil)
var _ application.TransactionDetailReader = (*Repository)(nil)
var _ application.TransactionEditTransaction = (*ledgerTransaction)(nil)

func (r *Repository) WithinTransactionEdit(ctx context.Context, operation func(application.TransactionEditTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionEditBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := operation(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionEditCommit, err)
	}
	return nil
}

const transactionDetailQuery = `SELECT t.id::text,t.type,t.amount_minor,t.source_account_id::text,
 s.name AS source_account_name,t.destination_account_id::text,d.name AS destination_account_name,
 t.category_id::text,c.name AS category_name,t.note,t.occurred_at,t.version,
 (s.archived_at IS NOT NULL) AS source_account_archived,
 (d.archived_at IS NOT NULL) AS destination_account_archived,
 (c.archived_at IS NOT NULL) AS category_archived
 FROM transactions t
 LEFT JOIN accounts s ON s.user_id=t.user_id AND s.id=t.source_account_id
 LEFT JOIN accounts d ON d.user_id=t.user_id AND d.id=t.destination_account_id
 LEFT JOIN categories c ON c.user_id=t.user_id AND c.id=t.category_id
 WHERE t.user_id=$1 AND t.id=$2 AND t.deleted_at IS NULL`

func readTransactionDetail(ctx context.Context, q sqlx.QueryerContext, owner domain.UserID, id domain.TransactionID, lock bool) (application.TransactionDetailResult, error) {
	query := transactionDetailQuery
	if lock {
		query += ` FOR UPDATE OF t`
	}
	var row struct {
		transactionRow
		SourceAccountArchived      bool `db:"source_account_archived"`
		DestinationAccountArchived bool `db:"destination_account_archived"`
		CategoryArchived           bool `db:"category_archived"`
	}
	err := sqlx.GetContext(ctx, q, &row, query, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return application.TransactionDetailResult{}, application.ErrTransactionNotFound
	}
	if err != nil {
		return application.TransactionDetailResult{}, diagnostics.Failure(diagnostics.LedgerTransactionDetailQuery, err)
	}
	return application.TransactionDetailResult{TransactionResult: row.result(), SourceAccountArchived: row.SourceAccountArchived, DestinationAccountArchived: row.DestinationAccountArchived, CategoryArchived: row.CategoryArchived}, nil
}
func (r *Repository) ReadTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID) (application.TransactionDetailResult, error) {
	return readTransactionDetail(ctx, r.db, owner, id, false)
}
func (t *ledgerTransaction) ReadTransaction(ctx context.Context, owner domain.UserID, id domain.TransactionID) (application.TransactionDetailResult, error) {
	return readTransactionDetail(ctx, t.tx, owner, id, false)
}
func (t *ledgerTransaction) ReadTransactionForUpdate(ctx context.Context, owner domain.UserID, id domain.TransactionID) (application.TransactionDetailResult, error) {
	return readTransactionDetail(ctx, t.tx, owner, id, true)
}

func (t *ledgerTransaction) LockEditAccount(ctx context.Context, owner domain.UserID, id domain.AccountID) (domain.FinancialAccount, error) {
	return t.lockAccount(ctx, owner, id, true)
}
func (t *ledgerTransaction) LockEditCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.Category, error) {
	var row struct {
		ID       string       `db:"id"`
		Name     string       `db:"name"`
		Type     string       `db:"type"`
		Color    string       `db:"color"`
		Icon     string       `db:"icon"`
		System   bool         `db:"is_system_default"`
		Used     sql.NullTime `db:"first_used_at"`
		Archived sql.NullTime `db:"archived_at"`
		Version  int32        `db:"version"`
	}
	err := t.tx.GetContext(ctx, &row, `SELECT id::text,name,type,color,icon,is_system_default,first_used_at,archived_at,version FROM categories WHERE user_id=$1 AND id=$2 FOR UPDATE`, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Category{}, application.ErrCategoryNotFound
	}
	if err != nil {
		return domain.Category{}, diagnostics.Failure(diagnostics.LedgerEditCategoryLock, err)
	}
	name, err := domain.NewCategoryName(row.Name)
	if err != nil {
		return domain.Category{}, errors.New("edit category state is invalid")
	}
	c, err := domain.ReconstituteCategory(domain.CategoryID(row.ID), owner, domain.CategoryType(row.Type), name, domain.CategoryColor(row.Color), domain.CategoryIcon(row.Icon), row.System, editNullableTime(row.Used), editNullableTime(row.Archived), domain.Version(row.Version))
	if err != nil {
		return domain.Category{}, errors.New("edit category state is invalid")
	}
	return c, nil
}
func editNullableTime(v sql.NullTime) *time.Time {
	if v.Valid {
		return &v.Time
	}
	return nil
}

func (t *ledgerTransaction) UpdateTransaction(ctx context.Context, transaction domain.Transaction) (bool, error) {
	var source, destination, note, category any
	if transaction.CategoryID() != "" {
		category = transaction.CategoryID()
	}
	if transaction.SourceAccountID() != "" {
		source = transaction.SourceAccountID()
	}
	if transaction.DestinationAccountID() != "" {
		destination = transaction.DestinationAccountID()
	}
	if !transaction.Note().IsEmpty() {
		note = transaction.Note().Value()
	}
	result, err := t.tx.ExecContext(ctx, `UPDATE transactions SET type=$3,amount_minor=$4,source_account_id=$5,destination_account_id=$6,
 category_id=$7,note=$8,occurred_at=$9,version=version+1,updated_at=clock_timestamp()
 WHERE user_id=$1 AND id=$2 AND version=$10 AND deleted_at IS NULL`, transaction.OwnerID(), transaction.ID(), transaction.Type(), int64(transaction.AmountMinor()), source, destination, category, note, transaction.OccurredAt(), int32(transaction.Version())-1)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionEditWrite, err)
	}
	n, err := result.RowsAffected()
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionEditRowsAffected, err)
	}
	return n == 1, nil
}
func (t *ledgerTransaction) MarkEditedReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markEditedTransactionReferencesUsed(ctx, transaction)
}
func (t *ledgerTransaction) markEditedTransactionReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() == domain.TransactionTypeTransfer {
		ids := []domain.AccountID{transaction.SourceAccountID(), transaction.DestinationAccountID()}
		if ids[0] > ids[1] {
			ids[0], ids[1] = ids[1], ids[0]
		}
		for _, id := range ids {
			if err := t.markTransactionReferencesUsed(ctx, transaction, id); err != nil {
				return err
			}
		}
		return nil
	}
	account := transaction.DestinationAccountID()
	if transaction.Type() == domain.TransactionTypeExpense {
		account = transaction.SourceAccountID()
	}
	return t.markTransactionReferencesUsed(ctx, transaction, account)
}
