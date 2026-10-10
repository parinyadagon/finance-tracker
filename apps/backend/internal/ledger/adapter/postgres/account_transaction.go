package postgres

import (
	"context"
	"database/sql"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

var (
	_ application.AccountUnitOfWork  = (*Repository)(nil)
	_ application.AccountReader      = (*Repository)(nil)
	_ application.AccountTransaction = (*ledgerTransaction)(nil)
)

func (r *Repository) WithinTransaction(
	ctx context.Context,
	operation func(application.AccountTransaction) error,
) error {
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

type ledgerTransaction struct {
	tx *sqlx.Tx
}
