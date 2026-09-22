package health

import (
	"context"
	"errors"
	"testing"
	"time"
)

type pingFunc func(context.Context) error

func (f pingFunc) PingContext(ctx context.Context) error { return f(ctx) }

type schemaFunc func(context.Context) error

func (f schemaFunc) CheckSchema(ctx context.Context) error { return f(ctx) }

func TestReadyHonorsDeadline(t *testing.T) {
	check := New(pingFunc(func(ctx context.Context) error {
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("database operation has no deadline")
		}
		<-ctx.Done()
		return ctx.Err()
	}), schemaFunc(func(context.Context) error { return nil }), 20*time.Millisecond)
	start := time.Now()
	if !errors.Is(check.Ready(context.Background()), context.DeadlineExceeded) {
		t.Fatal("expected database timeout")
	}
	if time.Since(start) > time.Second {
		t.Fatal("readiness did not bound the database wait")
	}
}

func TestReadyHonorsRequestCancellation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	check := New(pingFunc(func(ctx context.Context) error { return ctx.Err() }),
		schemaFunc(func(context.Context) error { return nil }), time.Second)
	if !errors.Is(check.Ready(ctx), context.Canceled) {
		t.Fatal("request cancellation was lost")
	}
}

func TestReadyChecksSchemaAfterPing(t *testing.T) {
	want := errors.New("schema missing")
	schemaCalled := false
	check := New(pingFunc(func(context.Context) error { return nil }), schemaFunc(func(ctx context.Context) error {
		schemaCalled = true
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("schema operation has no deadline")
		}
		return want
	}), time.Second)
	if !errors.Is(check.Ready(context.Background()), want) || !schemaCalled {
		t.Fatal("schema failure was not returned after a successful ping")
	}
}

func TestReadySkipsSchemaWhenPingFails(t *testing.T) {
	want := errors.New("database unavailable")
	check := New(pingFunc(func(context.Context) error { return want }), schemaFunc(func(context.Context) error {
		t.Fatal("schema must not be checked after ping failure")
		return nil
	}), time.Second)
	if !errors.Is(check.Ready(context.Background()), want) {
		t.Fatal("ping failure was not preserved")
	}
}

func TestCombinedSchemaCheckersStopAtFirstFailure(t *testing.T) {
	want := errors.New("ledger schema missing")
	order := make([]string, 0, 3)
	combined := CombineSchemaCheckers(
		schemaFunc(func(context.Context) error {
			order = append(order, "migrations")
			return nil
		}),
		schemaFunc(func(context.Context) error {
			order = append(order, "ledger")
			return want
		}),
		schemaFunc(func(context.Context) error {
			order = append(order, "unexpected")
			return nil
		}),
	)
	if err := combined.CheckSchema(context.Background()); !errors.Is(err, want) {
		t.Fatalf("combined schema error = %v; want %v", err, want)
	}
	if got := len(order); got != 2 || order[0] != "migrations" || order[1] != "ledger" {
		t.Fatalf("checker order = %v", order)
	}
}
