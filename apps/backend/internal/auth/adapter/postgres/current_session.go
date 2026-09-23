package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

type SessionRepository struct {
	db *sqlx.DB
}

var _ application.SessionRepository = (*SessionRepository)(nil)

func NewSessionRepository(db *sqlx.DB) *SessionRepository {
	return &SessionRepository{db: db}
}

func (r *SessionRepository) Current(ctx context.Context, tokenHash application.TokenHash) (application.CurrentSession, error) {
	const query = `
		WITH active_session AS MATERIALIZED (
			SELECT s.token_hash, s.user_id, u.username, u.email, statement_timestamp() AS checked_at
			FROM sessions AS s
			JOIN users AS u ON u.id = s.user_id
			WHERE s.token_hash = $1
			  AND s.expires_at > statement_timestamp()
			  AND s.created_at > statement_timestamp() - interval '30 days'
			  AND s.last_seen_at > statement_timestamp() - interval '7 days'
		), touch AS (
			UPDATE sessions AS s
			SET last_seen_at = active_session.checked_at
			FROM active_session
			WHERE s.token_hash = active_session.token_hash
			  AND s.last_seen_at <= active_session.checked_at - interval '15 minutes'
			RETURNING s.token_hash
		)
		SELECT active_session.user_id, active_session.username, active_session.email
		FROM active_session
		LEFT JOIN touch ON touch.token_hash = active_session.token_hash`

	var current application.CurrentSession
	if err := r.db.GetContext(ctx, &current, query, tokenHash[:]); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return application.CurrentSession{}, application.ErrUnauthenticated
		}
		return application.CurrentSession{}, errors.New("current session query failed")
	}
	return current, nil
}
