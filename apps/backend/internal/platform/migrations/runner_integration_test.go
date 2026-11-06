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
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/idempotency"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"
	"finance-tracker/apps/api/internal/platform/webcookie"
	embedded "finance-tracker/apps/api/migrations"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
	"github.com/pressly/goose/v3"
)

func TestMigrationsAndRuntimePrivileges(t *testing.T) {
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
	if total != int(embedded.LatestVersion) {
		t.Fatalf("concurrent runners applied %d migrations; want %d in total", total, embedded.LatestVersion)
	}
	if count, err := runner.Up(context.Background()); err != nil || count != 0 {
		t.Fatalf("repeated up = %d, %v; want no-op", count, err)
	}

	statuses, err := runner.Status(context.Background())
	if err != nil || len(statuses) != int(embedded.LatestVersion) {
		t.Fatalf("unexpected migration status: %#v, %v", statuses, err)
	}
	for index, status := range statuses {
		if status.Version != int64(index+1) || status.State != "applied" {
			t.Fatalf("unexpected migration status: %#v", statuses)
		}
	}
	assertSchemaObjects(t, migrator)
	assertRuntimePrivileges(t, migrator, runtime)
	assertConstraints(t, migrator)
}

func TestAuthMigrationUpgradesLegacySecurityEventConstraint(t *testing.T) {
	migrator, _, _, cleanup := isolatedDatabases(t)
	defer cleanup()
	runner := platformmigrations.New(migrator.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))

	provider, err := goose.NewProvider(goose.DialectPostgres, migrator.DB, embedded.Files)
	if err != nil {
		t.Fatal(err)
	}
	results, err := provider.UpTo(context.Background(), 2)
	if err != nil || len(results) != 2 {
		t.Fatalf("legacy migration count = %d, %v; want 2", len(results), err)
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
	if count, err := runner.Up(context.Background()); err != nil || count != int(embedded.LatestVersion)-2 {
		t.Fatalf("upgrade migration count = %d, %v; want %d", count, err, embedded.LatestVersion-2)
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

func TestReadinessRequiresCurrentApplicationSchema(t *testing.T) {
	tests := []struct {
		name   string
		breaks string
	}{
		{name: "latest migration", breaks: fmt.Sprintf(`DELETE FROM goose_db_version WHERE version_id = %d`, embedded.LatestVersion)},
		{name: "auth column", breaks: `ALTER TABLE sessions DROP COLUMN last_seen_at`},
		{name: "ledger column", breaks: `ALTER TABLE accounts DROP COLUMN opening_balance_minor`},
		{name: "transaction column", breaks: `ALTER TABLE transactions DROP COLUMN occurred_at CASCADE`},
		{name: "idempotency column", breaks: `ALTER TABLE idempotency_records DROP COLUMN request_hash CASCADE`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			migrator, runtime, _, cleanup := isolatedDatabases(t)
			defer cleanup()
			schema := health.CombineSchemaCheckers(
				platformmigrations.NewSchemaChecker(runtime),
				authpostgres.NewSchemaChecker(runtime),
				ledgerpostgres.NewSchemaChecker(runtime),
				idempotency.NewSchemaChecker(runtime),
			)
			checker := health.New(runtime, schema, time.Second)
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
			if _, err := migrator.Exec(test.breaks); err != nil {
				t.Fatal(err)
			}
			if got := request(); got != 503 {
				t.Fatalf("readiness with missing %s = %d; want 503", test.name, got)
			}
		})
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
		"accounts":                 {"id", "user_id", "name", "name_normalized", "type", "opening_balance_minor", "tracking_start_date", "first_used_at", "archived_at", "version", "created_at", "updated_at"},
		"categories":               {"id", "user_id", "type", "name", "name_normalized", "color", "icon", "is_system_default", "first_used_at", "archived_at", "version", "created_at", "updated_at"},
		"transactions":             {"id", "user_id", "type", "amount_minor", "source_account_id", "destination_account_id", "category_id", "note", "occurred_at", "deleted_at", "undo_expires_at", "undo_token_hash", "version", "created_at", "updated_at"},
		"idempotency_records":      {"user_id", "operation", "idempotency_key", "request_hash", "resource_id", "response_metadata", "created_at", "expires_at"},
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
	definitions := []struct {
		table, column, dataType, nullable string
	}{
		{"accounts", "id", "uuid", "NO"},
		{"accounts", "user_id", "uuid", "NO"},
		{"accounts", "opening_balance_minor", "bigint", "NO"},
		{"accounts", "tracking_start_date", "date", "NO"},
		{"accounts", "first_used_at", "timestamp with time zone", "YES"},
		{"accounts", "archived_at", "timestamp with time zone", "YES"},
		{"accounts", "version", "integer", "NO"},
		{"accounts", "created_at", "timestamp with time zone", "NO"},
		{"accounts", "updated_at", "timestamp with time zone", "NO"},
		{"categories", "id", "uuid", "NO"},
		{"categories", "user_id", "uuid", "NO"},
		{"categories", "is_system_default", "boolean", "NO"},
		{"categories", "first_used_at", "timestamp with time zone", "YES"},
		{"categories", "archived_at", "timestamp with time zone", "YES"},
		{"categories", "version", "integer", "NO"},
		{"categories", "created_at", "timestamp with time zone", "NO"},
		{"categories", "updated_at", "timestamp with time zone", "NO"},
		{"transactions", "id", "uuid", "NO"},
		{"transactions", "amount_minor", "bigint", "NO"},
		{"transactions", "source_account_id", "uuid", "YES"},
		{"transactions", "destination_account_id", "uuid", "YES"},
		{"transactions", "category_id", "uuid", "YES"},
		{"transactions", "note", "text", "YES"},
		{"transactions", "occurred_at", "timestamp with time zone", "NO"},
		{"transactions", "deleted_at", "timestamp with time zone", "YES"},
		{"transactions", "undo_expires_at", "timestamp with time zone", "YES"},
		{"transactions", "undo_token_hash", "bytea", "YES"},
		{"transactions", "version", "integer", "NO"},
		{"idempotency_records", "user_id", "uuid", "NO"},
		{"idempotency_records", "idempotency_key", "character varying", "NO"},
		{"idempotency_records", "request_hash", "bytea", "NO"},
		{"idempotency_records", "resource_id", "uuid", "YES"},
		{"idempotency_records", "response_metadata", "jsonb", "NO"},
		{"idempotency_records", "created_at", "timestamp with time zone", "NO"},
		{"idempotency_records", "expires_at", "timestamp with time zone", "NO"},
	}
	for _, definition := range definitions {
		var got struct {
			DataType   string `db:"data_type"`
			IsNullable string `db:"is_nullable"`
		}
		if err := db.Get(&got, `SELECT data_type, is_nullable FROM information_schema.columns
			WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
			definition.table, definition.column); err != nil ||
			got.DataType != definition.dataType || got.IsNullable != definition.nullable {
			t.Fatalf("unexpected %s.%s definition: %#v, %v", definition.table, definition.column, got, err)
		}
	}
	for _, name := range []string{
		"users_username_format_check", "users_username_reserved_check", "users_email_normalized_key",
		"sessions_user_id_fkey", "sessions_expiry_time_check", "security_events_metadata_object_check",
		"auth_rate_limit_attempts_scope_check", "auth_rate_limit_attempts_key_hash_length_check",
		"accounts_user_id_fkey", "accounts_user_id_id_key", "accounts_name_check",
		"accounts_name_normalized_check", "accounts_type_check", "accounts_version_check",
		"categories_user_id_fkey", "categories_user_id_id_key", "categories_user_id_id_type_key",
		"categories_type_check", "categories_name_check", "categories_name_normalized_check",
		"categories_color_check", "categories_icon_check", "categories_version_check",
		"transactions_user_id_fkey", "transactions_source_account_fkey", "transactions_destination_account_fkey",
		"transactions_category_type_fkey", "transactions_type_check", "transactions_amount_check",
		"transactions_version_check", "transactions_note_check", "transactions_shape_check", "transactions_undo_state_check",
		"idempotency_records_user_id_fkey", "idempotency_records_key_check", "idempotency_records_request_hash_check",
		"idempotency_records_metadata_object_check", "idempotency_records_retention_check",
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
		"accounts_active_name_key", "categories_active_type_name_key",
		"transactions_user_occurred_at_idx", "transactions_source_balance_idx", "transactions_destination_balance_idx",
		"transactions_category_occurred_at_idx", "transactions_undo_expires_at_idx", "idempotency_records_expires_at_idx",
	} {
		var exists bool
		if err := db.Get(&exists, `SELECT EXISTS (
			SELECT 1 FROM pg_indexes WHERE schemaname = current_schema() AND indexname = $1)`, name); err != nil || !exists {
			t.Fatalf("missing index %s: %v", name, err)
		}
	}
	for _, table := range []string{"budgets", "budget_items"} {
		var exists bool
		if err := db.Get(&exists, `SELECT to_regclass(current_schema() || '.' || $1) IS NOT NULL`, table); err != nil || exists {
			t.Fatalf("unexpected table %s: exists=%v, err=%v", table, exists, err)
		}
	}
	var currentBalanceExists bool
	if err := db.Get(&currentBalanceExists, `SELECT EXISTS (
		SELECT 1 FROM information_schema.columns
		WHERE table_schema = current_schema() AND table_name = 'accounts' AND column_name = 'current_balance')`); err != nil || currentBalanceExists {
		t.Fatalf("unexpected accounts.current_balance: exists=%v, err=%v", currentBalanceExists, err)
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
		{`SELECT has_table_privilege($1, current_schema() || '.accounts', 'SELECT,INSERT,UPDATE,DELETE')`, []any{role}, true},
		{`SELECT has_table_privilege($1, current_schema() || '.accounts', 'TRUNCATE,REFERENCES,TRIGGER')`, []any{role}, false},
		{`SELECT has_table_privilege($1, current_schema() || '.categories', 'SELECT,INSERT,DELETE')`, []any{role}, true},
		{`SELECT has_table_privilege($1, current_schema() || '.categories', 'UPDATE,TRUNCATE,REFERENCES,TRIGGER')`, []any{role}, false},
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
	var userID string
	if err := migrator.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ('runtime_owner', 'runtime@example.com', 'runtime@example.com', '$argon2id$hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	if _, err := runtime.Exec(`INSERT INTO accounts
		(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date)
		VALUES ('10000000-0000-0000-0000-000000000001', $1, 'Runtime cash', 'runtime cash', 'cash', -100, '2026-09-21')`, userID); err != nil {
		t.Fatalf("runtime account insert: %v", err)
	}
	if _, err := runtime.Exec(`INSERT INTO categories
		(id, user_id, type, name, name_normalized, color, icon, is_system_default)
		VALUES ('20000000-0000-0000-0000-000000000001', $1, 'expense', 'Runtime category', 'runtime category', '#737373', 'circle', false)`, userID); err != nil {
		t.Fatalf("runtime category insert: %v", err)
	}
	if _, err := runtime.Exec(`UPDATE accounts SET name = 'Runtime cash updated', name_normalized = 'runtime cash updated'
		WHERE user_id = $1`, userID); err != nil {
		t.Fatalf("runtime role could not update accounts: %v", err)
	}
	if _, err := runtime.Exec(`DELETE FROM accounts WHERE user_id = $1`, userID); err != nil {
		t.Fatalf("runtime account delete: %v", err)
	}
	for _, column := range []string{"id", "user_id", "type", "is_system_default", "created_at"} {
		if _, err := runtime.Exec(`UPDATE categories SET `+column+`=`+column+` WHERE user_id=$1`, userID); err == nil {
			t.Fatalf("runtime role unexpectedly updated %s", column)
		}
	}
	if _, err := runtime.Exec(`UPDATE categories SET name='Renamed', name_normalized='renamed', color='#16A34A',icon='gift',archived_at=now(),version=version+1,updated_at=now(),first_used_at=now() WHERE user_id=$1`, userID); err != nil {
		t.Fatal("runtime lifecycle update", err)
	}
	if _, err := runtime.Exec(`DELETE FROM categories WHERE user_id = $1`, userID); err != nil {
		t.Fatal("runtime category delete", err)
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
	assertLedgerConstraints(t, db, userID)
}

func assertLedgerConstraints(t *testing.T, db *sqlx.DB, firstUserID string) {
	t.Helper()
	var secondUserID string
	if err := db.Get(&secondUserID, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ('ledger_user', 'ledger@example.com', 'ledger@example.com', '$argon2id$hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	insertAccount := `INSERT INTO accounts
		(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date)
		VALUES ($1, $2, $3, $4, $5, $6, '2026-09-21')`
	if _, err := db.Exec(insertAccount, "30000000-0000-0000-0000-000000000001", firstUserID, "Straße", "strasse", "bank", int64(-5000)); err != nil {
		t.Fatalf("valid signed account: %v", err)
	}
	if _, err := db.Exec(insertAccount, "30000000-0000-0000-0000-000000000002", firstUserID, "STRASSE", "strasse", "cash", int64(0)); err == nil {
		t.Fatal("duplicate active account name for one owner was accepted")
	}
	if _, err := db.Exec(insertAccount, "30000000-0000-0000-0000-000000000003", secondUserID, "STRASSE", "strasse", "e_wallet", int64(5000)); err != nil {
		t.Fatalf("same account name for another owner: %v", err)
	}
	if _, err := db.Exec(`UPDATE accounts SET archived_at = now() WHERE id = '30000000-0000-0000-0000-000000000001'`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(insertAccount, "30000000-0000-0000-0000-000000000004", firstUserID, "STRASSE", "strasse", "cash", int64(0)); err != nil {
		t.Fatalf("archived account name reuse: %v", err)
	}

	insertCategory := `INSERT INTO categories
		(id, user_id, type, name, name_normalized, color, icon, is_system_default)
		VALUES ($1, $2, $3, $4, $5, '#737373', 'circle', false)`
	if _, err := db.Exec(insertCategory, "40000000-0000-0000-0000-000000000001", firstUserID, "income", "Café", "café"); err != nil {
		t.Fatalf("valid category: %v", err)
	}
	if _, err := db.Exec(insertCategory, "40000000-0000-0000-0000-000000000002", firstUserID, "income", "CAFE", "café"); err == nil {
		t.Fatal("duplicate active category name within owner and type was accepted")
	}
	if _, err := db.Exec(insertCategory, "40000000-0000-0000-0000-000000000003", firstUserID, "expense", "Café", "café"); err != nil {
		t.Fatalf("same category name in another type: %v", err)
	}
	if _, err := db.Exec(insertCategory, "40000000-0000-0000-0000-000000000004", secondUserID, "income", "Café", "café"); err != nil {
		t.Fatalf("same category name for another owner: %v", err)
	}
	if _, err := db.Exec(`UPDATE categories SET archived_at = now() WHERE id = '40000000-0000-0000-0000-000000000001'`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(insertCategory, "40000000-0000-0000-0000-000000000005", firstUserID, "income", "CAFE", "café"); err != nil {
		t.Fatalf("archived category name reuse: %v", err)
	}

	invalid := []struct {
		name  string
		query string
		args  []any
	}{
		{name: "account owner", query: insertAccount, args: []any{"30000000-0000-0000-0000-000000000010", "00000000-0000-0000-0000-000000000000", "Missing owner", "missing owner", "cash", int64(0)}},
		{name: "account type", query: insertAccount, args: []any{"30000000-0000-0000-0000-000000000011", firstUserID, "Card", "card", "credit_card", int64(0)}},
		{name: "account name", query: insertAccount, args: []any{"30000000-0000-0000-0000-000000000012", firstUserID, " padded ", "padded", "cash", int64(0)}},
		{name: "account version", query: `INSERT INTO accounts
			(id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date, version)
			VALUES ('30000000-0000-0000-0000-000000000013', $1, 'Version', 'version', 'cash', 0, '2026-09-21', 0)`, args: []any{firstUserID}},
		{name: "category owner", query: insertCategory, args: []any{"40000000-0000-0000-0000-000000000010", "00000000-0000-0000-0000-000000000000", "income", "Missing owner", "missing owner"}},
		{name: "category type", query: insertCategory, args: []any{"40000000-0000-0000-0000-000000000011", firstUserID, "transfer", "Transfer", "transfer"}},
		{name: "category name", query: `INSERT INTO categories
			(id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES ('40000000-0000-0000-0000-000000000012', $1, 'income', ' padded ', 'padded', '#737373', 'circle', false)`, args: []any{firstUserID}},
		{name: "category color", query: `INSERT INTO categories
			(id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES ('40000000-0000-0000-0000-000000000013', $1, 'income', 'Color', 'color', ' ', 'circle', false)`, args: []any{firstUserID}},
		{name: "category icon", query: `INSERT INTO categories
			(id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES ('40000000-0000-0000-0000-000000000014', $1, 'income', 'Icon', 'icon', '#737373', ' ', false)`, args: []any{firstUserID}},
	}
	for _, test := range invalid {
		if _, err := db.Exec(test.query, test.args...); err == nil {
			t.Fatalf("invalid %s was accepted", test.name)
		}
	}
	if _, err := db.Exec(`DELETE FROM users WHERE id = $1`, firstUserID); err == nil {
		t.Fatal("owner with ledger records was deleted despite RESTRICT ownership foreign keys")
	}
}
