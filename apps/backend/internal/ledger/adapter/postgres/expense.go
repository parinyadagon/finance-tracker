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

var _ application.ExpenseUnitOfWork = (*Repository)(nil)
var _ application.ExpenseTransaction = (*expenseTransaction)(nil)

func (r *Repository) WithinExpenseTransaction(ctx context.Context, operation func(application.ExpenseTransaction) (bool, error)) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerExpenseBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	commit, err := operation(&expenseTransaction{ledgerTransaction: &ledgerTransaction{tx: tx}, Store: idempotency.NewPostgresStore(tx)})
	if err != nil {
		return err
	}
	if !commit {
		if err := tx.Rollback(); err != nil {
			return diagnostics.Failure(diagnostics.LedgerExpenseReplayRollback, err)
		}
		return nil
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerExpenseCommit, err)
	}
	return nil
}

type expenseTransaction struct {
	*ledgerTransaction
	idempotency.Store
}

func (t *expenseTransaction) LockExpenseCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.Category, error) {
	return t.lockCategory(ctx, owner, id, domain.CategoryTypeExpense)
}
func (t *expenseTransaction) InsertExpense(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() != domain.TransactionTypeExpense {
		return errors.New("expense insert type is invalid")
	}
	return t.insertCategorizedTransaction(ctx, transaction)
}
func (t *expenseTransaction) MarkExpenseReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markTransactionReferencesUsed(ctx, transaction, transaction.SourceAccountID())
}
