package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/jackc/pgx/v5"
	"github.com/jmoiron/sqlx"
)

type httpAdmissionHasher struct {
	calls int
	err   error
}

func (h *httpAdmissionHasher) Hash(context.Context, string) (string, error) {
	h.calls++
	return "new-hash", h.err
}

func TestChangePasswordHTTPWithSessionAdmission(t *testing.T) {
	for _, test := range []struct {
		name, password, code string
		active, denyRead     bool
		hashErr              error
		status, hashes       int
		clearCookies         bool
	}{
		{name: "inactive valid", password: "VERY_SECRET_PASSWORD", status: 401, code: "UNAUTHENTICATED", clearCookies: true},
		{name: "active invalid", password: "short", active: true, status: 422, code: "VALIDATION_ERROR"},
		{name: "inactive invalid", password: "short", status: 422, code: "VALIDATION_ERROR"},
		{name: "precheck infrastructure", password: "VERY_SECRET_PASSWORD", active: true, denyRead: true, status: 500, code: "INTERNAL_ERROR"},
		{name: "hash failure", password: "VERY_SECRET_PASSWORD", active: true, hashErr: errors.New("VERY_SECRET_HASH_ERROR"), status: 500, code: "INTERNAL_ERROR", hashes: 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			migrator, runtime := isolatedOnboardingHTTPDatabase(t)
			var userID string
			if err := migrator.Get(&userID, `INSERT INTO users (username, email, email_normalized, password_hash)
				VALUES ('alice', 'Alice@example.com', 'alice@example.com', 'old-hash') RETURNING id`); err != nil {
				t.Fatal(err)
			}
			tokenHash := application.HashSessionToken("VERY_SECRET_SESSION")
			if test.active {
				if _, err := migrator.Exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at)
					VALUES ($1, $2, statement_timestamp() - interval '1 day',
						statement_timestamp() - interval '20 minutes', statement_timestamp() + interval '29 days')`,
					tokenHash[:], userID); err != nil {
					t.Fatal(err)
				}
			}
			before := passwordChangeAdmissionHTTPState(t, migrator)
			if test.denyRead {
				role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
				if _, err := migrator.Exec(`REVOKE SELECT ON sessions FROM ` + role); err != nil {
					t.Fatal(err)
				}
				if err := authpostgres.NewPasswordChangeRepository(runtime).CheckActiveSession(context.Background(), tokenHash); err == nil || errors.Is(err, application.ErrUnauthenticated) {
					t.Fatalf("query outage was mapped as inactive/success: %v", err)
				}
			}
			hasher := &httpAdmissionHasher{err: test.hashErr}
			service := application.NewChangePasswordService(authpostgres.NewPasswordChangeRepository(runtime), hasher)
			var logs bytes.Buffer
			cookies := webcookie.NewPolicy(false)
			server := httpapi.New(health.New(runtime, authpostgres.NewSchemaChecker(runtime), time.Second),
				slog.New(slog.NewJSONHandler(&logs, nil)),
				httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
			authhttp.RegisterChangePassword(server, service, cookies)
			bootstrap := httptest.NewRecorder()
			server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
			var csrf httpapi.CSRFResponse
			if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
				t.Fatal(err)
			}
			body, err := json.Marshal(map[string]string{"password": test.password})
			if err != nil {
				t.Fatal(err)
			}
			request := httptest.NewRequest(http.MethodPost, "/api/auth/change-password", bytes.NewReader(body))
			request.Header.Set("Content-Type", "application/json")
			request.Header.Set("Origin", "http://127.0.0.1:3000")
			request.Header.Set("Sec-Fetch-Site", "same-origin")
			request.Header.Set("X-CSRF-Token", csrf.Token)
			request.AddCookie(bootstrap.Result().Cookies()[0])
			request.AddCookie(&http.Cookie{Name: "finance_session", Value: "VERY_SECRET_SESSION"})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)
			var payload httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if response.Code != test.status || payload.Code != test.code || hasher.calls != test.hashes {
				t.Fatalf("HTTP status/code/hash = %d/%s/%d", response.Code, payload.Code, hasher.calls)
			}
			if test.status == 422 {
				if codes := payload.FieldErrors["password"]; len(codes) != 1 || codes[0] != "invalid" {
					t.Fatalf("validation field errors = %v", payload.FieldErrors)
				}
			}
			responseCookies := response.Result().Cookies()
			if test.clearCookies {
				if len(responseCookies) != 2 {
					t.Fatalf("401 cookies = %v", responseCookies)
				}
				for _, cookie := range responseCookies {
					if cookie.Name != "finance_session" && cookie.Name != "finance_csrf" ||
						cookie.Value != "" || cookie.MaxAge != -1 || !cookie.Expires.Before(time.Now()) {
						t.Fatalf("cookie not expired: %#v", cookie)
					}
				}
			} else if len(responseCookies) != 0 {
				t.Fatal("validation/server failure cleared cookies")
			}
			if strings.Contains(response.Body.String(), "VERY_SECRET") || strings.Contains(logs.String(), "VERY_SECRET") {
				t.Fatal("HTTP response/log leaked a secret")
			}
			if passwordChangeAdmissionHTTPState(t, migrator) != before {
				t.Fatal("HTTP failure changed persisted password/session state")
			}
			requestID := response.Header().Get("X-Request-ID")
			if requestID == "" {
				t.Fatal("HTTP response lost request ID")
			}
			wantEvents := 1
			if test.denyRead {
				wantEvents = 0
			} else {
				assertPasswordChangeAdmissionHTTPEvent(t, migrator, requestID, "failure", test.active)
			}
			assertPasswordChangeAdmissionHTTPEventCount(t, migrator, requestID, wantEvents)
		})
	}
}

func passwordChangeAdmissionHTTPState(t *testing.T, db *sqlx.DB) string {
	t.Helper()
	var snapshot string
	if err := db.Get(&snapshot, `SELECT jsonb_build_object(
		'users', (SELECT jsonb_agg(to_jsonb(u) ORDER BY id) FROM users u),
		'sessions', (SELECT jsonb_agg(to_jsonb(s) ORDER BY token_hash) FROM sessions s))::text`); err != nil {
		t.Fatal(err)
	}
	return snapshot
}

func assertPasswordChangeAdmissionHTTPEvent(t *testing.T, db *sqlx.DB, requestID, wantOutcome string, wantUser bool) {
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

func assertPasswordChangeAdmissionHTTPEventCount(t *testing.T, db *sqlx.DB, requestID string, want int) {
	t.Helper()
	var count int
	if err := db.Get(&count, `SELECT count(*) FROM security_events WHERE request_id = $1`, requestID); err != nil {
		t.Fatal(err)
	}
	if count != want {
		t.Fatalf("security event count = %d; want %d", count, want)
	}
}
