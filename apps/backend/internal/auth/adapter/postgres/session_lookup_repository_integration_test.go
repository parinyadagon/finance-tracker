package postgres_test

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/url"
	"os"
	"sync"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
)

func TestCurrentSessionRepositoryReturnsValidSessionAndTouchesStaleActivity(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewSessionRepository(runtime)
	tokenHash := sha256.Sum256([]byte("valid-session-token"))

	var userID string
	if err := migrator.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ('alice', 'Alice@example.com', 'alice@example.com', '$argon2id$hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	var before time.Time
	if err := migrator.Get(&before, `INSERT INTO sessions
		(token_hash, user_id, created_at, last_seen_at, expires_at)
		VALUES ($1, $2, statement_timestamp() - interval '1 day',
		        statement_timestamp() - interval '20 minutes', statement_timestamp() + interval '29 days')
		RETURNING last_seen_at`, tokenHash[:], userID); err != nil {
		t.Fatal(err)
	}

	current, err := repository.Current(context.Background(), tokenHash)
	if err != nil {
		t.Fatal(err)
	}
	if current.UserID != userID || current.Username != "alice" || current.Email != "Alice@example.com" {
		t.Fatalf("unexpected current session: %#v", current)
	}
	var after time.Time
	if err := migrator.Get(&after, `SELECT last_seen_at FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
		t.Fatal(err)
	}
	if !after.After(before) || time.Since(after) > time.Minute {
		t.Fatalf("last_seen_at was not touched with database time: before=%s after=%s", before, after)
	}
}

func TestCurrentSessionRepositoryRejectsInactiveSessions(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewSessionRepository(runtime)
	userID := insertUser(t, migrator)

	tests := []struct {
		name     string
		created  string
		lastSeen string
		expires  string
		revoked  bool
	}{
		{name: "absolute expiry", created: "31 days", lastSeen: "1 hour", expires: "1 day"},
		{name: "idle expiry", created: "10 days", lastSeen: "8 days", expires: "1 day"},
		{name: "explicit expiry", created: "2 days", lastSeen: "1 day", expires: "-1 minute"},
		{name: "revoked", created: "1 day", lastSeen: "1 hour", expires: "1 day", revoked: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			tokenHash := sha256.Sum256([]byte(tt.name))
			insertSession(t, migrator, tokenHash, userID, tt.created, tt.lastSeen, tt.expires)
			if tt.revoked {
				if _, err := migrator.Exec(`DELETE FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := repository.Current(context.Background(), tokenHash); !errors.Is(err, application.ErrUnauthenticated) {
				t.Fatalf("Current error = %v; want unauthenticated", err)
			}
		})
	}
	unknownHash := sha256.Sum256([]byte("unknown"))
	if _, err := repository.Current(context.Background(), unknownHash); !errors.Is(err, application.ErrUnauthenticated) {
		t.Fatalf("unknown Current error = %v; want unauthenticated", err)
	}
}

