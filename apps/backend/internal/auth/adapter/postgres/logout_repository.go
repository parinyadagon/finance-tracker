package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"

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
		return false, diagnostics.Failure(diagnostics.AuthLogoutTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	var userID string
	err = tx.GetContext(ctx, &userID, `DELETE FROM sessions WHERE token_hash = $1 RETURNING user_id`, tokenHash[:])
	revoked := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return false, diagnostics.Failure(diagnostics.AuthLogoutSessionRevocation, err)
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
		return false, diagnostics.Failure(diagnostics.AuthLogoutEventInsert, err)
	}
	if err := tx.Commit(); err != nil {
		return false, diagnostics.Failure(diagnostics.AuthLogoutCommit, err)
	}
	return revoked, nil
}
