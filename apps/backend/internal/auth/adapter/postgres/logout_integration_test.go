package postgres_test

import (
	"context"
	"errors"
	"os"
	"testing"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jackc/pgx/v5"
)

func TestLogoutRepositoryRevokesValidAndExpiredSessions(t *testing.T) {
	for _, test := range []struct {
		name    string
		expired bool
	}{
		{name: "valid"},
		{name: "expired", expired: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
			tokenHash := application.HashSessionToken("session-" + test.name)
			if test.expired {
				if _, err := migrator.Exec(`INSERT INTO sessions
					(token_hash, user_id, created_at, last_seen_at, expires_at)
					VALUES ($1, $2, statement_timestamp() - interval '2 days',
						statement_timestamp() - interval '2 days', statement_timestamp() - interval '1 day')`,
					tokenHash[:], userID); err != nil {
					t.Fatal(err)
				}
			} else {
				insertLoginSession(t, migrator, userID, tokenHash)
			}

			revoked, err := authpostgres.NewLogoutRepository(runtime).Revoke(
				context.Background(), tokenHash, "logout-"+test.name,
			)
			if err != nil || !revoked {
				t.Fatalf("Revoke result/error = %v/%v", revoked, err)
			}
			if _, err := authpostgres.NewSessionRepository(runtime).Current(context.Background(), tokenHash); !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("revoked session lookup error = %v", err)
			}
			assertLogoutEvent(t, migrator, "logout-"+test.name, "success", true)
		})
	}
}

func TestLogoutRepositoryRecordsInvalidTokenWithoutSensitiveMetadata(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	revoked, err := authpostgres.NewLogoutRepository(runtime).Revoke(
		context.Background(), application.HashSessionToken("unknown-token"), "logout-invalid",
	)
	if err != nil || revoked {
		t.Fatalf("Revoke result/error = %v/%v", revoked, err)
	}
	assertLogoutEvent(t, migrator, "logout-invalid", "failure", false)
	var metadata string
	if err := migrator.Get(&metadata, `SELECT metadata::text FROM security_events WHERE request_id = 'logout-invalid'`); err != nil {
		t.Fatal(err)
	}
	if metadata != "{}" {
		t.Fatalf("invalid Logout metadata = %q", metadata)
	}
}

func TestLogoutRepositoryRollsBackRevocationWhenEventInsertFails(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
	tokenHash := application.HashSessionToken("session-rollback")
	insertLoginSession(t, migrator, userID, tokenHash)
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := migrator.Exec(`REVOKE INSERT ON TABLE security_events FROM ` + role); err != nil {
		t.Fatal(err)
	}

	if _, err := authpostgres.NewLogoutRepository(runtime).Revoke(
		context.Background(), tokenHash, "logout-rollback",
	); err == nil {
		t.Fatal("Revoke succeeded despite denied event insert")
	}
	var sessions, events int
	if err := migrator.Get(&sessions, `SELECT count(*) FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
		t.Fatal(err)
	}
	if err := migrator.Get(&events, `SELECT count(*) FROM security_events WHERE request_id = 'logout-rollback'`); err != nil {
		t.Fatal(err)
	}
	if sessions != 1 || events != 0 {
		t.Fatalf("rollback sessions/events = %d/%d", sessions, events)
	}
}

func assertLogoutEvent(t *testing.T, db interface {
	Get(any, string, ...any) error
}, requestID, wantOutcome string, wantUser bool) {
	t.Helper()
	var event struct {
		Outcome string  `db:"outcome"`
		UserID  *string `db:"user_id"`
	}
	if err := db.Get(&event, `SELECT outcome, user_id FROM security_events WHERE request_id = $1`, requestID); err != nil {
		t.Fatal(err)
	}
	if event.Outcome != wantOutcome || (event.UserID != nil) != wantUser {
		t.Fatalf("unexpected Logout event: %#v", event)
	}
}
