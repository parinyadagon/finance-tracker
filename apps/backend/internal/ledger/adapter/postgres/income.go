package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

var _ application.IncomeUnitOfWork = (*Repository)(nil)
var _ application.IncomeTransaction = (*incomeTransaction)(nil)

func (r *Repository) WithinIncomeTransaction(ctx context.Context, operation func(application.IncomeTransaction) (bool, error)) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerIncomeBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	commit, err := operation(&incomeTransaction{ledgerTransaction: &ledgerTransaction{tx: tx}, Store: idempotency.NewPostgresStore(tx)})
	if err != nil {
		return err
	}
	if !commit {
		if err := tx.Rollback(); err != nil {
			return diagnostics.Failure(diagnostics.LedgerIncomeReplayRollback, err)
		}
		return nil
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerIncomeCommit, err)
	}
	return nil
}

type incomeTransaction struct {
	*ledgerTransaction
	idempotency.Store
}

func (t *incomeTransaction) LockIncomeCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.Category, error) {
	return t.lockCategory(ctx, owner, id, domain.CategoryTypeIncome)
}
func (t *incomeTransaction) InsertIncome(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() != domain.TransactionTypeIncome {
		return errors.New("income insert type is invalid")
	}
	return t.insertCategorizedTransaction(ctx, transaction)
}
func (t *incomeTransaction) MarkIncomeReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markTransactionReferencesUsed(ctx, transaction, transaction.DestinationAccountID())
}
