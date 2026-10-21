package idempotency

import (
	"context"
	"database/sql"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

// SchemaChecker owns Platform idempotency readiness independently of Ledger.
type SchemaChecker struct{ db Queryer }

func NewSchemaChecker(db Queryer) *SchemaChecker { return &SchemaChecker{db: db} }

func (c *SchemaChecker) CheckSchema(ctx context.Context) error {
	rows, err := c.db.QueryContext(ctx, `SELECT user_id, operation, idempotency_key,
		request_hash, resource_id, response_metadata, created_at, expires_at
		FROM idempotency_records WHERE false`)
	if err != nil {
		return diagnostics.Failure(diagnostics.IdempotencySchemaQuery, err)
	}
	if err := rows.Close(); err != nil {
		return diagnostics.Failure(diagnostics.IdempotencySchemaClose, err)
	}
	return nil
}
