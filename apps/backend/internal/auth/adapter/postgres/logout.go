package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

type LogoutRepository struct {
	db *sqlx.DB
}

var _ application.LogoutStore = (*LogoutRepository)(nil)

func NewLogoutRepository(db *sqlx.DB) *LogoutRepository {
	return &LogoutRepository{db: db}
}

func (r *LogoutRepository) Revoke(
	ctx context.Context,
	tokenHash application.TokenHash,
	requestID string,
) (bool, error) {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return false, errors.New("logout transaction failed")
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	err = tx.GetContext(ctx, &userID, `DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id`, tokenHash[:])
	revoked := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, errors.New("logout session revocation failed")
	}
	var eventUserID any
	outcome := "failure"
	if revoked {
		eventUserID = userID
		outcome = "success"
	}
	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'logout', $2, $3)`, eventUserID, outcome, requestID); err != nil {
		return false, errors.New("logout event insert failed")
	}
	if err := tx.Commit(); err != nil {
		return false, errors.New("logout commit failed")
	}
	return revoked, nil
}
