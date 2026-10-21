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

var _ application.TransferUnitOfWork = (*Repository)(nil)
var _ application.TransferTransaction = (*transferTransaction)(nil)

func (r *Repository) WithinTransferTransaction(ctx context.Context, operation func(application.TransferTransaction) (bool, error)) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransferBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	commit, err := operation(&transferTransaction{ledgerTransaction: &ledgerTransaction{tx: tx}, Store: idempotency.NewPostgresStore(tx)})
	if err != nil {
		return err
	}
	if !commit {
		if err := tx.Rollback(); err != nil {
			return diagnostics.Failure(diagnostics.LedgerTransferReplayRollback, err)
		}
		return nil
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransferCommit, err)
	}
	return nil
}

type transferTransaction struct {
	*ledgerTransaction
	idempotency.Store
}

func (t *transferTransaction) InsertTransfer(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() != domain.TransactionTypeTransfer {
		return errors.New("transfer insert type is invalid")
	}
	return t.insertTransaction(ctx, transaction)
}

func (t *transferTransaction) MarkTransferReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markEditedTransactionReferencesUsed(ctx, transaction)
}