func TestCurrentSessionRepositoryDoesNotTouchFreshActivity(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewSessionRepository(runtime)
	tokenHash := sha256.Sum256([]byte("fresh-session"))
	userID := insertUser(t, migrator)
	insertSession(t, migrator, tokenHash, userID, "1 day", "5 minutes", "29 days")

	var before time.Time
	if err := migrator.Get(&before, `SELECT last_seen_at FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.Current(context.Background(), tokenHash); err != nil {
		t.Fatal(err)
	}
	var after time.Time
	if err := migrator.Get(&after, `SELECT last_seen_at FROM sessions WHERE token_hash = $1`, tokenHash[:]); err != nil {
		t.Fatal(err)
	}
	if !after.Equal(before) {
		t.Fatalf("fresh last_seen_at changed: before=%s after=%s", before, after)
	}
}

func TestCurrentSessionRepositorySerializesConcurrentTouches(t *testing.T) {
	migrator, runtime := isolatedAuthDatabase(t)
	repository := authpostgres.NewSessionRepository(runtime)
	tokenHash := sha256.Sum256([]byte("concurrent-session"))
	userID := insertUser(t, migrator)
	insertSession(t, migrator, tokenHash, userID, "1 day", "20 minutes", "29 days")
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := migrator.Exec(`
		CREATE TABLE session_touch_audit (touches integer NOT NULL);
		INSERT INTO session_touch_audit VALUES (0);
		GRANT SELECT, UPDATE ON session_touch_audit TO ` + role + `;
		CREATE FUNCTION record_session_touch() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN
			UPDATE session_touch_audit SET touches = touches + 1;
			RETURN NEW;
		END $$;
		CREATE TRIGGER record_session_touch AFTER UPDATE OF last_seen_at ON sessions
		FOR EACH ROW EXECUTE FUNCTION record_session_touch();`); err != nil {
		t.Fatal(err)
	}

	const workers = 12
	start := make(chan struct{})
	errorsFound := make(chan error, workers)
	var wg sync.WaitGroup
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			current, err := repository.Current(context.Background(), tokenHash)
			if err == nil && (current.Username != "alice" || current.Email != "Alice@example.com") {
				err = fmt.Errorf("unexpected current session: %#v", current)
			}
			errorsFound <- err
		}()
	}
	close(start)
	wg.Wait()
	close(errorsFound)
	for err := range errorsFound {
		if err != nil {
			t.Fatal(err)
		}
	}
	var touches int
	if err := migrator.Get(&touches, `SELECT touches FROM session_touch_audit`); err != nil {
		t.Fatal(err)
	}
	if touches != 1 {
		t.Fatalf("concurrent stale lookups touched last_seen_at %d times; want 1", touches)
	}
}

func insertUser(t *testing.T, db *sqlx.DB) string {
	t.Helper()
	var userID string
	if err := db.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ('alice', 'Alice@example.com', 'alice@example.com', '$argon2id$hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	return userID
}

func insertSession(t *testing.T, db *sqlx.DB, tokenHash [sha256.Size]byte, userID, createdAgo, lastSeenAgo, expiresIn string) {
	t.Helper()
	if _, err := db.Exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
		VALUES ($1, $2, statement_timestamp() - $3::interval,
		        statement_timestamp() - $4::interval, statement_timestamp() + $5::interval)`,
		tokenHash[:], userID, createdAgo, lastSeenAgo, expiresIn); err != nil {
		t.Fatal(err)
	}
}

func isolatedAuthDatabase(t *testing.T) (*sqlx.DB, *sqlx.DB) {
	t.Helper()
	baseMigration := os.Getenv("TEST_MIGRATION_DATABASE_URL")
	baseRuntime := os.Getenv("TEST_DATABASE_URL")
	role := os.Getenv("TEST_DATABASE_RUNTIME_ROLE")
	if baseMigration == "" || baseRuntime == "" || role == "" {
		t.Skip("set TEST_MIGRATION_DATABASE_URL, TEST_DATABASE_URL and TEST_DATABASE_RUNTIME_ROLE")
	}
	admin, err := platformpostgres.Open(baseMigration)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("ft04_session_%d_%d", os.Getpid(), time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(`CREATE SCHEMA ` + quoted); err != nil {
		admin.Close()
		t.Fatal(err)
	}
	var migrator, runtime *sqlx.DB
	t.Cleanup(func() {
		if runtime != nil {
			runtime.Close()
		}
		if migrator != nil {
			migrator.Close()
		}
		_, _ = admin.Exec(`DROP SCHEMA ` + quoted + ` CASCADE`)
		admin.Close()
	})
	setSearchPath := func(raw string) string {
		parsed, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		query := parsed.Query()
		query.Set("search_path", schema)
		parsed.RawQuery = query.Encode()
		return parsed.String()
	}
	migrator, err = platformpostgres.Open(setSearchPath(baseMigration))
	if err != nil {
		t.Fatal(err)
	}
	runtime, err = platformpostgres.Open(setSearchPath(baseRuntime))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := platformmigrations.New(migrator.DB, role).Up(context.Background()); err != nil {
		t.Fatal(err)
	}
	return migrator, runtime
}
