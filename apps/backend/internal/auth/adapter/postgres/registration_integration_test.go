package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5"
)

func TestRegistrationRepositoryCommitsUserSessionEventAndRateLimitOutcome(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	rateLimits := authpostgres.NewRateLimitRepository(runtime)
	reservation, err := rateLimits.Reserve(context.Background(), rateLimitRequest(
		application.RateLimitSignupIP, "203.0.113.10", 5, time.Hour, true,
	))
	if err != nil {
		t.Fatal(err)
	}

	tokenHash := application.HashSessionToken("raw-session-token")
	repository := authpostgres.NewRegistrationRepository(runtime)
	registered, err := repository.Register(context.Background(), application.SignupRegistration{
		Username:               "alice",
		Email:                  "Alice@example.com",
		EmailComparisonKey:     "alice@example.com",
		PasswordHash:           "$argon2id$v=19$m=65536,t=3,p=2$test$test",
		SessionTokenHash:       tokenHash,
		RateLimitReservationID: reservation.ReservationID,
		RequestID:              "request-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if registered.UserID == "" {
		t.Fatal("registration returned an empty user ID")
	}

	var user struct {
		Username        string `db:"username"`
		Email           string `db:"email"`
		EmailNormalized string `db:"email_normalized"`
		PasswordHash    string `db:"password_hash"`
	}
	if err := migrator.Get(&user, `SELECT username, email, email_normalized, password_hash
		FROM users WHERE id = $1`, registered.UserID); err != nil {
		t.Fatal(err)
	}
	if user.Username != "alice" || user.Email != "Alice@example.com" ||
		user.EmailNormalized != "alice@example.com" || user.PasswordHash == "" {
		t.Fatalf("unexpected persisted user: %#v", user)
	}

	var session struct {
		UserID    string    `db:"user_id"`
		CreatedAt time.Time `db:"created_at"`
		ExpiresAt time.Time `db:"expires_at"`
	}
	if err := migrator.Get(&session, `SELECT user_id, created_at, expires_at
		FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
		t.Fatal(err)
	}
	if !registered.ExpiresAt.Equal(session.ExpiresAt) {
		t.Fatal("registration expiry differs from persisted session")
	}
	if session.UserID != registered.UserID {
		t.Fatalf("session user = %q; want %q", session.UserID, registered.UserID)
	}
	if lifetime := session.ExpiresAt.Sub(session.CreatedAt); lifetime != 30*24*time.Hour {
		t.Fatalf("session lifetime = %s; want 30 days", lifetime)
	}

	var event struct {
		UserID    string `db:"user_id"`
		EventType string `db:"event_type"`
		Outcome   string `db:"outcome"`
		RequestID string `db:"request_id"`
		Metadata  string `db:"metadata"`
	}
	if err := migrator.Get(&event, `SELECT user_id::text, event_type, outcome, request_id, metadata::text
		FROM security_events WHERE request_id = 'request-1'`); err != nil {
		t.Fatal(err)
	}
	if event.UserID != registered.UserID || event.EventType != "signup" || event.Outcome != "success" ||
		event.RequestID != "request-1" || event.Metadata != "{}" {
		t.Fatalf("unexpected security event: %#v", event)
	}

	var outcome string
	if err := migrator.Get(&outcome, `SELECT outcome FROM auth_rate_limit_attempts WHERE id = $1`,
		reservation.ReservationID); err != nil {
		t.Fatal(err)
	}
	if outcome != "success" {
		t.Fatalf("rate-limit outcome = %q; want success", outcome)
	}
}

func TestRegistrationRepositoryMapsDuplicateUsernameAndEmailWithoutPartialWrites(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRegistrationRepository(runtime)
	rateLimits := authpostgres.NewRateLimitRepository(runtime)

	register := func(username, email, requestID string) error {
		t.Helper()
		normalizedEmail, err := application.NormalizeEmail(email)
		if err != nil {
			t.Fatal(err)
		}
		request := rateLimitRequest(application.RateLimitSignupIP, requestID, 5, time.Hour, true)
		request.RequestID = requestID
		reservation, err := rateLimits.Reserve(context.Background(), request)
		if err != nil {
			t.Fatal(err)
		}
		_, err = repository.Register(context.Background(), application.SignupRegistration{
			Username:               username,
			Email:                  normalizedEmail.Value,
			EmailComparisonKey:     normalizedEmail.ComparisonKey,
			PasswordHash:           "$argon2id$test",
			SessionTokenHash:       application.HashSessionToken("token-" + requestID),
			RateLimitReservationID: reservation.ReservationID,
			RequestID:              requestID,
		})
		return err
	}

	if err := register("alice", "Alice@example.com", "request-original"); err != nil {
		t.Fatal(err)
	}
	if err := register("alice", "other@example.com", "request-duplicate-username"); !errors.Is(err, application.ErrDuplicateUsername) {
		t.Fatalf("duplicate username error = %v; want ErrDuplicateUsername", err)
	}
	if err := register("other", "ALICE@example.com", "request-duplicate-email"); !errors.Is(err, application.ErrDuplicateEmail) {
		t.Fatalf("duplicate email error = %v; want ErrDuplicateEmail", err)
	}

	for table, want := range map[string]int{"users": 1, "sessions": 1, "security_events": 1} {
		var got int
		if err := migrator.Get(&got, `SELECT count(*) FROM `+table); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("%s rows = %d; want %d", table, got, want)
		}
	}
}

func TestRegistrationRepositoryRecordsFailureWithoutCredentials(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	rateLimits := authpostgres.NewRateLimitRepository(runtime)
	request := rateLimitRequest(application.RateLimitSignupIP, "198.51.100.8", 5, time.Hour, true)
	request.RequestID = "request-failure"
	reservation, err := rateLimits.Reserve(context.Background(), request)
	if err != nil {
		t.Fatal(err)
	}

	repository := authpostgres.NewRegistrationRepository(runtime)
	if err := repository.RecordFailure(context.Background(), application.SignupFailure{
		RateLimitReservationID: reservation.ReservationID,
		RequestID:              "request-failure",
	}); err != nil {
		t.Fatal(err)
	}

	for _, table := range []string{"users", "sessions"} {
		var rows int
		if err := migrator.Get(&rows, `SELECT count(*) FROM `+table); err != nil {
			t.Fatal(err)
		}
		if rows != 0 {
			t.Fatalf("%s rows = %d; failure must not create credentials", table, rows)
		}
	}
	var event struct {
		UserID    *string `db:"user_id"`
		EventType string  `db:"event_type"`
		Outcome   string  `db:"outcome"`
		RequestID string  `db:"request_id"`
		Metadata  string  `db:"metadata"`
	}
	if err := migrator.Get(&event, `SELECT user_id::text, event_type, outcome, request_id, metadata::text
		FROM security_events WHERE request_id = 'request-failure'`); err != nil {
		t.Fatal(err)
	}
	if event.UserID != nil || event.EventType != "signup" || event.Outcome != "failure" ||
		event.RequestID != "request-failure" || event.Metadata != "{}" {
		t.Fatalf("unexpected failure event: %#v", event)
	}
	var outcome string
	if err := migrator.Get(&outcome, `SELECT outcome FROM auth_rate_limit_attempts WHERE id = $1`,
		reservation.ReservationID); err != nil {
		t.Fatal(err)
	}
	if outcome != "failure" {
		t.Fatalf("rate-limit outcome = %q; want failure", outcome)
	}
}

func TestRegistrationRepositoryAllowsOnlyOneConcurrentDuplicateUsername(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewRegistrationRepository(runtime)
	rateLimits := authpostgres.NewRateLimitRepository(runtime)

	const workers = 8
	registrations := make([]application.SignupRegistration, 0, workers)
	for i := range workers {
		requestID := fmt.Sprintf("request-concurrent-%d", i)
		request := rateLimitRequest(application.RateLimitSignupIP, requestID, 1, time.Hour, true)
		request.RequestID = requestID
		reservation, err := rateLimits.Reserve(context.Background(), request)
		if err != nil {
			t.Fatal(err)
		}
		registrations = append(registrations, application.SignupRegistration{
			Username:               "concurrent_user",
			Email:                  fmt.Sprintf("User%d@example.com", i),
			EmailComparisonKey:     fmt.Sprintf("user%d@example.com", i),
			PasswordHash:           "$argon2id$test",
			SessionTokenHash:       application.HashSessionToken("token-" + requestID),
			RateLimitReservationID: reservation.ReservationID,
			RequestID:              requestID,
		})
	}

	start := make(chan struct{})
	errorsFound := make(chan error, workers)
	var succeeded atomic.Int32
	var duplicated atomic.Int32
	var wg sync.WaitGroup
	for _, registration := range registrations {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := repository.Register(context.Background(), registration)
			switch {
			case err == nil:
				succeeded.Add(1)
			case errors.Is(err, application.ErrDuplicateUsername):
				duplicated.Add(1)
			default:
				errorsFound <- err
			}
		}()
	}
	close(start)
	wg.Wait()
	close(errorsFound)
	for err := range errorsFound {
		t.Fatal(err)
	}
	if succeeded.Load() != 1 || duplicated.Load() != workers-1 {
		t.Fatalf("success/duplicate = %d/%d; want 1/%d", succeeded.Load(), duplicated.Load(), workers-1)
	}
	for table, want := range map[string]int{"users": 1, "sessions": 1, "security_events": 1} {
		var got int
		if err := migrator.Get(&got, `SELECT count(*) FROM `+table); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("%s rows = %d; want %d", table, got, want)
		}
	}
}

func TestRegistrationRepositoryRollsBackWhenDependentInsertFails(t *testing.T) {
	for _, deniedTable := range []string{"sessions", "security_events"} {
		t.Run(deniedTable, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
			if _, err := migrator.Exec(`REVOKE INSERT ON TABLE ` + deniedTable + ` FROM ` + role); err != nil {
				t.Fatal(err)
			}

			requestID := "request-denied-" + deniedTable
			request := rateLimitRequest(application.RateLimitSignupIP, requestID, 1, time.Hour, true)
			request.RequestID = requestID
			reservation, err := authpostgres.NewRateLimitRepository(runtime).Reserve(context.Background(), request)
			if err != nil {
				t.Fatal(err)
			}
			_, err = authpostgres.NewRegistrationRepository(runtime).Register(context.Background(), application.SignupRegistration{
				Username:               "rollback_user",
				Email:                  "rollback@example.com",
				EmailComparisonKey:     "rollback@example.com",
				PasswordHash:           "$argon2id$test",
				SessionTokenHash:       application.HashSessionToken("token-" + requestID),
				RateLimitReservationID: reservation.ReservationID,
				RequestID:              requestID,
			})
			if err == nil {
				t.Fatal("registration succeeded despite denied dependent insert")
			}

			for _, table := range []string{"users", "sessions", "security_events"} {
				var rows int
				if err := migrator.Get(&rows, `SELECT count(*) FROM `+table); err != nil {
					t.Fatal(err)
				}
				if rows != 0 {
					t.Fatalf("%s rows = %d; transaction left partial data", table, rows)
				}
			}
			var outcome string
			if err := migrator.Get(&outcome, `SELECT outcome FROM auth_rate_limit_attempts WHERE id = $1`,
				reservation.ReservationID); err != nil {
				t.Fatal(err)
			}
			if outcome != "pending" {
				t.Fatalf("rate-limit outcome = %q; failed registration transaction must roll back", outcome)
			}
		})
	}
}
