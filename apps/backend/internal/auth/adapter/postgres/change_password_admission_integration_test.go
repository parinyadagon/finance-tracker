package postgres_test

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"

	"github.com/jmoiron/sqlx"
)

type admissionPasswordHasher struct {
	calls int
}

func (h *admissionPasswordHasher) Hash(context.Context, string) (string, error) {
	h.calls++
	return "admission-new-hash", nil
}

func TestChangePasswordServiceRejectsInactiveSessionWithoutHashing(t *testing.T) {
	for _, state := range []string{"forged", "revoked", "expired", "absolute-expiry", "idle-expiry"} {
		t.Run(state, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
			tokenHash := application.HashSessionToken("admission-" + state)
			if state != "forged" {
				insertLoginSession(t, migrator, userID, tokenHash)
			}
			switch state {
			case "revoked":
				if _, err := migrator.Exec(`DELETE FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
					t.Fatal(err)
				}
			case "expired":
				if _, err := migrator.Exec(`UPDATE sessions
					SET created_at = statement_timestamp() - interval '2 days',
					last_seen_at = statement_timestamp() - interval '2 days',
					expires_at = statement_timestamp() - interval '1 day'
					WHERE token_hash = $1`, tokenHash[:]); err != nil {
					t.Fatal(err)
				}
			case "absolute-expiry":
				if _, err := migrator.Exec(`UPDATE sessions
					SET created_at = statement_timestamp() - interval '31 days'
					WHERE token_hash = $1`, tokenHash[:]); err != nil {
					t.Fatal(err)
				}
			case "idle-expiry":
				if _, err := migrator.Exec(`UPDATE sessions
					SET created_at = statement_timestamp() - interval '10 days',
					last_seen_at = statement_timestamp() - interval '8 days'
					WHERE token_hash = $1`, tokenHash[:]); err != nil {
					t.Fatal(err)
				}
			}
			before := admissionPersistedState(t, migrator)
			hasher := &admissionPasswordHasher{}
			service := application.NewChangePasswordService(authpostgres.NewPasswordChangeRepository(runtime), hasher)
			requestID := "admission-" + state
			err := service.ChangePassword(context.Background(), application.ChangePasswordCommand{
				SessionTokenHash: tokenHash,
				Password:         "new-password-long-enough",
				RequestID:        requestID,
			})
			if !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("ChangePassword error = %v; want ErrUnauthenticated", err)
			}
			var passwordHash string
			if err := migrator.Get(&passwordHash, `SELECT password_hash FROM users WHERE id = $1`, userID); err != nil {
				t.Fatal(err)
			}
			if passwordHash != "old-hash" {
				t.Fatal("inactive session changed the password")
			}
			assertPasswordChangeEvent(t, migrator, requestID, "failure", false)
			if hasher.calls != 0 {
				t.Fatalf("inactive session reached hasher %d times; want 0", hasher.calls)
			}
			if after := admissionPersistedState(t, migrator); after != before {
				t.Fatal("inactive admission changed users or persisted sessions")
			}
			assertAdmissionEventCount(t, migrator, requestID, 1)
		})
	}
}

func admissionPersistedState(t *testing.T, db *sqlx.DB) string {
	t.Helper()
	var snapshot string
	if err := db.Get(&snapshot, `SELECT jsonb_build_object(
		'users', (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM users u),
		'sessions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY token_hash) FROM sessions s))::text`); err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func assertAdmissionEventCount(t *testing.T, db *sqlx.DB, requestID string, want int) {
	t.Helper()
	var count int
	if err := db.Get(&count, `SELECT count(*) FROM security_events WHERE request_id = $1`, requestID); err != nil {
		t.Fatal(err)
	}
	if count != want {
		t.Fatalf("security event count = %d; want %d", count, want)
	}
}

func TestPasswordChangeAdmissionReadsWithoutTouchOrEvents(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	active := application.HashSessionToken("stale-active")
	inactive := application.HashSessionToken("idle-inactive")
	insertSession(t, migrator, active, userID, "1 day", "20 minutes", "29 days")
	insertSession(t, migrator, inactive, userID, "10 days", "8 days", "20 days")
	before := admissionPersistedState(t, migrator)
	repository := authpostgres.NewPasswordChangeRepository(runtime)
	if err := repository.CheckActiveSession(context.Background(), active); err != nil {
		t.Fatal(err)
	}
	if err := repository.CheckActiveSession(context.Background(), inactive); !errors.Is(err, application.ErrUnauthenticated) {
		t.Fatalf("inactive admission = %v", err)
	}
	if after := admissionPersistedState(t, migrator); after != before {
		t.Fatal("read-only admission touched persisted state")
	}
	var count int
	if err := migrator.Get(&count, `SELECT count(*) FROM security_events`); err != nil {
		t.Fatal(err)
	}
	if count != 0 {
		t.Fatalf("admission created %d events", count)
	}
}

func TestChangePasswordServiceActiveAdmissionRevokesOnlyOwnerSessions(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
	otherID := insertLoginUser(t, migrator, "bob", "Bob@example.com", "other-hash")
	active := application.HashSessionToken("owner-active")
	insertLoginSession(t, migrator, userID, active)
	insertLoginSession(t, migrator, userID, application.HashSessionToken("owner-second"))
	insertLoginSession(t, migrator, otherID, application.HashSessionToken("other-active"))
	var beforeOther string
	if err := migrator.Get(&beforeOther, `SELECT row_to_json(s)::text FROM sessions s WHERE user_id = $1`, otherID); err != nil {
		t.Fatal(err)
	}
	hasher := &admissionPasswordHasher{}
	err := application.NewChangePasswordService(authpostgres.NewPasswordChangeRepository(runtime), hasher).ChangePassword(
		context.Background(), application.ChangePasswordCommand{
			SessionTokenHash: active, Password: "new-password-long-enough", RequestID: "admission-success",
		})
	if err != nil || hasher.calls != 1 {
		t.Fatalf("active result/hash calls = %v/%d", err, hasher.calls)
	}
	var hashes []string
	if err := migrator.Select(&hashes, `SELECT password_hash FROM users ORDER BY username`); err != nil {
		t.Fatal(err)
	}
	var ownerSessions int
	if err := migrator.Get(&ownerSessions, `SELECT count(*) FROM sessions WHERE user_id = $1`, userID); err != nil {
		t.Fatal(err)
	}
	var afterOther string
	if err := migrator.Get(&afterOther, `SELECT row_to_json(s)::text FROM sessions s WHERE user_id = $1`, otherID); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(hashes, []string{"admission-new-hash", "other-hash"}) || ownerSessions != 0 || afterOther != beforeOther {
		t.Fatal("success did not preserve password/session ownership")
	}
	assertPasswordChangeEvent(t, migrator, "admission-success", "success", true)
	assertAdmissionEventCount(t, migrator, "admission-success", 1)
}

type blockedAdmissionHasher struct {
	started chan struct{}
	release chan struct{}
}

func (h *blockedAdmissionHasher) Hash(ctx context.Context, _ string) (string, error) {
	close(h.started)
	select {
	case <-h.release:
		return "forbidden-hash", nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestChangePasswordServiceRechecksSessionAfterHashRace(t *testing.T) {
	for _, state := range []string{"revoked", "expired"} {
		t.Run(state, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			userID := insertLoginUser(t, migrator, "alice", "Alice@example.com", "old-hash")
			tokenHash := application.HashSessionToken("race-" + state)
			insertSession(t, migrator, tokenHash, userID, "1 day", "20 minutes", "29 days")
			runtime.SetMaxOpenConns(1)
			initialState := admissionPersistedState(t, migrator)
			hasher := &blockedAdmissionHasher{started: make(chan struct{}), release: make(chan struct{})}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			result := make(chan error, 1)
			requestID := "admission-race-" + state
			go func() {
				result <- application.NewChangePasswordService(authpostgres.NewPasswordChangeRepository(runtime), hasher).ChangePassword(
					ctx, application.ChangePasswordCommand{
						SessionTokenHash: tokenHash, Password: "new-password-long-enough", RequestID: requestID,
					})
			}()
			select {
			case <-hasher.started:
			case <-ctx.Done():
				t.Fatal("active admission did not reach Hash")
			}
			writerCtx, stopWriter := context.WithTimeout(ctx, time.Second)
			defer stopWriter()
			if err := authpostgres.NewPasswordChangeRepository(runtime).CheckActiveSession(writerCtx, tokenHash); err != nil {
				t.Fatalf("admission retained the only runtime connection during Hash: %v", err)
			}
			if admissionPersistedState(t, migrator) != initialState {
				t.Fatal("admission touched persisted state before Hash finished")
			}
			query := `DELETE FROM sessions WHERE token_hash = $1`
			if state == "expired" {
				query = `UPDATE sessions SET expires_at = statement_timestamp() - interval '1 second' WHERE token_hash = $1`
			}
			if _, err := migrator.ExecContext(writerCtx, query, tokenHash[:]); err != nil {
				t.Fatalf("writer could not commit during Hash: %v", err)
			}
			before := admissionPersistedState(t, migrator)
			close(hasher.release)
			if err := <-result; !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("race result = %v; want ErrUnauthenticated", err)
			}
			if after := admissionPersistedState(t, migrator); after != before {
				t.Fatal("rejected race produced partial password/session writes")
			}
			assertPasswordChangeEvent(t, migrator, requestID, "failure", false)
			assertAdmissionEventCount(t, migrator, requestID, 1)
		})
	}
}
