package postgres_test

import (
	"context"
	"errors"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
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
