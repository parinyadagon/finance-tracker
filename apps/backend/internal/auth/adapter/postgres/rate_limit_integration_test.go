package postgres_test

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

func TestRateLimitRepositoryReservesUntilThresholdWithoutRecordingRejections(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRateLimitRepository(runtime)
	request := rateLimitRequest(application.RateLimitLoginIP, "client-a", 2, time.Minute, false)

	first, err := repository.Reserve(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}
	secondRequest := request
	secondRequest.RequestID = "request-2"
	second, err := repository.Reserve(context.Background(), secondRequest)
	if err != nil {
		t.Fatal(err)
	}
	thirdRequest := request
	thirdRequest.RequestID = "request-3"
	third, err := repository.Reserve(context.Background(), thirdRequest)
	if err != nil {
		t.Fatal(err)
	}
	if first.Limited || second.Limited || first.ReservationID == "" || second.ReservationID == "" {
		t.Fatalf("first two reservations must be allowed: %#v %#v", first, second)
	}
	if first.ActiveAttempts != 1 || second.ActiveAttempts != 2 || third.ActiveAttempts != 2 {
		t.Fatalf("active attempts = %d/%d/%d; want 1/2/2", first.ActiveAttempts, second.ActiveAttempts, third.ActiveAttempts)
	}
	if !third.Limited || third.ReservationID != "" || third.RetryAfter <= 0 || third.RetryAfter > time.Minute {
		t.Fatalf("unexpected limited decision: %#v", third)
	}

	var rows int
	if err := migrator.Get(&rows, `SELECT count(*) FROM auth_rate_limit_attempts`); err != nil {
		t.Fatal(err)
	}
	if rows != 2 {
		t.Fatalf("attempt rows = %d; want only the two admitted reservations", rows)
	}

	otherKey := rateLimitRequest(application.RateLimitLoginIP, "client-b", 2, time.Minute, false)
	otherKey.RequestID = "request-4"
	decision, err := repository.Reserve(context.Background(), otherKey)
	if err != nil || decision.Limited {
		t.Fatalf("independent key decision/error = %#v/%v", decision, err)
	}
	otherScope := rateLimitRequest(application.RateLimitLoginAccount, "client-a", 2, time.Minute, false)
	otherScope.RequestID = "request-5"
	decision, err = repository.Reserve(context.Background(), otherScope)
	if err != nil || decision.Limited {
		t.Fatalf("independent scope decision/error = %#v/%v", decision, err)
	}
}

func TestRateLimitRepositoryIgnoresExpiredAttemptsAndUsesDatabaseRetryTime(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRateLimitRepository(runtime)
	request := rateLimitRequest(application.RateLimitLoginIP, "client-a", 1, time.Minute, false)

	insertRateLimitAttempt(t, migrator, request, "failure", "2 minutes", "-1 minute")
	decision, err := repository.Reserve(context.Background(), request)
	if err != nil || decision.Limited {
		t.Fatalf("expired attempt blocked reservation: %#v/%v", decision, err)
	}

	other := rateLimitRequest(application.RateLimitLoginIP, "client-b", 1, time.Minute, false)
	insertRateLimitAttempt(t, migrator, other, "failure", "50 seconds", "10 seconds")
	decision, err = repository.Reserve(context.Background(), other)
	if err != nil {
		t.Fatal(err)
	}
	if !decision.Limited || decision.RetryAfter <= 0 || decision.RetryAfter > 10*time.Second {
		t.Fatalf("RetryAfter = %s; want PostgreSQL-derived duration within 10s", decision.RetryAfter)
	}

	// PostgreSQL intervals have microsecond precision, so a smaller valid Go
	// duration must be rounded up instead of producing expires_at == attempted_at.
	tinyWindow := rateLimitRequest(application.RateLimitLoginIP, "client-c", 1, time.Nanosecond, false)
	tinyWindow.RequestID = "request-tiny-window"
	decision, err = repository.Reserve(context.Background(), tinyWindow)
	if err != nil || decision.Limited {
		t.Fatalf("positive sub-microsecond window decision/error = %#v/%v", decision, err)
	}
}

