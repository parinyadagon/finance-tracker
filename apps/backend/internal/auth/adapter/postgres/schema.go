package postgres

import (
	"context"
	"database/sql"
	"errors"

	embeddedmigrations "finance-tracker/apps/api/migrations"
)

const requiredMigrationVersion int64 = embeddedmigrations.LatestVersion

type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

// SchemaChecker owns the Auth-specific side of the Platform readiness boundary.
type SchemaChecker struct {
	db Queryer
}

func NewSchemaChecker(db Queryer) *SchemaChecker {
	return &SchemaChecker{db: db}
}

func (c *SchemaChecker) CheckSchema(ctx context.Context) error {
	var version int64
	if err := c.db.QueryRowContext(ctx,
		`SELECT COALESCE(MAX(version_id), 0) FROM goose_db_version WHERE is_applied`).Scan(&version); err != nil {
		return errors.New("auth schema version is unavailable")
	}
	if version < requiredMigrationVersion {
		return errors.New("auth schema migration is required")
	}

	rows, err := c.db.QueryContext(ctx, `
		SELECT u.id, u.username, u.email, u.email_normalized, u.password_hash, u.created_at,
		       s.token_hash, s.user_id, s.created_at, s.last_seen_at, s.expires_at,
		       e.id, e.user_id, e.event_type, e.outcome, e.request_id, e.metadata, e.occurred_at,
		       a.id, a.scope, a.key_hash, a.outcome, a.request_id, a.attempted_at, a.expires_at
		FROM users AS u
		LEFT JOIN sessions AS s ON false
		LEFT JOIN security_events AS e ON false
		LEFT JOIN auth_rate_limit_attempts AS a ON false
		WHERE false`)
	if err != nil {
		return errors.New("auth schema columns are unavailable")
	}
	return rows.Close()
}
