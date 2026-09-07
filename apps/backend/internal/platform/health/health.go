package health

import (
	"context"
	"time"
)

// Pinger is the small, consumer-owned boundary required by infrastructure readiness.
// It is implemented by sqlx.DB and does not introduce a business repository.
type Pinger interface {
	PingContext(context.Context) error
}

type Checker struct {
	db      Pinger
	timeout time.Duration
}

func New(db Pinger, timeout time.Duration) *Checker {
	return &Checker{db: db, timeout: timeout}
}

func (c *Checker) Ready(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	defer cancel()
	return c.db.PingContext(ctx)
}
