package migrations

import (
	"context"
	"database/sql"

	"finance-tracker/apps/api/internal/platform/diagnostics"
	embedded "finance-tracker/apps/api/migrations"
)

type VersionQueryer interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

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
		return diagnostics.Failure(diagnostics.MigrationSchemaVersionIsUnavailable, err)
	}
	if !current {
		return diagnostics.Failure(diagnostics.MigrationDatabaseMigrationIsRequired, nil)
	}
	return nil
}
