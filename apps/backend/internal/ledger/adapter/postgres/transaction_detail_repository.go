package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

var _ application.TransactionDetailReader = (*Repository)(nil)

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
