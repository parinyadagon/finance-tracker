package postgres

import (
	"context"
	"database/sql"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

// SchemaChecker owns the Ledger-specific side of the Platform readiness boundary.
type SchemaChecker struct {
	db Queryer
}

func NewSchemaChecker(db Queryer) *SchemaChecker {
	return &SchemaChecker{db: db}
}

func (c *SchemaChecker) CheckSchema(ctx context.Context) error {
	rows, err := c.db.QueryContext(ctx, `
		SELECT a.id, a.user_id, a.name, a.name_normalized, a.type,
		       a.opening_balance_minor, a.tracking_start_date, a.first_used_at,
		       a.archived_at, a.version, a.created_at, a.updated_at,
		       c.id, c.user_id, c.type, c.name, c.name_normalized, c.color,
		       c.icon, c.is_system_default, c.first_used_at, c.archived_at,
		       c.version, c.created_at, c.updated_at,
		       t.id, t.user_id, t.type, t.amount_minor, t.source_account_id,
		       t.destination_account_id, t.category_id, t.note, t.occurred_at,
		       t.deleted_at, t.undo_expires_at, t.undo_token_hash, t.version,
		       t.created_at, t.updated_at
		FROM accounts AS a
		LEFT JOIN categories AS c ON false
		LEFT JOIN transactions AS t ON false
		WHERE false`)
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerSchemaQuery, err)
	}
	if err := rows.Close(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerSchemaClose, err)
	}
	return nil
}
