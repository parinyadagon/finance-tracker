package postgres_test

import (
	"context"
	"testing"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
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
