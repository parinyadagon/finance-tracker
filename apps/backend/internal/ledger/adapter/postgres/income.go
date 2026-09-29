package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

var _ application.IncomeUnitOfWork = (*Repository)(nil)
var _ application.IncomeTransaction = (*incomeTransaction)(nil)

func (r *Repository) WithinIncomeTransaction(ctx context.Context, operation func(application.IncomeTransaction) (bool, error)) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("income transaction failed")
	}
	defer func() { _ = tx.Rollback() }()
	commit, err := operation(&incomeTransaction{ledgerTransaction: &ledgerTransaction{tx: tx}, Store: idempotency.NewPostgresStore(tx)})
	if err != nil {
		return err
	}
	if !commit {
		if err := tx.Rollback(); err != nil {
			return errors.New("income replay rollback failed")
		}
		return nil
	}
	if err := tx.Commit(); err != nil {
		return errors.New("income commit failed")
	}
	return nil
}

type incomeTransaction struct {
	*ledgerTransaction
	idempotency.Store
}

func (t *incomeTransaction) LockIncomeCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.Category, error) {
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
  WHERE user_id=$1 AND id=$2 AND type='income' AND archived_at IS NULL FOR UPDATE`, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.Category{}, application.ErrCategoryNotFound
	}
	if err != nil {
		return domain.Category{}, errors.New("income category lock failed")
	}
	name, err := domain.NewCategoryName(row.Name)
	if err != nil {
		return domain.Category{}, errors.New("income category state is invalid")
	}
	var firstUsedAt *time.Time
	if row.FirstUsedAt.Valid {
		firstUsedAt = &row.FirstUsedAt.Time
	}
	category, err := domain.ReconstituteCategory(domain.CategoryID(row.ID), owner, domain.CategoryTypeIncome, name,
		domain.CategoryColor(row.Color), domain.CategoryIcon(row.Icon), row.SystemDefault, firstUsedAt, nil, domain.Version(row.Version))
	if err != nil {
		return domain.Category{}, errors.New("income category state is invalid")
	}
	return category, nil
}

func (t *incomeTransaction) NextTransactionID(ctx context.Context) (domain.TransactionID, error) {
	var id string
	if err := t.tx.GetContext(ctx, &id, `SELECT gen_random_uuid()::text`); err != nil {
		return "", errors.New("transaction ID allocation failed")
	}
	return domain.NewTransactionID(id)
}

func (t *incomeTransaction) InsertIncome(ctx context.Context, income domain.Transaction) error {
	var note any
	if !income.Note().IsEmpty() {
		note = income.Note().Value()
	}
	_, err := t.tx.ExecContext(ctx, `INSERT INTO transactions
  (id,user_id,type,amount_minor,destination_account_id,category_id,note,occurred_at,version)
  VALUES ($1,$2,'income',$3,$4,$5,$6,$7,$8)`, income.ID(), income.OwnerID(), int64(income.AmountMinor()),
		income.DestinationAccountID(), income.CategoryID(), note, income.OccurredAt(), int32(income.Version()))
	if err != nil {
		return errors.New("income insert failed")
	}
	return nil
}

func (t *incomeTransaction) MarkIncomeReferencesUsed(ctx context.Context, income domain.Transaction) error {
	if _, err := t.tx.ExecContext(ctx, `UPDATE accounts SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, income.OwnerID(), income.DestinationAccountID()); err != nil {
		return errors.New("income account usage marker failed")
	}
	if _, err := t.tx.ExecContext(ctx, `UPDATE categories SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, income.OwnerID(), income.CategoryID()); err != nil {
		return errors.New("income category usage marker failed")
	}
	return nil
}
