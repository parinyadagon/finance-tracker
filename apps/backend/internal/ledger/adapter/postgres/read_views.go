package postgres

import (
	"context"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionReader = (*Repository)(nil)

func (r *Repository) ListActiveIncomeCategories(ctx context.Context, owner domain.UserID) ([]application.CategoryResult, error) {
	return r.listActiveCategories(ctx, owner, domain.CategoryTypeIncome)
}
func (r *Repository) ListActiveExpenseCategories(ctx context.Context, owner domain.UserID) ([]application.CategoryResult, error) {
	return r.listActiveCategories(ctx, owner, domain.CategoryTypeExpense)
}

func (r *Repository) listActiveCategories(ctx context.Context, owner domain.UserID, kind domain.CategoryType) ([]application.CategoryResult, error) {
	var rows []struct {
		ID      string `db:"id"`
		Name    string `db:"name"`
		Color   string `db:"color"`
		Icon    string `db:"icon"`
		Version int32  `db:"version"`
	}
	if err := r.db.SelectContext(ctx, &rows, `SELECT id::text,name,color,icon,version FROM categories
 WHERE user_id=$1 AND type=$2 AND archived_at IS NULL ORDER BY name_normalized,id`, owner, kind); err != nil {
		operation := diagnostics.Unknown
		switch kind {
		case domain.CategoryTypeIncome:
			operation = diagnostics.LedgerIncomeCategoryQuery
		case domain.CategoryTypeExpense:
			operation = diagnostics.LedgerExpenseCategoryQuery
		}
		return nil, diagnostics.Failure(operation, err)
	}
	results := make([]application.CategoryResult, len(rows))
	for i, row := range rows {
		results[i] = application.CategoryResult{ID: row.ID, Name: row.Name, Color: row.Color, Icon: row.Icon, Version: row.Version}
	}
	return results, nil
}

type transactionRow struct {
	ID                     string    `db:"id"`
	Type                   string    `db:"type"`
	AmountMinor            int64     `db:"amount_minor"`
	SourceAccountID        *string   `db:"source_account_id"`
	SourceAccountName      *string   `db:"source_account_name"`
	DestinationAccountID   *string   `db:"destination_account_id"`
	DestinationAccountName *string   `db:"destination_account_name"`
	CategoryID             *string   `db:"category_id"`
	CategoryName           *string   `db:"category_name"`
	Note                   *string   `db:"note"`
	OccurredAt             time.Time `db:"occurred_at"`
	Version                int32     `db:"version"`
}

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

func (row transactionRow) result() application.TransactionResult {
	return application.TransactionResult{ID: row.ID, Type: row.Type, AmountMinor: row.AmountMinor,
		SourceAccountID: row.SourceAccountID, SourceAccountName: row.SourceAccountName,
		DestinationAccountID: row.DestinationAccountID, DestinationAccountName: row.DestinationAccountName,
		CategoryID: row.CategoryID, CategoryName: row.CategoryName, Note: row.Note, OccurredAt: row.OccurredAt.UTC(), Version: row.Version}
}
