package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

type LoginRepository struct {
	db *sqlx.DB
}

var _ application.LoginStore = (*LoginRepository)(nil)

func NewLoginRepository(db *sqlx.DB) *LoginRepository {
	return &LoginRepository{db: db}
}

func (r *LoginRepository) FindAccount(
	ctx context.Context,
	normalizedIdentifier string,
) (application.LoginAccount, error) {
	var row struct {
		UserID       string `db:"user_id"`
		Username     string `db:"username"`
		Email        string `db:"email"`
		PasswordHash string `db:"password_hash"`
	}
	if err := r.db.GetContext(ctx, &row, `SELECT id AS user_id, username, email, password_hash
		FROM users
		WHERE username = $1 OR email_normalized = $1
		LIMIT 1`, normalizedIdentifier); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return application.LoginAccount{}, application.ErrAccountMissing
		}
		return application.LoginAccount{}, diagnostics.Failure(diagnostics.AuthLoginAccountLookup, err)
	}
	return application.LoginAccount{
		UserID: row.UserID, Username: row.Username, Email: row.Email, PasswordHash: row.PasswordHash,
	}, nil
}

func (r *LoginRepository) Authenticate(ctx context.Context, success application.LoginSuccess) (time.Time, error) {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return time.Time{}, diagnostics.Failure(diagnostics.AuthLoginTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	currentHash, err := lockAuthUser(ctx, tx, success.Account.UserID)
	if errors.Is(err, sql.ErrNoRows) {
		return time.Time{}, application.ErrLoginFailed
	}
	if err != nil {
		return time.Time{}, err
	}
	if currentHash != success.Account.PasswordHash {
		return time.Time{}, application.ErrLoginFailed
	}

	if success.PreviousSessionTokenHash != nil {
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = $1`,
			success.PreviousSessionTokenHash[:]); err != nil {
			return time.Time{}, diagnostics.Failure(diagnostics.AuthLoginPreviousSessionRotation, err)
		}
	}
	var expiresAt time.Time
	if err := tx.GetContext(ctx, &expiresAt, `WITH clock AS MATERIALIZED (
		SELECT statement_timestamp() AS created_at
	)
	INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
	SELECT $1, $2, clock.created_at, clock.created_at, clock.created_at + make_interval(days => $3)
	FROM clock RETURNING expires_at`, success.SessionTokenHash[:], success.Account.UserID, sessionAbsoluteDays); err != nil {
		return time.Time{}, diagnostics.Failure(diagnostics.AuthLoginSessionInsert, err)
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'login', 'success', $2)`, success.Account.UserID, success.RequestID); err != nil {
		return time.Time{}, diagnostics.Failure(diagnostics.AuthLoginSuccessEventInsert, err)
	}
	if err := finalizeLoginReservations(ctx, tx, success.Reservations.IDs(), application.RateLimitSuccess); err != nil {
		return time.Time{}, err
	}
	if err := tx.Commit(); err != nil {
		return time.Time{}, diagnostics.Failure(diagnostics.AuthLoginCommit, err)
	}
	return expiresAt, nil
}

func (r *LoginRepository) RecordFailure(ctx context.Context, failure application.LoginFailure) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthLoginFailureTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	if failure.Outcome != "failure" && failure.Outcome != "rate_limited" {
		return diagnostics.Failure(diagnostics.AuthLoginFailureOutcomeInvalid, nil)
	}
	var userID any
	if failure.UserID != "" {
		userID = failure.UserID
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'login', $2, $3)`, userID, failure.Outcome, failure.RequestID); err != nil {
		return diagnostics.Failure(diagnostics.AuthLoginFailureEventInsert, err)
	}
	if err := finalizeLoginReservations(ctx, tx, failure.Reservations.IDs(), application.RateLimitFailure); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.AuthLoginFailureCommit, err)
	}
	return nil
}

func finalizeLoginReservations(
	ctx context.Context,
	tx *sqlx.Tx,
	reservations []application.RateLimitReservationID,
	outcome application.RateLimitOutcome,
) error {
	for _, reservationID := range reservations {
		result, err := tx.ExecContext(ctx, `UPDATE auth_rate_limit_attempts
			SET outcome = $2
			WHERE id = $1 AND outcome = 'pending'`, reservationID, outcome)
		if err != nil {
			return diagnostics.Failure(diagnostics.AuthLoginRateLimitFinalization, err)
		}
		updated, err := result.RowsAffected()
		if err != nil {
			return diagnostics.Failure(diagnostics.AuthLoginRowsAffected, err)
		}
		if updated != 1 {
			return application.ErrRateLimitReservationMissing
		}
	}
	return nil
}
