package postgres

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jackc/pgx/v5/pgconn"
)

func (t *ledgerTransaction) HasAnyAccount(ctx context.Context, ownerID domain.UserID) (bool, error) {
	var exists bool
	if err := t.tx.GetContext(ctx, &exists,
		`SELECT EXISTS (SELECT 1 FROM accounts WHERE user_id = $1)`, ownerID); err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerAccountExistence, err)
	}
	return exists, nil
}

func (t *ledgerTransaction) InsertAccount(
	ctx context.Context,
	account application.AccountDraft,
) (application.AccountResult, error) {
	var row accountRow
	err := t.tx.GetContext(ctx, &row, `INSERT INTO accounts
		(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date)
		VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)
		RETURNING id::text, name, type, opening_balance_minor, opening_balance_minor AS balance_minor,
			to_char(tracking_start_date, 'YYYY-MM-DD') AS tracking_start_date, version`,
		account.OwnerID,
		account.Name.Value(),
		account.Name.ComparisonKey(),
		account.AccountType,
		int64(account.OpeningBalanceMinor),
		account.TrackingStartDate.String(),
	)
	if err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) && pgError.ConstraintName == "accounts_active_name_key" {
			return application.AccountResult{}, application.ErrAccountNameConflict
		}
		return application.AccountResult{}, diagnostics.Failure(diagnostics.LedgerAccountInsert, err)
	}
	return row.result(), nil
}
