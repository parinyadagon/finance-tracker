package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jackc/pgx/v5/pgconn"
)

type lockedAccountRow struct {
	ID                  string       `db:"id"`
	Name                string       `db:"name"`
	AccountType         string       `db:"type"`
	OpeningBalanceMinor int64        `db:"opening_balance_minor"`
	TrackingStartDate   string       `db:"tracking_start_date"`
	FirstUsedAt         sql.NullTime `db:"first_used_at"`
	ArchivedAt          sql.NullTime `db:"archived_at"`
	Version             int32        `db:"version"`
}

func (t *ledgerTransaction) LockAccount(
	ctx context.Context,
	ownerID domain.UserID,
	accountID domain.AccountID,
) (domain.FinancialAccount, error) {
	return t.lockAccount(ctx, ownerID, accountID, false)
}

func (t *ledgerTransaction) lockAccount(ctx context.Context, ownerID domain.UserID, accountID domain.AccountID, includeArchived bool) (domain.FinancialAccount, error) {
	var row lockedAccountRow
	err := t.tx.GetContext(ctx, &row, `SELECT id::text, name, type, opening_balance_minor,
		to_char(tracking_start_date, 'YYYY-MM-DD') AS tracking_start_date, first_used_at, archived_at, version
		FROM accounts WHERE user_id = $1 AND id = $2 AND ($3 OR archived_at IS NULL) FOR UPDATE`,
		ownerID, accountID, includeArchived)
	if errors.Is(err, sql.ErrNoRows) {
		return domain.FinancialAccount{}, application.ErrAccountNotFound
	}
	if err != nil {
		return domain.FinancialAccount{}, diagnostics.Failure(diagnostics.LedgerAccountLock, err)
	}
	name, nameErr := domain.NewAccountName(row.Name)
	accountType, typeErr := domain.ParseAccountType(row.AccountType)
	parsedDate, dateErr := time.Parse("2006-01-02", row.TrackingStartDate)
	if nameErr != nil || typeErr != nil || dateErr != nil {
		return domain.FinancialAccount{}, errors.New("account persistence state is invalid")
	}
	date, err := domain.NewLocalDate(parsedDate.Year(), parsedDate.Month(), parsedDate.Day())
	if err != nil {
		return domain.FinancialAccount{}, errors.New("account persistence date is invalid")
	}
	var firstUsedAt *time.Time
	if row.FirstUsedAt.Valid {
		firstUsedAt = &row.FirstUsedAt.Time
	}
	account, err := domain.ReconstituteFinancialAccount(
		domain.AccountID(row.ID), ownerID, name, accountType, domain.NewOpeningBalanceMinor(row.OpeningBalanceMinor),
		date, firstUsedAt, editNullableTime(row.ArchivedAt), domain.Version(row.Version),
	)
	if err != nil {
		return domain.FinancialAccount{}, errors.New("account persistence state is invalid")
	}
	return account, nil
}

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
