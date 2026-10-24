package postgres_test

import (
	"context"
	"errors"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

func TestLoginRepositoryFindsAccountByUsernameOrEmail(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
	repository := authpostgres.NewLoginRepository(runtime)

	for _, identifier := range []string{"alice", "alice@example.com"} {
		account, err := repository.FindAccount(context.Background(), identifier)
		if err != nil {
			t.Fatal(err)
		}
		if account.UserID != userID || account.Username != "alice" || account.Email != "Alice@example.com" || account.PasswordHash != "stored-hash" {
			t.Fatalf("unexpected account for %q: %#v", identifier, account)
		}
	}
	if _, err := repository.FindAccount(context.Background(), "missing"); !errors.Is(err, application.ErrAccountMissing) {
		t.Fatalf("missing account error = %v", err)
	}
}

func TestLoginRepositoryRotatesPresentedSessionAcrossAccountsAtomically(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	previousUserID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
	authenticatedUserID := insertLoginUser(t, migrator, "bob", "Bob@example.com", "stored-hash")
	oldHash := application.HashSessionToken("old-session")
	insertLoginSession(t, migrator, previousUserID, oldHash)
	rateRepository := authpostgres.NewRateLimitRepository(runtime)
	reservations := reserveLoginAttempts(t, rateRepository)
	newHash := application.HashSessionToken("new-session")

	expiresAt, err := authpostgres.NewLoginRepository(runtime).Authenticate(context.Background(), application.LoginSuccess{
		Account:          application.LoginAccount{UserID: authenticatedUserID, Username: "bob", Email: "Bob@example.com", PasswordHash: "stored-hash"},
		SessionTokenHash: newHash, PreviousSessionTokenHash: &oldHash,
		Reservations: reservations, RequestID: "login-success",
	})
	if err != nil {
		t.Fatal(err)
	}
	assertLoginState(t, migrator, oldHash, newHash, "success", "success", "success")
	var persistedExpiry time.Time
	if err := migrator.Get(&persistedExpiry, `SELECT expires_at FROM sessions WHERE token_hash = $1`, newHash[:]); err != nil {
		t.Fatal(err)
	}
	if !expiresAt.Equal(persistedExpiry) {
		t.Fatal("login expiry differs from persisted session")
	}
	var newSessionUserID string
	if err := migrator.Get(&newSessionUserID, `SELECT user_id FROM sessions WHERE token_hash = $1`, newHash[:]); err != nil {
		t.Fatal(err)
	}
	if newSessionUserID != authenticatedUserID {
		t.Fatalf("new session user = %q; want %q", newSessionUserID, authenticatedUserID)
	}
}

func TestLoginRepositoryRollsBackRotationWhenRateLimitFinalizationFails(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
	oldHash := application.HashSessionToken("old-session")
	newHash := application.HashSessionToken("new-session")
	insertLoginSession(t, migrator, userID, oldHash)

	expiresAt, err := authpostgres.NewLoginRepository(runtime).Authenticate(context.Background(), application.LoginSuccess{
		Account: application.LoginAccount{UserID: userID, PasswordHash: "stored-hash"}, SessionTokenHash: newHash,
		PreviousSessionTokenHash: &oldHash,
		Reservations:             application.LoginReservations{IP: "00000000-0000-0000-0000-000000000001"},
		RequestID:                "login-rollback",
	})
	if !expiresAt.IsZero() {
		t.Fatal("failed rotation returned an expiry")
	}
	if !errors.Is(err, application.ErrRateLimitReservationMissing) {
		t.Fatalf("Authenticate error = %v", err)
	}
	var oldCount, newCount, eventCount int
	if err := migrator.Get(&oldCount, `SELECT count(*) FROM sessions WHERE token_hash = $1`, oldHash[:]); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&newCount, `SELECT count(*) FROM sessions WHERE token_hash = $1`, newHash[:]); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&eventCount, `SELECT count(*) FROM security_events WHERE request_id = 'login-rollback'`); err != nil {
		t.Fatal(err)
	}
	if oldCount != 1 || newCount != 0 || eventCount != 0 {
		t.Fatalf("rollback old/new/events = %d/%d/%d", oldCount, newCount, eventCount)
	}
}

