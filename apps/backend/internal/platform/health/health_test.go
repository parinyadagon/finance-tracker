package health

import (
	"context"
	"errors"
	"testing"
	"time"
)

type pingFunc func(context.Context) error

func (f pingFunc) PingContext(ctx context.Context) error { return f(ctx) }

func TestReadyHonorsDeadline(t *testing.T) {
	check := New(pingFunc(func(ctx context.Context) error {
		if _, ok := ctx.Deadline(); !ok {
			t.Fatal("database operation has no deadline")
		}
		<-ctx.Done()
		return ctx.Err()
	}), 20*time.Millisecond)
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
	check := New(pingFunc(func(ctx context.Context) error { return ctx.Err() }), time.Second)
	if !errors.Is(check.Ready(ctx), context.Canceled) {
		t.Fatal("request cancellation was lost")
	}
}
