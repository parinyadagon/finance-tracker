package postgres

import (
	"context"
	"database/sql"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionEditUnitOfWork = (*Repository)(nil)

func (r *Repository) WithinTransactionEdit(ctx context.Context, operation func(application.TransactionEditTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionEditBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := operation(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionEditCommit, err)
	}
	return nil
}
