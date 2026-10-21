package postgres

import (
	"context"
	"database/sql"
	"encoding/binary"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

type RateLimitRepository struct {
	db *sqlx.DB
}

var _ application.RateLimitReservationStore = (*RateLimitRepository)(nil)

func NewRateLimitRepository(db *sqlx.DB) *RateLimitRepository {
	return &RateLimitRepository{db: db}
}

func (r *RateLimitRepository) Reserve(
	ctx context.Context,
	request application.RateLimitReservationRequest,
) (application.RateLimitDecision, error) {
	windowMicroseconds := request.Window.Microseconds()
	if request.Window%time.Microsecond != 0 {
		windowMicroseconds++
	}

	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return application.RateLimitDecision{}, diagnostics.Failure(diagnostics.AuthRateLimitTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	lockKey := int64(binary.BigEndian.Uint64(request.KeyHash[:8]))
	if _, err := tx.ExecContext(ctx, `SELECT pg_advisory_xact_lock($1)`, lockKey); err != nil {
		return application.RateLimitDecision{}, diagnostics.Failure(diagnostics.AuthRateLimitLock, err)
	}

	const query = `
		WITH clock AS MATERIALIZED (
			SELECT statement_timestamp() AS checked_at
		), active AS MATERIALIZED (
			SELECT attempts.expires_at
			FROM auth_rate_limit_attempts AS attempts
			CROSS JOIN clock
			WHERE attempts.scope = $1
			  AND attempts.key_hash = $2
			  AND attempts.expires_at > clock.checked_at
			  AND (
				attempts.outcome IN ('pending', 'failure')
				OR ($6::boolean AND attempts.outcome = 'success')
			  )
		), capacity AS MATERIALIZED (
			SELECT count(*) AS active_attempts,
			       count(*) < $4::bigint AS allowed,
			       min(expires_at) AS retry_at
			FROM active
		), inserted AS (
			INSERT INTO auth_rate_limit_attempts
				(scope, key_hash, outcome, request_id, attempted_at, expires_at)
			SELECT $1, $2, 'pending', $3, clock.checked_at,
			       clock.checked_at + ($5::bigint * interval '1 microsecond')
			FROM clock
			CROSS JOIN capacity
			WHERE capacity.allowed
			RETURNING id
		)
		SELECT COALESCE((SELECT id::text FROM inserted), '') AS reservation_id,
		       NOT capacity.allowed AS limited,
		       capacity.active_attempts + CASE WHEN capacity.allowed THEN 1 ELSE 0 END AS active_attempts,
		       CASE
			   WHEN capacity.allowed THEN 0
			   ELSE GREATEST(1, ceil(extract(epoch FROM (capacity.retry_at - clock.checked_at))))::bigint
		       END AS retry_after_seconds
		FROM capacity
		CROSS JOIN clock`

	var row struct {
		ReservationID     string `db:"reservation_id"`
		Limited           bool   `db:"limited"`
		ActiveAttempts    int    `db:"active_attempts"`
		RetryAfterSeconds int64  `db:"retry_after_seconds"`
	}
	if err := tx.GetContext(ctx, &row, query,
		request.Scope,
		request.KeyHash[:],
		request.RequestID,
		request.Limit,
		windowMicroseconds,
		request.CountSuccess,
	); err != nil {
		return application.RateLimitDecision{}, diagnostics.Failure(diagnostics.AuthRateLimitReservation, err)
	}
	if err := tx.Commit(); err != nil {
		return application.RateLimitDecision{}, diagnostics.Failure(diagnostics.AuthRateLimitCommit, err)
	}
	return application.RateLimitDecision{
		ReservationID:  application.RateLimitReservationID(row.ReservationID),
		Limited:        row.Limited,
		RetryAfter:     time.Duration(row.RetryAfterSeconds) * time.Second,
		ActiveAttempts: row.ActiveAttempts,
	}, nil
}

func (r *RateLimitRepository) Complete(
	ctx context.Context,
	reservationID application.RateLimitReservationID,
	outcome application.RateLimitOutcome,
) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthRateLimitCompletionTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	var existing application.RateLimitOutcome
	if err := tx.GetContext(ctx, &existing,
		`SELECT outcome FROM auth_rate_limit_attempts WHERE id = $1 FOR UPDATE`, reservationID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return application.ErrRateLimitReservationMissing
		}
		return diagnostics.Failure(diagnostics.AuthRateLimitCompletionLookup, err)
	}

	switch existing {
	case outcome:
	case "pending":
		if _, err := tx.ExecContext(ctx,
			`UPDATE auth_rate_limit_attempts SET outcome = $2 WHERE id = $1`, reservationID, outcome); err != nil {
			return diagnostics.Failure(diagnostics.AuthRateLimitCompletionUpdate, err)
		}
	default:
		return application.ErrRateLimitReservationConflict
	}

	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.AuthRateLimitCompletionCommit, err)
	}
	return nil
}
