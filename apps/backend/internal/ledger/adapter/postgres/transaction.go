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

func (t *ledgerTransaction) NextTransactionID(ctx context.Context) (domain.TransactionID, error) {
	var id string
	if err := t.tx.GetContext(ctx, &id, `SELECT gen_random_uuid()::text`); err != nil {
		return "", diagnostics.Failure(diagnostics.LedgerTransactionIDAllocation, err)
	}
	return domain.NewTransactionID(id)
}

func (t *ledgerTransaction) AccountBalancesWithinRange(ctx context.Context, owner domain.UserID, id domain.AccountID) (bool, error) {
	var withinRange bool
	// RANGE makes entries sharing an instant affect the balance together. Numeric
	// arithmetic keeps both individual sums and the final range comparison exact.
	// There is no current-time cutoff: accepted future entries must remain readable.
	err := t.tx.GetContext(ctx, &withinRange, `WITH account AS (
  SELECT id,user_id,opening_balance_minor::numeric AS opening,tracking_start_date
  FROM accounts WHERE user_id=$1 AND id=$2
), balances AS (
  SELECT a.opening + SUM(CASE WHEN t.destination_account_id=a.id
    THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END)
    OVER (ORDER BY t.occurred_at RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
  FROM account a JOIN transactions t ON t.user_id=a.user_id
    AND (t.destination_account_id=a.id OR t.source_account_id=a.id)
  WHERE t.deleted_at IS NULL
    AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date >= a.tracking_start_date
)
SELECT NOT EXISTS (SELECT 1 FROM balances
  WHERE balance < '-9223372036854775808'::numeric OR balance > '9223372036854775807'::numeric)`, owner, id)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionBalanceRangeQuery, err)
	}
	return withinRange, nil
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

func (t *ledgerTransaction) insertTransaction(ctx context.Context, transaction domain.Transaction) error {
	var note, source, destination, category any
	if transaction.CategoryID() != "" {
		category = transaction.CategoryID()
	}
	if !transaction.Note().IsEmpty() {
		note = transaction.Note().Value()
	}
	if transaction.SourceAccountID() != "" {
		source = transaction.SourceAccountID()
	}
	if transaction.DestinationAccountID() != "" {
		destination = transaction.DestinationAccountID()
	}
	_, err := t.tx.ExecContext(ctx, `INSERT INTO transactions
 (id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at,version)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, transaction.ID(), transaction.OwnerID(), transaction.Type(), int64(transaction.AmountMinor()), source, destination, category, note, transaction.OccurredAt(), int32(transaction.Version()))
	if err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeInsert
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseInsert
		case domain.TransactionTypeTransfer:
			operation = diagnostics.LedgerTransferInsert
		}
		return diagnostics.Failure(operation, err)
	}
	return nil
}

func (t *ledgerTransaction) markTransactionReferencesUsed(ctx context.Context, transaction domain.Transaction, account domain.AccountID) error {
	if _, err := t.tx.ExecContext(ctx, `UPDATE accounts SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, transaction.OwnerID(), account); err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeAccountUsageMarker
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseAccountUsageMarker
		case domain.TransactionTypeTransfer:
			operation = diagnostics.LedgerTransferAccountUsageMarker
		}
		return diagnostics.Failure(operation, err)
	}
	if transaction.CategoryID() == "" {
		return nil
	}
	if _, err := t.tx.ExecContext(ctx, `UPDATE categories SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, transaction.OwnerID(), transaction.CategoryID()); err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeCategoryUsageMarker
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseCategoryUsageMarker
		}
		return diagnostics.Failure(operation, err)
	}
	return nil
}