func TestLoginRepositoryRecordsGenericFailuresAndFinalizesReservations(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewLoginRepository(runtime)
	rateRepository := authpostgres.NewRateLimitRepository(runtime)
	for _, outcome := range []string{"failure", "rate_limited"} {
		reservations := reserveLoginAttempts(t, rateRepository)
		requestID := "login-" + outcome
		if err := repository.RecordFailure(context.Background(), application.LoginFailure{
			Reservations: reservations, RequestID: requestID, Outcome: outcome,
		}); err != nil {
			t.Fatal(err)
		}
		var event struct {
			Outcome string  `db:"outcome"`
			UserID  *string `db:"user_id"`
		}
		if err := migrator.Get(&event, `SELECT outcome, user_id FROM security_events WHERE request_id = $1`, requestID); err != nil {
			t.Fatal(err)
		}
		if event.Outcome != outcome || event.UserID != nil {
			t.Fatalf("unexpected failure event: %#v", event)
		}
		for _, reservationID := range reservations.IDs() {
			var stored string
			if err := migrator.Get(&stored, `SELECT outcome FROM auth_rate_limit_attempts WHERE id = $1`, reservationID); err != nil {
				t.Fatal(err)
			}
			if stored != "failure" {
				t.Fatalf("reservation outcome = %q", stored)
			}
		}
	}
}

func insertLoginUser(t *testing.T, db *sqlx.DB, username, email, passwordHash string) string {
	t.Helper()
	var userID string
	if err := db.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ($1, $2, lower($2), $3) RETURNING id`, username, email, passwordHash); err != nil {
		t.Fatal(err)
	}
	return userID
}

func insertLoginSession(t *testing.T, db *sqlx.DB, userID string, tokenHash application.TokenHash) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO sessions (token_hash, user_id, expires_at)
		VALUES ($1, $2, statement_timestamp() + interval '30 days')`, tokenHash[:], userID); err != nil {
		t.Fatal(err)
	}
}

func reserveLoginAttempts(t *testing.T, repository *authpostgres.RateLimitRepository) application.LoginReservations {
	t.Helper()
	reserve := func(scope application.RateLimitScope, key string) application.RateLimitReservationID {
		decision, err := repository.Reserve(context.Background(), rateLimitRequest(scope, key, 20, 15*time.Minute, false))
		if err != nil || decision.Limited {
			t.Fatalf("reserve %s error/decision = %v/%#v", scope, err, decision)
		}
		return decision.ReservationID
	}
	return application.LoginReservations{
		IP:      reserve(application.RateLimitLoginIP, "127.0.0.1"),
		Account: reserve(application.RateLimitLoginAccount, "alice"),
	}
}

func assertLoginState(
	t *testing.T,
	db *sqlx.DB,
	oldHash, newHash application.TokenHash,
	wantIP, wantAccount, wantEvent string,
) {
	t.Helper()
	var oldCount, newCount int
	if err := db.Get(&oldCount, `SELECT count(*) FROM sessions WHERE token_hash = $1`, oldHash[:]); err != nil {
		t.Fatal(err)
	}
	if err := db.Get(&newCount, `SELECT count(*) FROM sessions WHERE token_hash = $1`, newHash[:]); err != nil {
		t.Fatal(err)
	}
	var outcomes []string
	if err := db.Select(&outcomes, `SELECT outcome FROM auth_rate_limit_attempts ORDER BY attempted_at, id`); err != nil {
		t.Fatal(err)
	}
	var event string
	if err := db.Get(&event, `SELECT outcome FROM security_events WHERE request_id = 'login-success'`); err != nil {
		t.Fatal(err)
	}
	if oldCount != 0 || newCount != 1 || len(outcomes) != 2 || outcomes[0] != wantIP || outcomes[1] != wantAccount || event != wantEvent {
		t.Fatalf("login state old/new/outcomes/event = %d/%d/%#v/%q", oldCount, newCount, outcomes, event)
	}
}
