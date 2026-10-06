package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

type PasswordChangeRepository struct {
	db *sqlx.DB
}

var _ application.PasswordChangeStore = (*PasswordChangeRepository)(nil)

func NewPasswordChangeRepository(db *sqlx.DB) *PasswordChangeRepository {
	return &PasswordChangeRepository{db: db}
}

func (r *PasswordChangeRepository) Change(ctx context.Context, change application.PasswordChange) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("password change transaction failed")
	}
	defer func() { _ = tx.Rollback() }()

	userID, err := lockActivePasswordChangeSession(ctx, tx, change.SessionTokenHash)
	if errors.Is(err, sql.ErrNoRows) {
		if err := insertPasswordChangeEvent(ctx, tx, nil, "failure", change.RequestID); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return errors.New("password change failure commit failed")
		}
		return application.ErrUnauthenticated
	}
	if err != nil {
		return err
	}

	result, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = $1 WHERE id = $2`, change.PasswordHash, userID)
	if err != nil {
		return errors.New("password change user update failed")
	}
	updated, err := result.RowsAffected()
	if err != nil || updated != 1 {
		return errors.New("password change user is unavailable")
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID); err != nil {
		return errors.New("password change session revocation failed")
	}
	if err := insertPasswordChangeEvent(ctx, tx, &userID, "success", change.RequestID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return errors.New("password change commit failed")
	}
	return nil
}

func (r *PasswordChangeRepository) RecordFailure(
	ctx context.Context,
	failure application.PasswordChangeFailure,
) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return errors.New("password change failure transaction failed")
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
		return errors.New("password change failure commit failed")
	}
	return nil
}

type passwordChangeQueryer interface {
	GetContext(context.Context, any, string, ...any) error
}

func lockActivePasswordChangeSession(
	ctx context.Context,
	tx *sqlx.Tx,
	tokenHash application.TokenHash,
) (string, error) {
	return queryActivePasswordChangeUser(ctx, tx, tokenHash, " FOR UPDATE OF s")
}

func activePasswordChangeUser(
	ctx context.Context,
	tx *sqlx.Tx,
	tokenHash application.TokenHash,
) (string, error) {
	return queryActivePasswordChangeUser(ctx, tx, tokenHash, "")
}

func queryActivePasswordChangeUser(
	ctx context.Context,
	queryer passwordChangeQueryer,
	tokenHash application.TokenHash,
	lockingClause string,
) (string, error) {
	var userID string
	err := queryer.GetContext(ctx, &userID, `SELECT s.user_id
		FROM sessions AS s
		WHERE s.token_hash = $1
		  AND s.expires_at > statement_timestamp()
		  AND s.created_at > statement_timestamp() - make_interval(days => $2)
		  AND s.last_seen_at > statement_timestamp() - make_interval(days => $3)`+lockingClause, tokenHash[:], sessionAbsoluteDays, sessionIdleDays)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", errors.New("password change session query failed")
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
		return errors.New("password change event insert failed")
	}
	return nil
}
