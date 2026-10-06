package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jmoiron/sqlx"
)

type RegistrationRepository struct {
	db *sqlx.DB
}

var _ application.RegistrationStore = (*RegistrationRepository)(nil)

func NewRegistrationRepository(db *sqlx.DB) *RegistrationRepository {
	return &RegistrationRepository{db: db}
}

func (r *RegistrationRepository) Register(
	ctx context.Context,
	registration application.SignupRegistration,
) (application.RegisteredUser, error) {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return application.RegisteredUser{}, errors.New("registration transaction failed")
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	if err := tx.GetContext(ctx, &userID, `INSERT INTO users
		(username, email, email_normalized, password_hash)
		VALUES ($1, $2, $3, $4)
		RETURNING id`,
		registration.Username,
		registration.Email,
		registration.EmailComparisonKey,
		registration.PasswordHash,
	); err != nil {
		var pgError *pgconn.PgError
		if errors.As(err, &pgError) {
			switch pgError.ConstraintName {
			case "users_username_key":
				return application.RegisteredUser{}, application.ErrDuplicateUsername
			case "users_email_normalized_key":
				return application.RegisteredUser{}, application.ErrDuplicateEmail
			}
		}
		return application.RegisteredUser{}, errors.New("registration user insert failed")
	}
	var expiresAt time.Time
	if err := tx.GetContext(ctx, &expiresAt, `WITH clock AS MATERIALIZED (
		SELECT statement_timestamp() AS created_at
	)
	INSERT INTO sessions
		(token_hash, user_id, created_at, last_seen_at, expires_at)
	SELECT $1, $2, clock.created_at, clock.created_at, clock.created_at + make_interval(days => $3)
	FROM clock RETURNING expires_at`,
		registration.SessionTokenHash[:], userID, sessionAbsoluteDays); err != nil {
		return application.RegisteredUser{}, errors.New("registration session insert failed")
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'signup', 'success', $2)`, userID, registration.RequestID); err != nil {
		return application.RegisteredUser{}, errors.New("registration security event insert failed")
	}
	result, err := tx.ExecContext(ctx, `UPDATE auth_rate_limit_attempts
		SET outcome = 'success'
		WHERE id = $1 AND outcome = 'pending'`, registration.RateLimitReservationID)
	if err != nil {
		return application.RegisteredUser{}, errors.New("registration rate limit finalization failed")
	}
	updated, err := result.RowsAffected()
	if err != nil || updated != 1 {
		return application.RegisteredUser{}, application.ErrRateLimitReservationMissing
	}
	if err := tx.Commit(); err != nil {
		return application.RegisteredUser{}, errors.New("registration commit failed")
	}
	return application.RegisteredUser{UserID: userID, ExpiresAt: expiresAt}, nil
}

func (r *RegistrationRepository) RecordFailure(ctx context.Context, failure application.SignupFailure) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("signup failure transaction failed")
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(event_type, outcome, request_id)
		VALUES ('signup', 'failure', $1)`, failure.RequestID); err != nil {
		return errors.New("signup failure event insert failed")
	}
	result, err := tx.ExecContext(ctx, `UPDATE auth_rate_limit_attempts
		SET outcome = 'failure'
		WHERE id = $1 AND outcome = 'pending'`, failure.RateLimitReservationID)
	if err != nil {
		return errors.New("signup failure rate limit finalization failed")
	}
	updated, err := result.RowsAffected()
	if err != nil || updated != 1 {
		return application.ErrRateLimitReservationMissing
	}
	if err := tx.Commit(); err != nil {
		return errors.New("signup failure commit failed")
	}
	return nil
}

func (r *RegistrationRepository) RecordRateLimited(ctx context.Context, event application.SignUpRateLimited) error {
	if _, err := r.db.ExecContext(ctx, `INSERT INTO security_events
		(event_type, outcome, request_id)
		VALUES ('signup', 'rate_limited', $1)`, event.RequestID); err != nil {
		return errors.New("signup rate-limit event insert failed")
	}
	return nil
}
