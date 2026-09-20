package postgres_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"testing"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5"
)

func TestPasswordChangeRepositoryUpdatesPasswordAndRevokesOnlyUserSessions(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	otherUserID := insertLoginUser(t, migrator, "bob", "Bob@example.com", "other-hash")
	presented := application.HashSessionToken("presented-session")
	second := application.HashSessionToken("second-session")
	other := application.HashSessionToken("other-session")
	insertLoginSession(t, migrator, userID, presented)
	insertLoginSession(t, migrator, userID, second)
	insertLoginSession(t, migrator, otherUserID, other)

	err := authpostgres.NewPasswordChangeRepository(runtime).Change(
		context.Background(),
		application.PasswordChange{
			SessionTokenHash: presented,
			PasswordHash:     "new-hash",
			RequestID:        "password-change-success",
		},
	)
	if err != nil {
		t.Fatal(err)
	}

	var passwordHash string
	if err := migrator.Get(&passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	var userSessions, otherSessions int
	if err := migrator.Get(&userSessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&otherSessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, otherUserID); err != nil {
		t.Fatal(err)
	}
	var event struct {
		UserID   string `db:"user_id"`
		Outcome  string `db:"outcome"`
		Metadata string `db:"metadata"`
	}
	if err := migrator.Get(&event, `SELECT user_id, outcome, metadata::text AS metadata
		FROM security_events WHERE request_id = 'password-change-success'`); err != nil {
		t.Fatal(err)
	}
	if passwordHash != "new-hash" || userSessions != 0 || otherSessions != 1 ||
		event.UserID != userID || event.Outcome != "success" || event.Metadata != "{}" {
		t.Fatalf("password/sessions/event = %q/%d/%d/%#v", passwordHash, userSessions, otherSessions, event)
	}
}

func TestPasswordChangeRepositoryRejectsInactiveSessionsAndRecordsSafeFailure(t *testing.T) {
	for _, test := range []struct {
		name          string
		insertSession bool
	}{
		{name: "missing"},
		{name: "expired", insertSession: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
			tokenHash := application.HashSessionToken("inactive-" + test.name)
			if test.insertSession {
				if _, err := migrator.Exec(`INSERT INTO sessions
					(token_hash, user_id, created_at, last_seen_at, expires_at)
					VALUES ($1, $2, statement_timestamp() - interval '2 days',
						statement_timestamp() - interval '2 days', statement_timestamp() - interval '1 day')`,
					tokenHash[:], userID); err != nil {
					t.Fatal(err)
				}
			}

			err := authpostgres.NewPasswordChangeRepository(runtime).Change(
				context.Background(),
				application.PasswordChange{
					SessionTokenHash: tokenHash,
					PasswordHash:     "new-hash",
					RequestID:        "password-change-" + test.name,
				},
			)
			if !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("Change error = %v; want ErrUnauthenticated", err)
			}
			var passwordHash string
			if err := migrator.Get(&passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
				t.Fatal(err)
			}
			if passwordHash != "old-hash" {
				t.Fatalf("password hash = %q; want old-hash", passwordHash)
			}
			assertPasswordChangeEvent(t, migrator, "password-change-"+test.name, "failure", false)
		})
	}
}

func TestPasswordChangeRepositoryRecordsValidationFailureWithoutSensitiveMetadata(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	tokenHash := application.HashSessionToken("active-session")
	insertLoginSession(t, migrator, userID, tokenHash)
	repository := authpostgres.NewPasswordChangeRepository(runtime)

	if err := repository.RecordFailure(context.Background(), application.PasswordChangeFailure{
		SessionTokenHash: tokenHash,
		RequestID:        "password-change-validation",
	}); err != nil {
		t.Fatal(err)
	}
	if err := repository.RecordFailure(context.Background(), application.PasswordChangeFailure{
		SessionTokenHash: application.HashSessionToken("unknown-session"),
		RequestID:        "password-change-unknown",
	}); err != nil {
		t.Fatal(err)
	}
	assertPasswordChangeEvent(t, migrator, "password-change-validation", "failure", true)
	assertPasswordChangeEvent(t, migrator, "password-change-unknown", "failure", false)
}

