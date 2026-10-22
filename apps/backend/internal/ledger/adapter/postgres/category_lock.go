package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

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

func (t *ledgerTransaction) lockCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID, kind domain.CategoryType) (domain.Category, error) {
	var row struct {
		ID            string       `db:"id"`
		Name          string       `db:"name"`
		Color         string       `db:"color"`
		Icon          string       `db:"icon"`
		SystemDefault bool         `db:"is_system_default"`
		FirstUsedAt   sql.NullTime `db:"first_used_at"`
		Version       int32        `db:"version"`
	}
	err := t.tx.GetContext(ctx, &row, `SELECT id::text,name,color,icon,is_system_default,first_used_at,version FROM categories
  WHERE user_id=$1 AND id=$2 AND type=$3 AND archived_at IS NULL FOR UPDATE`, owner, id, kind)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Category{}, application.ErrCategoryNotFound
	}
	if err != nil {
		operation := diagnostics.Unknown
		switch kind {
		case domain.CategoryTypeIncome:
			operation = diagnostics.LedgerIncomeCategoryLock
		case domain.CategoryTypeExpense:
			operation = diagnostics.LedgerExpenseCategoryLock
		}
		return domain.Category{}, diagnostics.Failure(operation, err)
	}
	name, err := domain.NewCategoryName(row.Name)
	if err != nil {
		return domain.Category{}, errors.New(string(kind) + " category state is invalid")
	}
	var firstUsedAt *time.Time
	if row.FirstUsedAt.Valid {
		firstUsedAt = &row.FirstUsedAt.Time
	}
	category, err := domain.ReconstituteCategory(domain.CategoryID(row.ID), owner, kind, name,
		domain.CategoryColor(row.Color), domain.CategoryIcon(row.Icon), row.SystemDefault, firstUsedAt, nil, domain.Version(row.Version))
	if err != nil {
		return domain.Category{}, errors.New(string(kind) + " category state is invalid")
	}
	return category, nil
}
