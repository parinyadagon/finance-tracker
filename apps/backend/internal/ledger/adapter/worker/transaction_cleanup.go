package worker

import (
	"context"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"log/slog"
	"time"
)

// RunTransactionCleanup is driven by the process context, never by HTTP handler
// construction. Each pass is bounded and safe across multiple API instances.
func RunTransactionCleanup(ctx context.Context, store application.TransactionCleanupStore, logger *slog.Logger, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if ctx.Err() != nil {
			return
		}
		started := time.Now()
		batch, cancel := context.WithTimeout(ctx, 5*time.Second)
		count, err := store.CleanupExpiredTransactions(batch, 500)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			logger.Error("transaction_cleanup_failed", "durationMs", time.Since(started).Milliseconds(), "diagnostic", diagnostics.Inspect(err, diagnostics.LedgerTransactionCleanup))
		} else if count > 0 {
			logger.Info("transaction_cleanup_complete", "deletedCount", count, "durationMs", time.Since(started).Milliseconds())
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
