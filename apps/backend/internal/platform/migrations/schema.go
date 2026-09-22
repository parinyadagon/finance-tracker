package migrations

import (
	"context"
	"database/sql"
	"errors"

	embedded "finance-tracker/apps/api/migrations"
)

type VersionQueryer interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

// SchemaChecker owns the technical migration-version readiness check.
type SchemaChecker struct {
	db VersionQueryer
}

func NewSchemaChecker(db VersionQueryer) *SchemaChecker {
	return &SchemaChecker{db: db}
}

func (c *SchemaChecker) CheckSchema(ctx context.Context) error {
	var current bool
	if err := c.db.QueryRowContext(ctx,
		`SELECT EXISTS (
			SELECT 1 FROM goose_db_version WHERE version_id = $1 AND is_applied
		)`, embedded.LatestVersion).Scan(&current); err != nil {
		return errors.New("schema version is unavailable")
	}
	if !current {
		return errors.New("database migration is required")
	}
	return nil
}