func TestRateLimitRepositoryCountsOutcomesByScope(t *testing.T) {
	_, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRateLimitRepository(runtime)

	login := rateLimitRequest(application.RateLimitLoginAccount, "alice", 1, time.Minute, false)
	first, err := repository.Reserve(context.Background(), login)
	if err != nil {
		t.Fatal(err)
	}
	if err := repository.Complete(context.Background(), first.ReservationID, application.RateLimitSuccess); err != nil {
		t.Fatal(err)
	}
	login.RequestID = "request-2"
	second, err := repository.Reserve(context.Background(), login)
	if err != nil || second.Limited {
		t.Fatalf("successful login consumed quota: %#v/%v", second, err)
	}
	if err := repository.Complete(context.Background(), second.ReservationID, application.RateLimitFailure); err != nil {
		t.Fatal(err)
	}
	login.RequestID = "request-3"
	limited, err := repository.Reserve(context.Background(), login)
	if err != nil || !limited.Limited {
		t.Fatalf("failed login did not consume quota: %#v/%v", limited, err)
	}

	signup := rateLimitRequest(application.RateLimitSignupIP, "client-a", 1, time.Minute, true)
	reserved, err := repository.Reserve(context.Background(), signup)
	if err != nil {
		t.Fatal(err)
	}
	if err := repository.Complete(context.Background(), reserved.ReservationID, application.RateLimitSuccess); err != nil {
		t.Fatal(err)
	}
	signup.RequestID = "request-4"
	limited, err = repository.Reserve(context.Background(), signup)
	if err != nil || !limited.Limited {
		t.Fatalf("successful signup did not consume quota: %#v/%v", limited, err)
	}
}

func TestRateLimitRepositoryCompletionIsIdempotentButNotMutable(t *testing.T) {
	_, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRateLimitRepository(runtime)
	request := rateLimitRequest(application.RateLimitLoginIP, "client-a", 1, time.Minute, false)
	decision, err := repository.Reserve(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}

	if err := repository.Complete(context.Background(), decision.ReservationID, application.RateLimitFailure); err != nil {
		t.Fatal(err)
	}
	if err := repository.Complete(context.Background(), decision.ReservationID, application.RateLimitFailure); err != nil {
		t.Fatalf("same completion outcome must be idempotent: %v", err)
	}
	if err := repository.Complete(context.Background(), decision.ReservationID, application.RateLimitSuccess); !errors.Is(err, application.ErrRateLimitReservationConflict) {
		t.Fatalf("conflicting completion error = %v", err)
	}
	if err := repository.Complete(context.Background(), "00000000-0000-0000-0000-000000000001", application.RateLimitFailure); !errors.Is(err, application.ErrRateLimitReservationMissing) {
		t.Fatalf("missing completion error = %v", err)
	}
}

func TestRateLimitRepositorySerializesConcurrentReservations(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRateLimitRepository(runtime)
	request := rateLimitRequest(application.RateLimitLoginIP, "shared-client", 4, time.Minute, false)

	const workers = 12
	start := make(chan struct{})
	errorsFound := make(chan error, workers)
	var allowed atomic.Int32
	var limited atomic.Int32
	var wg sync.WaitGroup
	for i := range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			workerRequest := request
			workerRequest.RequestID = fmt.Sprintf("request-%d", i)
			decision, err := repository.Reserve(context.Background(), workerRequest)
			if err != nil {
				errorsFound <- err
				return
			}
			if decision.Limited {
				limited.Add(1)
			} else {
				allowed.Add(1)
			}
		}()
	}
	close(start)
	wg.Wait()
	close(errorsFound)
	for err := range errorsFound {
		t.Fatal(err)
	}
	if allowed.Load() != 4 || limited.Load() != 8 {
		t.Fatalf("allowed/limited = %d/%d; want 4/8", allowed.Load(), limited.Load())
	}
	var rows int
	if err := migrator.Get(&rows, `SELECT count(*) FROM auth_rate_limit_attempts`); err != nil {
		t.Fatal(err)
	}
	if rows != 4 {
		t.Fatalf("concurrent attempt rows = %d; want 4", rows)
	}
}

func rateLimitRequest(
	scope application.RateLimitScope,
	key string,
	limit int,
	window time.Duration,
	countSuccess bool,
) application.RateLimitReservationRequest {
	hash := sha256.Sum256([]byte(key))
	return application.RateLimitReservationRequest{
		Scope:        scope,
		KeyHash:      application.RateLimitKeyHash(hash),
		RequestID:    "request-1",
		Limit:        limit,
		Window:       window,
		CountSuccess: countSuccess,
	}
}

func insertRateLimitAttempt(
	t *testing.T,
	db *sqlx.DB,
	request application.RateLimitReservationRequest,
	outcome string,
	attemptedAgo string,
	expiresIn string,
) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO auth_rate_limit_attempts
		(scope, key_hash, outcome, request_id, attempted_at, expires_at)
		VALUES ($1, $2, $3, $4, statement_timestamp() - $5::interval,
		        statement_timestamp() + $6::interval)`,
		request.Scope, request.KeyHash[:], outcome, request.RequestID, attemptedAgo, expiresIn); err != nil {
		t.Fatal(err)
	}
}
