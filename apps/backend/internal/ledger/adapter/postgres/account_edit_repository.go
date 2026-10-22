package postgres

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jackc/pgx/v5/pgconn"
)

func (t *ledgerTransaction) UpdateAccount(
	ctx context.Context,
	account domain.FinancialAccount,
) error {
	result, err := t.tx.ExecContext(ctx, `UPDATE accounts SET
		name = $3, name_normalized = $4, type = $5, opening_balance_minor = $6,
		tracking_start_date = $7, version = version + 1, updated_at = clock_timestamp()
		WHERE user_id = $1 AND id = $2 AND version = $8 AND archived_at IS NULL`,
		account.OwnerID(), account.ID(), account.Name().Value(), account.Name().ComparisonKey(),
		account.Type(), int64(account.OpeningBalanceMinor()), account.TrackingStartDate().String(),
		int32(account.Version())-1)
	if err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) && pgError.ConstraintName == "accounts_active_name_key" {
			return application.ErrAccountNameConflict
		}
		return diagnostics.Failure(diagnostics.LedgerAccountUpdate, err)
	}
	changed, err := result.RowsAffected()
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerAccountUpdateRowsAffected, err)
	}
	if changed != 1 {
		return diagnostics.Failure(diagnostics.LedgerAccountUpdateInvariant, nil)
	}
	return nil
}
