package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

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
