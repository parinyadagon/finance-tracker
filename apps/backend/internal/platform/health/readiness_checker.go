package health

import (
	"context"
	"time"

	"finance-tracker/apps/api/internal/platform/diagnostics"
)

type Pinger interface {
	PingContext(context.Context) error
}

type SchemaChecker interface {
	CheckSchema(context.Context) error
}

type Checker struct {
	db      Pinger
	schema  SchemaChecker
	timeout time.Duration
}

func New(db Pinger, schema SchemaChecker, timeout time.Duration) *Checker {
	return &Checker{db: db, schema: schema, timeout: timeout}
}

func (c *Checker) Ready(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	if err := c.db.PingContext(ctx); err != nil {
		return diagnostics.Failure(diagnostics.HealthPing, err)
	}
	return c.schema.CheckSchema(ctx)
}
