package postgres

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionReader = (*Repository)(nil)

func (r *Repository) ListRecentTransactions(ctx context.Context, owner domain.UserID, limit int) ([]application.TransactionResult, error) {
	if limit < 1 || limit > application.RecentTransactionLimit {
		return nil, errors.New("invalid recent transaction limit")
	}
	rows := make([]transactionRow, 0)
	if err := r.db.SelectContext(ctx, &rows, `SELECT t.id::text,t.type,t.amount_minor,t.source_account_id::text,
 s.name AS source_account_name,t.destination_account_id::text,d.name AS destination_account_name,
 t.category_id::text,c.name AS category_name,t.note,t.occurred_at,t.version
 FROM transactions t
 LEFT JOIN accounts s ON s.user_id=t.user_id AND s.id=t.source_account_id
 LEFT JOIN accounts d ON d.user_id=t.user_id AND d.id=t.destination_account_id
 LEFT JOIN categories c ON c.user_id=t.user_id AND c.id=t.category_id
 WHERE t.user_id=$1 AND t.deleted_at IS NULL ORDER BY t.occurred_at DESC,t.id DESC LIMIT $2`, owner, limit); err != nil {
		return nil, diagnostics.Failure(diagnostics.LedgerRecentTransactionQuery, err)
	}
	results := make([]application.TransactionResult, len(rows))
	for i, row := range rows {
		results[i] = row.result()
	}
	return results, nil
}
