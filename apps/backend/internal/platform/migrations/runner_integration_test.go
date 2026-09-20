package migrations_test

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
)

func TestAuthMigrationsAndRuntimePrivileges(t *testing.T) {
	migrator, runtime, scopedDSN, cleanup := isolatedDatabases(t)
	defer cleanup()
	runner := platformmigrations.New(migrator.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))

	counts := make(chan int, 2)
	errors := make(chan error, 2)
	var wg sync.WaitGroup
	concurrentRunners := []*platformmigrations.Runner{
		runnerForURL(t, scopedDSN),
		runnerForURL(t, scopedDSN),
	}
	for _, concurrentRunner := range concurrentRunners {
		wg.Add(1)
		go func(concurrentRunner *platformmigrations.Runner) {
			defer wg.Done()
			count, err := concurrentRunner.Up(context.Background())
			counts <- count
			errors <- err
		}(concurrentRunner)
	}
	wg.Wait()
	close(counts)
	close(errors)
	for err := range errors {
		if err != nil {
			t.Fatal(err)
		}
	}
	var total int
	for count := range counts {
		total += count
	}
	if total != 3 {
		t.Fatalf("concurrent runners applied %d migrations; want 3 in total", total)
	}
	if count, err := runner.Up(context.Background()); err != nil || count != 0 {
		t.Fatalf("repeated up = %d, %v; want no-op", count, err)
	}

	statuses, err := runner.Status(context.Background())
	if err != nil || len(statuses) != 3 || statuses[0].State != "applied" ||
		statuses[1].State != "applied" || statuses[2].State != "applied" {
		t.Fatalf("unexpected migration status: %#v, %v", statuses, err)
	}
	assertSchemaObjects(t, migrator)
	assertRuntimePrivileges(t, migrator, runtime)
	assertConstraints(t, migrator)
}

func TestAuthMigrationUpgradesLegacySecurityEventConstraint(t *testing.T) {
	migrator, _, _, cleanup := isolatedDatabases(t)
	defer cleanup()
	runner := platformmigrations.New(migrator.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))

	if count, err := runner.Up(context.Background()); err != nil || count != 3 {
		t.Fatalf("initial migration count = %d, %v; want 3", count, err)
	}
	if _, err := migrator.Exec(`ALTER TABLE security_events
		DROP CONSTRAINT security_events_type_check,
		ADD CONSTRAINT security_events_type_check
		CHECK (event_type IN ('signup', 'login', 'logout', 'session_rejected'))`); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`INSERT INTO security_events
		(event_type, outcome, request_id) VALUES ('login', 'success', 'legacy-login')`); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`DELETE FROM goose_db_version WHERE version_id = 3`); err != nil {
		t.Fatal(err)
	}

	if count, err := runner.Up(context.Background()); err != nil || count != 1 {
		t.Fatalf("upgrade migration count = %d, %v; want 1", count, err)
	}
	if _, err := migrator.Exec(`INSERT INTO security_events
		(event_type, outcome, request_id) VALUES ('password_change', 'success', 'password-change')`); err != nil {
		t.Fatalf("password change event after upgrade: %v", err)
	}
	var events int
	if err := migrator.Get(&events, `SELECT count(*) FROM security_events
		WHERE request_id IN ('legacy-login', 'password-change')`); err != nil || events != 2 {
		t.Fatalf("preserved and new event count = %d, %v; want 2", events, err)
	}
}

func TestReadinessRequiresCurrentAuthSchema(t *testing.T) {
	migrator, runtime, _, cleanup := isolatedDatabases(t)
	defer cleanup()
	checker := health.New(runtime, authpostgres.NewSchemaChecker(runtime), time.Second)
	server := httpapi.New(checker, slog.New(slog.NewJSONHandler(io.Discard, nil)),
		httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false), TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	request := func() int {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest("GET", "/api/health/ready", nil))
		return response.Code
	}
	if got := request(); got != 503 {
		t.Fatalf("readiness before migration = %d; want 503", got)
	}
	if _, err := platformmigrations.New(migrator.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE")).Up(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := request(); got != 200 {
		t.Fatalf("readiness after migration = %d; want 200", got)
	}
	if _, err := migrator.Exec(`ALTER TABLE sessions DROP COLUMN last_seen_at`); err != nil {
		t.Fatal(err)
	}
	if got := request(); got != 503 {
		t.Fatalf("readiness with a required column missing = %d; want 503", got)
	}
}

