package worker

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"sync"
	"testing"
	"time"
)

type cleanupStub struct {
	mu        sync.Mutex
	calls     int
	recovered chan struct{}
}

func (s *cleanupStub) CleanupExpiredTransactions(ctx context.Context, limit int) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.calls++
	if limit != 500 {
		panic("unbounded batch")
	}
	if s.calls == 1 {
		return 0, errors.New("SECRET_PAYLOAD")
	}
	if s.calls == 2 {
		close(s.recovered)
		return 1, nil
	}
	<-ctx.Done()
	return 0, ctx.Err()
}
func TestCleanupWorkerRecoversAndCancelsWithoutLeakingErrors(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	s := &cleanupStub{recovered: make(chan struct{})}
	var logs bytes.Buffer
	done := make(chan struct{})
	go func() {
		defer close(done)
		RunTransactionCleanup(ctx, s, slog.New(slog.NewJSONHandler(&logs, nil)), time.Millisecond)
	}()
	select {
	case <-s.recovered:
	case <-time.After(time.Second):
		t.Fatal("no recovery")
	}
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("worker did not stop")
	}
	if bytes.Contains(logs.Bytes(), []byte("SECRET")) || !bytes.Contains(logs.Bytes(), []byte("transaction_cleanup_failed")) || !bytes.Contains(logs.Bytes(), []byte("deletedCount")) {
		t.Fatalf("logs=%s", logs.String())
	}
}
