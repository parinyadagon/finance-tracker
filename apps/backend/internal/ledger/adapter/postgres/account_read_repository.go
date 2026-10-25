package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

// Both account state and balance use one statement snapshot. PostgreSQL sums as
// numeric before casting the final balance, so intermediate bigint sums cannot wrap.
const accountSnapshotFields = `a.id::text, a.name, a.type, a.opening_balance_minor,
 to_char(a.tracking_start_date, 'YYYY-MM-DD') AS tracking_start_date, a.version,
 a.first_used_at IS NOT NULL AS has_been_used`

func accountBalanceExpression(cutoff string) string {
	return ` (a.opening_balance_minor::numeric + COALESCE((SELECT SUM(
   CASE WHEN t.destination_account_id = a.id THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END)
   FROM transactions t WHERE t.user_id = a.user_id AND t.deleted_at IS NULL
   AND (t.destination_account_id = a.id OR t.source_account_id = a.id)
   AND t.occurred_at <= ` + cutoff + `
   AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date >= a.tracking_start_date), 0))::bigint AS balance_minor`
}

var accountSnapshotQuery = `SELECT ` + accountSnapshotFields + `, ` + accountBalanceExpression("statement_timestamp()") + ` FROM accounts a WHERE a.user_id = $1 AND a.archived_at IS NULL`

func (t *ledgerTransaction) ReadAccount(ctx context.Context, owner domain.UserID, id domain.AccountID) (application.AccountResult, error) {
	var row accountRow
	err := t.tx.GetContext(ctx, &row, accountSnapshotQuery+` AND a.id=$2`, owner, id)
	if errors.Is(err, sql.ErrNoRows) {
		return application.AccountResult{}, application.ErrAccountNotFound
	}
	if err != nil {
		return application.AccountResult{}, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	return row.result(), nil
}

func (r *Repository) ListActiveAccounts(
	ctx context.Context,
	ownerID domain.UserID,
) ([]application.AccountResult, error) {
	rows := make([]accountRow, 0)
	if err := r.db.SelectContext(ctx, &rows, accountSnapshotQuery+` ORDER BY a.created_at, a.id`, ownerID); err != nil {
		return nil, diagnostics.Failure(diagnostics.LedgerActiveAccountQuery, err)
	}
	results := make([]application.AccountResult, len(rows))
	for index := range rows {
		results[index] = rows[index].result()
	}
	return results, nil
}

type accountRow struct {
	BalanceMinor        int64  `db:"balance_minor"`
	HasBeenUsed         bool   `db:"has_been_used"`
	ID                  string `db:"id"`
	Name                string `db:"name"`
	AccountType         string `db:"type"`
	OpeningBalanceMinor int64  `db:"opening_balance_minor"`
	TrackingStartDate   string `db:"tracking_start_date"`
	Version             int32  `db:"version"`
}

func (r accountRow) result() application.AccountResult {
	return application.AccountResult{
		ID:                  r.ID,
		Name:                r.Name,
		AccountType:         r.AccountType,
		OpeningBalanceMinor: r.OpeningBalanceMinor,
		BalanceMinor:        r.BalanceMinor,
		HasBeenUsed:         r.HasBeenUsed,
		TrackingStartDate:   r.TrackingStartDate,
		Version:             r.Version,
	}
}
