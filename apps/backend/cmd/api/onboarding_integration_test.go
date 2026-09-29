package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/config"
	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	platformpostgres "finance-tracker/apps/api/internal/platform/postgres"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
)

func TestOnboardingHTTPUsesSessionOwnerAndAtomicLedgerPersistence(t *testing.T) {
	migrator, runtime := isolatedOnboardingHTTPDatabase(t)
	firstOwner := insertOnboardingHTTPUser(t, migrator, "owner_a")
	secondOwner := insertOnboardingHTTPUser(t, migrator, "owner_b")
	insertOnboardingHTTPSession(t, migrator, firstOwner, "session-a")
	insertOnboardingHTTPSession(t, migrator, secondOwner, "session-b")

	var secret [32]byte
	secret[0] = 1
	var logs bytes.Buffer
	handler, err := newAPIHandler(config.Config{
		Environment: "development", TrustedOrigins: []string{"http://127.0.0.1:3000"},
		AuthRateLimitHMACSecret: secret, SignUpRateLimitAttempts: 5, SignUpRateLimitWindow: time.Hour,
		LoginIPRateLimitAttempts: 20, LoginIPRateLimitWindow: 15 * time.Minute,
		LoginAccountRateLimitAttempts: 5, LoginAccountRateLimitWindow: 15 * time.Minute,
		LoginDelayBase: 250 * time.Millisecond, LoginDelayMax: 2 * time.Second,
		ReadinessTimeout: time.Second,
	}, runtime, slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, token, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(method, path, strings.NewReader(body))
		request.AddCookie(&http.Cookie{Name: "finance_session", Value: token})
		if method == http.MethodPost {
			csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
			request.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
			request.Header.Set("X-CSRF-Token", csrf)
			request.Header.Set("Origin", "http://127.0.0.1:3000")
			request.Header.Set("Sec-Fetch-Site", "same-origin")
		}
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("%s %s = %d %q; want %d", method, path, response.Code, response.Body.String(), want)
		}
		return response
	}
	accounts := func(token string, want int) []map[string]any {
		t.Helper()
		response := call(http.MethodGet, "/api/accounts", token, "", http.StatusOK)
		var items []map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &items); err != nil || len(items) != want || items == nil {
			t.Fatalf("accounts = %q, %v; want %d", response.Body.String(), err, want)
		}
		return items
	}
	accounts("session-a", 0)
	invalid := call(http.MethodPost, "/api/onboarding/complete", "session-a",
		`{"name":" ","type":"card","openingBalanceMinor":"0","trackingStartDate":"2026-02-30"}`,
		http.StatusUnprocessableEntity)
	var validation struct {
		Code        string              `json:"code"`
		FieldErrors map[string][]string `json:"fieldErrors"`
	}
	if err := json.Unmarshal(invalid.Body.Bytes(), &validation); err != nil {
		t.Fatal(err)
	}
	if validation.Code != "VALIDATION_ERROR" || len(validation.FieldErrors["name"]) == 0 ||
		len(validation.FieldErrors["type"]) == 0 || len(validation.FieldErrors["trackingStartDate"]) == 0 {
		t.Fatalf("invalid first account response = %#v", validation)
	}
	assertOnboardingHTTPCount(t, migrator, "accounts", firstOwner, 0)
	call(http.MethodPost, "/api/onboarding/prepare", "session-a", "", http.StatusNoContent)
	call(http.MethodPost, "/api/onboarding/prepare", "session-a", "", http.StatusNoContent)
	assertOnboardingHTTPCount(t, migrator, "categories", firstOwner, 18)
	assertOnboardingHTTPCount(t, migrator, "categories", secondOwner, 0)

	created := call(http.MethodPost, "/api/onboarding/complete", "session-a",
		`{"name":"Cash","type":"cash","openingBalanceMinor":"-125075","trackingStartDate":"2026-09-22"}`,
		http.StatusCreated)
	var account map[string]any
	if err := json.Unmarshal(created.Body.Bytes(), &account); err != nil {
		t.Fatal(err)
	}
	if account["openingBalanceMinor"] != "-125075" || account["balanceMinor"] != "-125075" ||
		account["trackingStartDate"] != "2026-09-22" || account["hasBeenUsed"] != false || len(account) != 8 {
		t.Fatalf("created account = %#v", account)
	}
	conflict := call(http.MethodPost, "/api/onboarding/complete", "session-a",
		`{"name":"Another","type":"bank","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`,
		http.StatusConflict)
	if !strings.Contains(conflict.Body.String(), `"code":"ONBOARDING_ALREADY_COMPLETED"`) {
		t.Fatalf("conflict response = %q", conflict.Body.String())
	}
	assertOnboardingHTTPCount(t, migrator, "accounts", firstOwner, 1)
	assertOnboardingHTTPCount(t, migrator, "categories", firstOwner, 18)
	if got := accounts("session-a", 1)[0]; got["id"] != account["id"] {
		t.Fatalf("listed account = %#v", got)
	}
	accounts("session-b", 0)
	call(http.MethodGet, "/api/accounts", "unknown-session", "", http.StatusUnauthorized)
	expiredHash := authapplication.HashSessionToken("expired-session")
	if _, err := migrator.Exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
		VALUES ($1, $2, now() - interval '2 days', now() - interval '2 days', now() - interval '1 day')`,
		expiredHash[:], firstOwner); err != nil {
		t.Fatal(err)
	}
	call(http.MethodGet, "/api/accounts", "expired-session", "", http.StatusUnauthorized)
	insertOnboardingHTTPSession(t, migrator, firstOwner, "revoked-session")
	revokedHash := authapplication.HashSessionToken("revoked-session")
	if _, err := migrator.Exec(`DELETE FROM sessions WHERE token_hash = $1`, revokedHash[:]); err != nil {
		t.Fatal(err)
	}
	call(http.MethodGet, "/api/accounts", "revoked-session", "", http.StatusUnauthorized)

	if _, err := migrator.Exec(`UPDATE accounts SET archived_at = now() WHERE id = $1`, account["id"]); err != nil {
		t.Fatal(err)
	}
	accounts("session-a", 0)
	if strings.Contains(logs.String(), "session-a") || strings.Contains(logs.String(), "-125075") ||
		strings.Contains(logs.String(), string(firstOwner)) {
		t.Fatalf("sensitive data in logs: %s", logs.String())
	}
}

func isolatedOnboardingHTTPDatabase(t *testing.T) (*sqlx.DB, *sqlx.DB) {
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
	schema := fmt.Sprintf("ft08c_http_%d_%d", os.Getpid(), time.Now().UnixNano())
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
	withSearchPath := func(raw string) string {
		parsed, err := url.Parse(raw)
		if err != nil {
			t.Fatal(err)
		}
		query := parsed.Query()
		query.Set("search_path", schema)
		parsed.RawQuery = query.Encode()
		return parsed.String()
	}
	migrator, err = platformpostgres.Open(withSearchPath(baseMigration))
	if err != nil {
		t.Fatal(err)
	}
	runtime, err = platformpostgres.Open(withSearchPath(baseRuntime))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := platformmigrations.New(migrator.DB, role).Up(context.Background()); err != nil {
		t.Fatal(err)
	}
	return migrator, runtime
}

func insertOnboardingHTTPUser(t *testing.T, db *sqlx.DB, username string) string {
	t.Helper()
	var id string
	if err := db.Get(&id, `INSERT INTO users (username, email, email_normalized, password_hash)
		VALUES ($1, $2, $2, '$argon2id$test') RETURNING id`, username, username+"@example.com"); err != nil {
		t.Fatal(err)
	}
	return id
}

func insertOnboardingHTTPSession(t *testing.T, db *sqlx.DB, userID, rawToken string) {
	t.Helper()
	hash := authapplication.HashSessionToken(rawToken)
	if _, err := db.Exec(`INSERT INTO sessions (token_hash, user_id, expires_at)
		VALUES ($1, $2, now() + interval '30 days')`, hash[:], userID); err != nil {
		t.Fatal(err)
	}
}

func assertOnboardingHTTPCount(t *testing.T, db *sqlx.DB, table, owner string, want int) {
	t.Helper()
	var count int
	switch table {
	case "accounts":
		if err := db.Get(&count, `SELECT count(*) FROM accounts WHERE user_id = $1`, owner); err != nil {
			t.Fatal(err)
		}
	case "categories":
		if err := db.Get(&count, `SELECT count(*) FROM categories WHERE user_id = $1`, owner); err != nil {
			t.Fatal(err)
		}
	default:
		t.Fatalf("unexpected table %q", table)
	}
	if count != want {
		t.Fatalf("%s count for %s = %d; want %d", table, owner, count, want)
	}
}