func TestPasswordChangeRepositoryRollsBackWhenEventInsertFails(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	presented := application.HashSessionToken("presented-session")
	second := application.HashSessionToken("second-session")
	insertLoginSession(t, migrator, userID, presented)
	insertLoginSession(t, migrator, userID, second)
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := migrator.Exec(`REVOKE INSERT ON TABLE security_events FROM ` + role); err != nil {
		t.Fatal(err)
	}

	err := authpostgres.NewPasswordChangeRepository(runtime).Change(
		context.Background(),
		application.PasswordChange{
			SessionTokenHash: presented,
			PasswordHash:     "new-hash",
			RequestID:        "password-change-rollback",
		},
	)
	if err == nil {
		t.Fatal("Change succeeded despite denied security event insert")
	}
	var passwordHash string
	if err := migrator.Get(&passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	var sessions, events int
	if err := migrator.Get(&sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&events, `SELECT count(*) FROM security_events WHERE request_id = 'password-change-rollback'`); err != nil {
		t.Fatal(err)
	}
	if passwordHash != "old-hash" || sessions != 2 || events != 0 {
		t.Fatalf("rollback password/sessions/events = %q/%d/%d", passwordHash, sessions, events)
	}
}

func TestPasswordChangeRepositoryAllowsOnlyOneConcurrentRequestPerSession(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	tokenHash := application.HashSessionToken("shared-session")
	insertLoginSession(t, migrator, userID, tokenHash)
	repository := authpostgres.NewPasswordChangeRepository(runtime)

	start := make(chan struct{})
	results := make(chan error, 2)
	var wg sync.WaitGroup
	for i, passwordHash := range []string{"new-hash-a", "new-hash-b"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			results <- repository.Change(context.Background(), application.PasswordChange{
				SessionTokenHash: tokenHash,
				PasswordHash:     passwordHash,
				RequestID:        "password-change-concurrent-" + string(rune('a'+i)),
			})
		}()
	}
	close(start)
	wg.Wait()
	close(results)

	var succeeded, unauthenticated int
	for err := range results {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, application.ErrUnauthenticated):
			unauthenticated++
		default:
			t.Fatal(err)
		}
	}
	if succeeded != 1 || unauthenticated != 1 {
		t.Fatalf("success/unauthenticated = %d/%d; want 1/1", succeeded, unauthenticated)
	}
	var passwordHash string
	if err := migrator.Get(&passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	if passwordHash != "new-hash-a" && passwordHash != "new-hash-b" {
		t.Fatalf("password hash = %q; want one concurrent value", passwordHash)
	}
	var sessions int
	if err := migrator.Get(&sessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	var outcomes []string
	if err := migrator.Select(&outcomes, `SELECT outcome FROM security_events
		WHERE request_id LIKE 'password-change-concurrent-%' ORDER BY outcome`); err != nil {
		t.Fatal(err)
	}
	if sessions != 0 || len(outcomes) != 2 || outcomes[0] != "failure" || outcomes[1] != "success" {
		t.Fatalf("sessions/outcomes = %d/%#v", sessions, outcomes)
	}
}

func assertPasswordChangeEvent(t *testing.T, db interface {
	Get(any, string, ...any) error
}, requestID, wantOutcome string, wantUser bool) {
	t.Helper()
	var event struct {
		UserID   *string `db:"user_id"`
		Outcome  string  `db:"outcome"`
		Metadata string  `db:"metadata"`
	}
	if err := db.Get(&event, `SELECT user_id, outcome, metadata::text AS metadata
		FROM security_events WHERE request_id = $1`, requestID); err != nil {
		t.Fatal(err)
	}
	if event.Outcome != wantOutcome || (event.UserID != nil) != wantUser || event.Metadata != "{}" {
		t.Fatalf("unexpected password change event: %#v", event)
	}
}
