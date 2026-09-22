package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jmoiron/sqlx"
)

type Repository struct {
	db *sqlx.DB
}

var (
	_ application.UnitOfWork    = (*Repository)(nil)
	_ application.AccountReader = (*Repository)(nil)
	_ application.Transaction   = (*ledgerTransaction)(nil)
)

func NewRepository(db *sqlx.DB) *Repository {
	return &Repository{db: db}
}

func (r *Repository) WithinTransaction(
	ctx context.Context,
	operation func(application.Transaction) error,
) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("onboarding transaction failed")
	}
	defer func() { _ = tx.Rollback() }()

	if err := operation(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return errors.New("onboarding commit failed")
	}
	return nil
}

func (r *Repository) ListActiveAccounts(
	ctx context.Context,
	ownerID domain.UserID,
) ([]application.AccountResult, error) {
	rows := make([]accountRow, 0)
	if err := r.db.SelectContext(ctx, &rows, `SELECT id::text, name, type,
		opening_balance_minor, to_char(tracking_start_date, 'YYYY-MM-DD') AS tracking_start_date, version
		FROM accounts
		WHERE user_id = $1 AND archived_at IS NULL
		ORDER BY created_at, id`, ownerID); err != nil {
		return nil, errors.New("active account query failed")
	}
	results := make([]application.AccountResult, len(rows))
	for index := range rows {
		results[index] = rows[index].result()
	}
	return results, nil
}

type ledgerTransaction struct {
	tx *sqlx.Tx
}

func (t *ledgerTransaction) LockOwner(ctx context.Context, ownerID domain.UserID) error {
	if _, err := t.tx.ExecContext(ctx,
		`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
		"ledger:onboarding:"+string(ownerID)); err != nil {
		return errors.New("onboarding owner lock failed")
	}
	return nil
}

func (t *ledgerTransaction) HasAnyAccount(ctx context.Context, ownerID domain.UserID) (bool, error) {
	var exists bool
	if err := t.tx.GetContext(ctx, &exists,
		`SELECT EXISTS (SELECT 1 FROM accounts WHERE user_id = $1)`, ownerID); err != nil {
		return false, errors.New("account existence check failed")
	}
	return exists, nil
}

func (t *ledgerTransaction) EnsureCategories(
	ctx context.Context,
	ownerID domain.UserID,
	categories []application.CategorySeed,
) error {
	for _, category := range categories {
		if _, err := t.tx.ExecContext(ctx, `INSERT INTO categories
			(id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (user_id, type, name_normalized) WHERE archived_at IS NULL
			DO NOTHING`,
			ownerID,
			category.Type,
			category.Name,
			category.ComparisonKey,
			category.Color,
			category.Icon,
			category.SystemDefault,
		); err != nil {
			return errors.New("default category preparation failed")
		}
	}
	return nil
}

func (t *ledgerTransaction) InsertAccount(
	ctx context.Context,
	account application.AccountDraft,
) (application.AccountResult, error) {
	var row accountRow
	err := t.tx.GetContext(ctx, &row, `INSERT INTO accounts
		(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date)
		VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)
		RETURNING id::text, name, type, opening_balance_minor,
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
		return application.AccountResult{}, errors.New("first account insert failed")
	}
	return row.result(), nil
}

type accountRow struct {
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
		BalanceMinor:        r.OpeningBalanceMinor,
		TrackingStartDate:   r.TrackingStartDate,
		Version:             r.Version,
	}
}
