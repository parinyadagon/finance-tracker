package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5"
)

func TestSessionPolicyExactExpiryAndTouchBoundaries(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertUser(t, migrator)
	clock := time.Now().UTC().Truncate(time.Second)
	// Shadow the clock only in this isolated schema and connection, allowing
	// exact boundary checks without sleeps or changing production SQL/clocks.
	var schema string
	if err := migrator.Get(&schema, `SELECT current_schema()`); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(fmt.Sprintf(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz
		LANGUAGE sql IMMUTABLE AS $$ SELECT '%s'::timestamptz $$`, clock.Format(time.RFC3339))); err != nil {
		t.Fatal(err)
	}
	runtime.SetMaxOpenConns(1)
	if _, err := runtime.Exec(`SET search_path TO ` + pgx.Identifier{schema}.Sanitize() + `, pg_catalog`); err != nil {
		t.Fatal(err)
	}
	var checkedAt time.Time
	if err := runtime.Get(&checkedAt, `SELECT statement_timestamp()`); err != nil {
		t.Fatal(err)
	}
	if !checkedAt.Equal(clock) {
		t.Fatal("isolated clock override was not selected")
	}

	for _, test := range []struct {
		name                 string
		age, idle, remaining time.Duration
		valid, touched       bool
	}{
		{name: "just before absolute expiry", age: application.SessionAbsoluteLifetime - time.Microsecond, idle: time.Hour, remaining: time.Hour, valid: true, touched: true},
		{name: "at absolute expiry", age: application.SessionAbsoluteLifetime, idle: time.Hour, remaining: time.Hour},
		{name: "just after absolute expiry", age: application.SessionAbsoluteLifetime + time.Microsecond, idle: time.Hour, remaining: time.Hour},
		{name: "just before idle expiry", age: 10 * 24 * time.Hour, idle: application.SessionIdleTimeout - time.Microsecond, remaining: time.Hour, valid: true, touched: true},
		{name: "at idle expiry", age: 10 * 24 * time.Hour, idle: application.SessionIdleTimeout, remaining: time.Hour},
		{name: "just after idle expiry", age: 10 * 24 * time.Hour, idle: application.SessionIdleTimeout + time.Microsecond, remaining: time.Hour},
		{name: "just before explicit expiry", age: 24 * time.Hour, idle: time.Hour, remaining: time.Microsecond, valid: true, touched: true},
		{name: "at explicit expiry", age: 24 * time.Hour, idle: time.Hour},
		{name: "just after explicit expiry", age: 24 * time.Hour, idle: time.Hour, remaining: -time.Microsecond},
		{name: "just before touch threshold", age: 24 * time.Hour, idle: application.SessionTouchInterval - time.Microsecond, remaining: time.Hour, valid: true},
		{name: "at touch threshold", age: 24 * time.Hour, idle: application.SessionTouchInterval, remaining: time.Hour, valid: true, touched: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			hash := application.HashSessionToken(test.name)
			before := clock.Add(-test.idle)
			if _, err := migrator.Exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
				VALUES ($1, $2, $3, $4, $5)`, hash[:], userID, clock.Add(-test.age), before, clock.Add(test.remaining)); err != nil {
				t.Fatal(err)
			}
			repository := authpostgres.NewPasswordChangeRepository(runtime)
			snapshot := admissionPersistedState(t, migrator)
			err := repository.CheckActiveSession(context.Background(), hash)
			if test.valid && err != nil || !test.valid && !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("admission policy validity=%v, error=%v", test.valid, err)
			}
			if admissionPersistedState(t, migrator) != snapshot {
				t.Fatal("boundary admission touched persisted state")
			}
			failureID := "admission-attribution-" + test.name
			if err := repository.RecordFailure(context.Background(), application.PasswordChangeFailure{
				SessionTokenHash: hash, RequestID: failureID,
			}); err != nil {
				t.Fatal(err)
			}
			assertPasswordChangeEvent(t, migrator, failureID, "failure", test.valid)
			assertAdmissionEventCount(t, migrator, failureID, 1)
			current, err := authpostgres.NewSessionRepository(runtime).Current(context.Background(), hash)
			if test.valid {
				if err != nil || current.UserID != userID {
					t.Fatalf("valid session failed: %#v / %v", current, err)
				}
			} else if !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("expired session accepted: %#v / %v", current, err)
			}
			var after time.Time
			if err := migrator.Get(&after, `SELECT last_seen_at FROM sessions WHERE token_hash = $1`, hash[:]); err != nil {
				t.Fatal(err)
			}
			want := before
			if test.touched {
				want = clock
			}
			if !after.Equal(want) {
				t.Fatalf("last_seen_at=%s; want %s", after, want)
			}
			// Mutation revalidates the same policy after any earlier identity read.
			err = authpostgres.NewPasswordChangeRepository(runtime).Change(context.Background(), application.PasswordChange{
				SessionTokenHash: hash, PasswordHash: "new-hash", RequestID: test.name,
			})
			if test.valid && err != nil {
				t.Fatalf("active password change failed: %v", err)
			}
			if !test.valid && !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("expired mutation accepted: %v", err)
			}
		})
	}
}

func TestConcurrentSessionLookupDoesNotResurrectRevokedSessionForMutation(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertUser(t, migrator)
	hash := application.HashSessionToken("lookup-change-race")
	insertSession(t, migrator, hash, userID, "1 day", "20 minutes", "29 days")
	start := make(chan struct{})
	results := make(chan error, 12)
	var wg sync.WaitGroup
	for range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := authpostgres.NewSessionRepository(runtime).Current(context.Background(), hash)
			results <- err
		}()
	}
	close(start)
	change := authpostgres.NewPasswordChangeRepository(runtime)
	if err := change.Change(context.Background(), application.PasswordChange{
		SessionTokenHash: hash, PasswordHash: "committed-hash", RequestID: "first-change",
	}); err != nil {
		t.Fatal(err)
	}
	wg.Wait()
	close(results)
	for err := range results {
		// A read admitted before revocation may finish with its old identity;
		// every subsequent mutation must still check the persisted session.
		if err != nil && !errors.Is(err, application.ErrUnauthenticated) {
			t.Fatal(err)
		}
	}
	if _, err := authpostgres.NewSessionRepository(runtime).Current(context.Background(), hash); !errors.Is(err, application.ErrUnauthenticated) {
		t.Fatalf("revoked session was resurrected: %v", err)
	}
	if err := change.Change(context.Background(), application.PasswordChange{
		SessionTokenHash: hash, PasswordHash: "forbidden-hash", RequestID: "second-change",
	}); !errors.Is(err, application.ErrUnauthenticated) {
		t.Fatalf("revoked mutation accepted: %v", err)
	}
	var stored string
	if err := migrator.Get(&stored, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if stored != "committed-hash" {
		t.Fatal("revoked session changed the password")
	}
}