func isolatedDatabases(t *testing.T) (*sqlx.DB, *sqlx.DB, string, func()) {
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
	schema := fmt.Sprintf("ft03_%d_%d", os.Getpid(), time.Now().UnixNano())
	quoted := pgx.Identifier{schema}.Sanitize()
	if _, err := admin.Exec(`CREATE SCHEMA ` + quoted); err != nil {
		admin.Close()
		t.Fatal(err)
	}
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
	scopedMigrationDSN := setSearchPath(baseMigration)
	migrator, err := platformpostgres.Open(scopedMigrationDSN)
	if err != nil {
		t.Fatal(err)
	}
	runtime, err := platformpostgres.Open(setSearchPath(baseRuntime))
	if err != nil {
		t.Fatal(err)
	}
	cleanup := func() {
		runtime.Close()
		migrator.Close()
		_, _ = admin.Exec(`DROP SCHEMA ` + quoted + ` CASCADE`)
		admin.Close()
	}
	return migrator, runtime, scopedMigrationDSN, cleanup
}

func runnerForURL(t *testing.T, dsn string) *platformmigrations.Runner {
	t.Helper()
	db, err := platformpostgres.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return platformmigrations.New(db.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))
}

func assertSchemaObjects(t *testing.T, db *sqlx.DB) {
	t.Helper()
	for table, columns := range map[string][]string{
		"users":                    {"id", "username", "email", "email_normalized", "password_hash", "created_at"},
		"sessions":                 {"token_hash", "user_id", "created_at", "last_seen_at", "expires_at"},
		"security_events":          {"id", "user_id", "event_type", "outcome", "request_id", "metadata", "occurred_at"},
		"auth_rate_limit_attempts": {"id", "scope", "key_hash", "outcome", "request_id", "attempted_at", "expires_at"},
	} {
		for _, column := range columns {
			var exists bool
			if err := db.Get(&exists, `SELECT EXISTS (
				SELECT 1 FROM information_schema.columns
				WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2)`, table, column); err != nil || !exists {
				t.Fatalf("missing %s.%s: %v", table, column, err)
			}
		}
	}
	for _, name := range []string{
		"users_username_format_check", "users_username_reserved_check", "users_email_normalized_key",
		"sessions_user_id_fkey", "sessions_expiry_time_check", "security_events_metadata_object_check",
		"auth_rate_limit_attempts_scope_check", "auth_rate_limit_attempts_key_hash_length_check",
	} {
		var exists bool
		if err := db.Get(&exists, `SELECT EXISTS (
			SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
			WHERE n.nspname = current_schema() AND c.conname = $1)`, name); err != nil || !exists {
			t.Fatalf("missing constraint %s: %v", name, err)
		}
	}
	for _, name := range []string{
		"sessions_user_id_idx", "sessions_expires_at_idx", "security_events_user_id_occurred_at_idx",
		"security_events_occurred_at_idx", "auth_rate_limit_attempts_lookup_idx", "auth_rate_limit_attempts_expires_at_idx",
	} {
		var exists bool
		if err := db.Get(&exists, `SELECT EXISTS (
			SELECT 1 FROM pg_indexes WHERE schemaname = current_schema() AND indexname = $1)`, name); err != nil || !exists {
			t.Fatalf("missing index %s: %v", name, err)
		}
	}
}

