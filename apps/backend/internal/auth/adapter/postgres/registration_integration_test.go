package postgres_test

import (
	"context"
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
