package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jackc/pgx/v5/pgconn"
)

var _ application.CategoryLifecycleStore = (*Repository)(nil)

func (r *Repository) WithinCategoryLifecycle(ctx context.Context, operation func(application.CategoryLifecycleTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := operation(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionCommit, err)
	}
	return nil
}
func (t *ledgerTransaction) LockCategoryNames(ctx context.Context, owner domain.UserID, kind domain.CategoryType) error {
	_, err := t.tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))`, "ledger:category-names:"+string(owner)+":"+string(kind))
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerCategoryNameLock, err)
	}
	return nil
}
func (t *ledgerTransaction) CategoryType(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.CategoryType, error) {
	var kind domain.CategoryType
	err := t.tx.GetContext(ctx, &kind, `SELECT type FROM categories WHERE user_id=$1 AND id=$2`, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return "", application.ErrCategoryNotFound
	}
	if err != nil {
		return "", diagnostics.Failure(diagnostics.LedgerCategoryQuery, err)
	}
	return kind, nil
}

type managedCategoryRow struct {
	ID            string `db:"id"`
	Type          string `db:"type"`
	Name          string `db:"name"`
	Color         string `db:"color"`
	Icon          string `db:"icon"`
	Version       int32  `db:"version"`
	Archived      bool   `db:"archived"`
	SystemDefault bool   `db:"system_default"`
	HasBeenUsed   bool   `db:"has_been_used"`
}

const managedCategoryFields = `id::text,type,name,color,icon,version,archived_at IS NOT NULL AS archived,is_system_default AS system_default,first_used_at IS NOT NULL AS has_been_used`

func (r managedCategoryRow) result() application.ManagedCategory {
	return application.ManagedCategory{ID: r.ID, Type: r.Type, Name: r.Name, Color: r.Color, Icon: r.Icon, Version: r.Version, Archived: r.Archived, SystemDefault: r.SystemDefault, HasBeenUsed: r.HasBeenUsed}
}
func (r *Repository) ListManagedCategories(ctx context.Context, owner domain.UserID) ([]application.ManagedCategory, error) {
	var rows []managedCategoryRow
	if err := r.db.SelectContext(ctx, &rows, `SELECT `+managedCategoryFields+` FROM categories WHERE user_id=$1 ORDER BY type,name_normalized,id`, owner); err != nil {
		return nil, diagnostics.Failure(diagnostics.LedgerCategoryQuery, err)
	}
	result := make([]application.ManagedCategory, len(rows))
	for i := range rows {
		result[i] = rows[i].result()
	}
	return result, nil
}
func (r *Repository) ReadManagedCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (application.ManagedCategory, error) {
	var row managedCategoryRow
	err := r.db.GetContext(ctx, &row, `SELECT `+managedCategoryFields+` FROM categories WHERE user_id=$1 AND id=$2`, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return application.ManagedCategory{}, application.ErrCategoryNotFound
	}
	if err != nil {
		return application.ManagedCategory{}, diagnostics.Failure(diagnostics.LedgerCategoryQuery, err)
	}
	return row.result(), nil
}
func categoryWriteError(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.ConstraintName == "categories_active_type_name_key" {
		return application.ErrCategoryNameConflict
	}
	return diagnostics.Failure(diagnostics.LedgerCategoryWrite, err)
}
func (t *ledgerTransaction) InsertCategory(ctx context.Context, owner domain.UserID, kind domain.CategoryType, m domain.CategoryMetadata) (domain.Category, error) {
	var id string
	err := t.tx.GetContext(ctx, &id, `INSERT INTO categories(id,user_id,type,name,name_normalized,color,icon,is_system_default) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,false) RETURNING id::text`, owner, kind, m.Name.Value(), m.Name.ComparisonKey(), m.Color, m.Icon)
	if err != nil {
		return domain.Category{}, categoryWriteError(err)
	}
	return domain.NewCategory(domain.CategoryID(id), owner, kind, m.Name, m.Color, m.Icon, false)
}
func (t *ledgerTransaction) SaveCategoryLifecycle(ctx context.Context, c domain.Category, expected domain.Version) error {
	result, err := t.tx.ExecContext(ctx, `UPDATE categories SET name=$3,name_normalized=$4,color=$5,icon=$6,archived_at=$7,version=$8,updated_at=clock_timestamp() WHERE user_id=$1 AND id=$2 AND version=$9`, c.OwnerID(), c.ID(), c.Name().Value(), c.Name().ComparisonKey(), c.Color(), c.Icon(), c.ArchivedAt(), c.Version(), expected)
	if err != nil {
		return categoryWriteError(err)
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		return diagnostics.Failure(diagnostics.LedgerCategoryWriteInvariant, err)
	}
	return nil
}
func (t *ledgerTransaction) DeleteCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID, expected domain.Version) error {
	result, err := t.tx.ExecContext(ctx, `DELETE FROM categories WHERE user_id=$1 AND id=$2 AND version=$3`, owner, id, expected)
	if err != nil {
		return categoryWriteError(err)
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		return diagnostics.Failure(diagnostics.LedgerCategoryWriteInvariant, err)
	}
	return nil
}
func (t *ledgerTransaction) HasCategoryReferences(ctx context.Context, owner domain.UserID, id domain.CategoryID) (bool, error) {
	var used bool
	err := t.tx.GetContext(ctx, &used, `SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND category_id=$2)`, owner, id)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerCategoryQuery, err)
	}
	return used, nil
}

func (t *ledgerTransaction) HasPreparedCategories(ctx context.Context, owner domain.UserID) (bool, error) {
	var prepared bool
	err := t.tx.GetContext(ctx, &prepared, `SELECT count(DISTINCT type)=2 FROM categories WHERE user_id=$1 AND is_system_default AND archived_at IS NULL`, owner)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerCategoryQuery, err)
	}
	return prepared, nil
}
