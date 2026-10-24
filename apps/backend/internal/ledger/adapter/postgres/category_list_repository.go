package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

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
