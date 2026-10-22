package postgres

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionCleanupStore = (*Repository)(nil)

func (r *Repository) CleanupExpiredTransactions(ctx context.Context, limit int) (int64, error) {
	if limit < 1 || limit > 500 {
		return 0, errors.New("invalid transaction cleanup batch size")
	}
	result, err := r.db.ExecContext(ctx, `WITH expired AS (
	 SELECT id,version FROM transactions WHERE deleted_at IS NOT NULL AND undo_expires_at<=clock_timestamp()
	 ORDER BY undo_expires_at,id LIMIT $1 FOR UPDATE SKIP LOCKED
	) DELETE FROM transactions t USING expired e WHERE t.id=e.id AND t.version=e.version
	 AND t.deleted_at IS NOT NULL AND t.undo_expires_at<=clock_timestamp()`, limit)
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.LedgerTransactionCleanup, err)
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.LedgerTransactionCleanupRowsAffected, err)
	}
	return count, nil
}
