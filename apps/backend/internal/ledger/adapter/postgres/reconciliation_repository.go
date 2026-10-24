package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

var _ application.ReconciliationUnitOfWork = (*Repository)(nil)
var _ application.ReconciliationTransaction = (*reconciliationTransaction)(nil)

func (r *Repository) WithinReconciliation(ctx context.Context, operation func(application.ReconciliationTransaction) (bool, error)) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerReconciliationBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	commit, err := operation(&reconciliationTransaction{ledgerTransaction: &ledgerTransaction{tx: tx}, Store: idempotency.NewPostgresStore(tx)})
	if err != nil {
		return err
	}
	if !commit {
		if err := tx.Rollback(); err != nil {
			return diagnostics.Failure(diagnostics.LedgerReconciliationReplayRollback, err)
		}
		return nil
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerReconciliationCommit, err)
	}
	return nil
}

type reconciliationTransaction struct {
	*ledgerTransaction
	idempotency.Store
}

func (t *reconciliationTransaction) BalanceAt(ctx context.Context, owner domain.UserID, account domain.AccountID, occurredAt time.Time) (domain.BalanceMinor, error) {
	var balance int64
	err := t.tx.GetContext(ctx, &balance, `SELECT (a.opening_balance_minor::numeric + COALESCE((
 SELECT SUM(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END)
 FROM transactions t WHERE t.user_id=a.user_id AND (t.source_account_id=a.id OR t.destination_account_id=a.id)
 AND t.deleted_at IS NULL AND t.occurred_at <= $3
 AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date >= a.tracking_start_date
 ),0))::bigint FROM accounts a WHERE a.user_id=$1 AND a.id=$2`, owner, account, occurredAt)
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.LedgerReconciliationBalanceAt, err)
	}
	return domain.BalanceMinor(balance), nil
}

func (t *reconciliationTransaction) InsertAdjustment(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() != domain.TransactionTypeAdjustment {
		return errors.New("adjustment insert type is invalid")
	}
	return t.insertTransaction(ctx, transaction)
}

func (t *reconciliationTransaction) MarkAdjustmentReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markTransactionReferenceUsage(ctx, transaction)
}
