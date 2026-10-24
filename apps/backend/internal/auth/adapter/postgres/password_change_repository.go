package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

type PasswordChangeRepository struct {
	db *sqlx.DB
}

var _ application.PasswordChangeStore = (*PasswordChangeRepository)(nil)

func NewPasswordChangeRepository(db *sqlx.DB) *PasswordChangeRepository {
	return &PasswordChangeRepository{db: db}
}

func (r *PasswordChangeRepository) CheckActiveSession(ctx context.Context, tokenHash application.TokenHash) error {
	_, err := activePasswordChangeUser(ctx, r.db, tokenHash)
	if errors.Is(err, sql.ErrNoRows) {
		return application.ErrUnauthenticated
	}
	return err
}

func (r *PasswordChangeRepository) Change(ctx context.Context, change application.PasswordChange) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	userID, err := lockActivePasswordChangeSession(ctx, tx, change.SessionTokenHash)
	if errors.Is(err, sql.ErrNoRows) {
		if err := insertPasswordChangeEvent(ctx, tx, nil, "failure", change.RequestID); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return diagnostics.Failure(diagnostics.AuthPasswordChangeFailureCommit, err)
		}
		return application.ErrUnauthenticated
	}
	if err != nil {
		return err
	}

	result, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = $1 WHERE id = $2`, change.PasswordHash, userID)
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeUserUpdate, err)
	}
	updated, err := result.RowsAffected()
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeRowsAffected, err)
	}
	if updated != 1 {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeUserIsUnavailable, nil)
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID); err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeSessionRevocation, err)
	}
	if err := insertPasswordChangeEvent(ctx, tx, &userID, "success", change.RequestID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeCommit, err)
	}
	return nil
}

func (r *PasswordChangeRepository) RecordFailure(
	ctx context.Context,
	failure application.PasswordChangeFailure,
) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeFailureTransaction, err)
	}
	defer func() { _ = tx.Rollback() }()

	var userID *string
	activeUserID, err := activePasswordChangeUser(ctx, tx, failure.SessionTokenHash)
	if err == nil {
		userID = &activeUserID
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err := insertPasswordChangeEvent(ctx, tx, userID, "failure", failure.RequestID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeFailureCommit, err)
	}
	return nil
}

func lockActivePasswordChangeSession(
	ctx context.Context,
	tx *sqlx.Tx,
	tokenHash application.TokenHash,
) (string, error) {
	var userID string
	err := tx.GetContext(ctx, &userID, `SELECT user_id FROM sessions WHERE token_hash = $1`, tokenHash[:])
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
		return "", diagnostics.Failure(diagnostics.AuthPasswordChangeSessionOwnerQuery, err)
	}
	if _, err := lockAuthUser(ctx, tx, userID); err != nil {
		return "", err
	}
	if err := tx.GetContext(ctx, &userID, `SELECT user_id FROM sessions
		WHERE token_hash = $1 AND user_id = $2 FOR UPDATE`, tokenHash[:], userID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", err
		}
		return "", diagnostics.Failure(diagnostics.AuthPasswordChangeSessionLock, err)
	}
	// A separate statement checks session activity with a fresh clock after both lock waits.
	return activePasswordChangeUser(ctx, tx, tokenHash)
}

func activePasswordChangeUser(
	ctx context.Context,
	queryer sqlx.QueryerContext,
	tokenHash application.TokenHash,
) (string, error) {
	var userID string
	err := sqlx.GetContext(ctx, queryer, &userID, `SELECT s.user_id
		FROM sessions AS s
		WHERE s.token_hash = $1
		  AND s.expires_at > statement_timestamp()
		  AND s.created_at > statement_timestamp() - make_interval(days => $2)
		  AND s.last_seen_at > statement_timestamp() - make_interval(days => $3)`, tokenHash[:], sessionAbsoluteDays, sessionIdleDays)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", diagnostics.Failure(diagnostics.AuthPasswordChangeSessionQuery, err)
	}
	return userID, err
}

func insertPasswordChangeEvent(
	ctx context.Context,
	tx *sqlx.Tx,
	userID *string,
	outcome string,
	requestID string,
) error {
	if _, err := tx.ExecContext(ctx, `INSERT INTO security_events
		(user_id, event_type, outcome, request_id)
		VALUES ($1, 'password_change', $2, $3)`, userID, outcome, requestID); err != nil {
		return diagnostics.Failure(diagnostics.AuthPasswordChangeEventInsert, err)
	}
	return nil
}