func assertRuntimePrivileges(t *testing.T, migrator, runtime *sqlx.DB) {
	t.Helper()
	role := os.Getenv("TEST_DATABASE_RUNTIME_ROLE")
	checks := []struct {
		query string
		args  []any
		want  bool
	}{
		{`SELECT has_schema_privilege($1, current_schema(), 'USAGE')`, []any{role}, true},
		{`SELECT has_schema_privilege($1, current_schema(), 'CREATE')`, []any{role}, false},
		{`SELECT has_table_privilege($1, current_schema() || '.users', 'SELECT,INSERT,UPDATE')`, []any{role}, true},
		{`SELECT has_table_privilege($1, current_schema() || '.users', 'DELETE')`, []any{role}, false},
		{`SELECT has_table_privilege($1, current_schema() || '.security_events', 'SELECT,INSERT')`, []any{role}, true},
		{`SELECT has_table_privilege($1, current_schema() || '.security_events', 'UPDATE,DELETE')`, []any{role}, false},
		{`SELECT has_table_privilege($1, current_schema() || '.goose_db_version', 'SELECT')`, []any{role}, true},
		{`SELECT has_table_privilege($1, current_schema() || '.goose_db_version', 'INSERT,UPDATE,DELETE')`, []any{role}, false},
	}
	for _, check := range checks {
		var got bool
		if err := migrator.Get(&got, check.query, check.args...); err != nil || got != check.want {
			t.Fatalf("privilege check = %v, %v; want %v", got, err, check.want)
		}
	}
	if _, err := runtime.Exec(`CREATE TABLE runtime_must_not_create (id integer)`); err == nil {
		t.Fatal("runtime role unexpectedly has DDL privileges")
	}
}

func assertConstraints(t *testing.T, db *sqlx.DB) {
	t.Helper()
	var userID string
	if err := db.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ('valid_user', 'User@example.com', 'user@example.com', '$argon2id$hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	invalid := []string{
		`INSERT INTO users (username, email, email_normalized, password_hash) VALUES ('Bad', 'a@b.co', 'a@b.co', 'hash')`,
		`INSERT INTO users (username, email, email_normalized, password_hash) VALUES ('admin', 'a@b.co', 'a@b.co', 'hash')`,
		`INSERT INTO users (username, email, email_normalized, password_hash) VALUES ('other_user', 'Other@example.com', 'user@example.com', 'hash')`,
		`INSERT INTO users (username, email, email_normalized, password_hash) VALUES ('blank_hash', 'b@b.co', 'b@b.co', ' ')`,
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (decode(repeat('aa', 31), 'hex'), '` + userID + `', now() + interval '1 hour')`,
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (decode(repeat('aa', 32), 'hex'), '` + userID + `', now() - interval '1 hour')`,
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (decode(repeat('ab', 32), 'hex'), '00000000-0000-0000-0000-000000000000', now() + interval '1 hour')`,
		`INSERT INTO security_events (event_type, outcome, request_id, metadata) VALUES ('login', 'unknown', 'req-1', '{}')`,
		`INSERT INTO security_events (event_type, outcome, request_id, metadata) VALUES ('login', 'failure', 'req-2', '[]')`,
		`INSERT INTO auth_rate_limit_attempts (scope, key_hash, outcome, request_id, expires_at) VALUES ('raw_ip', decode(repeat('aa', 32), 'hex'), 'pending', 'req-3', now() + interval '1 hour')`,
		`INSERT INTO auth_rate_limit_attempts (scope, key_hash, outcome, request_id, expires_at) VALUES ('login_ip', decode(repeat('aa', 31), 'hex'), 'pending', 'req-4', now() + interval '1 hour')`,
		`INSERT INTO auth_rate_limit_attempts (scope, key_hash, outcome, request_id, expires_at) VALUES ('login_account', decode(repeat('aa', 32), 'hex'), 'rate_limited', 'req-5', now() + interval '1 hour')`,
		`INSERT INTO auth_rate_limit_attempts (scope, key_hash, outcome, request_id, expires_at) VALUES ('signup_ip', decode(repeat('aa', 32), 'hex'), 'failure', 'req-6', now() - interval '1 hour')`,
	}
	for _, statement := range invalid {
		if _, err := db.Exec(statement); err == nil {
			t.Fatalf("invalid row was accepted: %s", strings.Split(statement, " VALUES")[0])
		}
	}
}
