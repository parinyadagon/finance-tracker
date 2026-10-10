package main

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/platform/config"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/postgres"
	"github.com/labstack/echo/v5"
)

type fix06LogSink chan []byte

func (s fix06LogSink) Write(p []byte) (int, error) {
	s <- append([]byte(nil), p...)
	return len(p), nil
}
func (s fix06LogSink) next(t *testing.T) map[string]any {
	t.Helper()
	select {
	case p := <-s:
		if strings.Contains(string(p), "SECRET") {
			t.Fatal("secret leaked in log")
		}
		var record map[string]any
		if err := json.Unmarshal(p, &record); err != nil {
			t.Fatal(err)
		}
		return record
	case <-time.After(3 * time.Second):
		t.Fatal("missing request log")
		return nil
	}
}
func fix06Config() config.Config {
	return config.Config{
		Environment: "development", TrustedOrigins: []string{"http://127.0.0.1:3000"}, AuthRateLimitHMACSecret: [32]byte{1}, SignUpEnabled: true,
		SignUpRateLimitAttempts: 20, SignUpRateLimitWindow: time.Hour, LoginIPRateLimitAttempts: 20, LoginIPRateLimitWindow: time.Hour,
		LoginAccountRateLimitAttempts: 20, LoginAccountRateLimitWindow: time.Hour, LoginDelayBase: time.Millisecond, LoginDelayMax: time.Millisecond, ReadinessTimeout: time.Second,
	}
}

type fix06Response struct {
	status int
	header http.Header
	body   []byte
	log    map[string]any
}

func fix06Post(t *testing.T, server *httptest.Server, logs fix06LogSink, path, body, session string) fix06Response {
	t.Helper()
	bootstrap, err := server.Client().Get(server.URL + "/api/auth/csrf")
	if err != nil {
		t.Fatal(err)
	}
	var csrf httpapi.CSRFResponse
	if err = json.NewDecoder(bootstrap.Body).Decode(&csrf); err != nil {
		t.Fatal(err)
	}
	bootstrap.Body.Close()
	logs.next(t)
	request, err := http.NewRequest(http.MethodPost, server.URL+path+"?note=FINANCE_SECRET", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.Header.Set("X-Request-ID", "UNTRUSTED_SECRET")
	request.AddCookie(bootstrap.Cookies()[0])
	if session != "" {
		request.AddCookie(&http.Cookie{Name: "finance_session", Value: session})
	}
	response, err := server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	record := logs.next(t)
	if strings.Contains(string(payload), "SECRET") || record["requestId"] != response.Header.Get("X-Request-ID") || record["route"] != path || record["status"] != float64(response.StatusCode) {
		t.Fatal("sanitization/correlation changed")
	}
	return fix06Response{response.StatusCode, response.Header, payload, record}
}
func (r fix06Response) assertError(t *testing.T, status int, code, operation string) {
	t.Helper()
	var envelope httpapi.ErrorResponse
	if err := json.Unmarshal(r.body, &envelope); err != nil {
		t.Fatal(err)
	}
	if r.status != status || envelope.Code != code || envelope.RequestID != r.log["requestId"] || envelope.Message != http.StatusText(status) {
		t.Fatalf("public contract = %d/%s", r.status, envelope.Code)
	}
	if operation == "" {
		if r.log["diagnostic"] != nil {
			t.Fatal("business error received internal diagnostic")
		}
	} else {
		diagnostic, ok := r.log["diagnostic"].(map[string]any)
		if !ok || diagnostic["operation"] != operation || diagnostic["category"] != "database" {
			t.Fatalf("diagnostic = %v", r.log["diagnostic"])
		}
	}
}

func TestFIX06AuthFaultsOverTCPAndPostgres(t *testing.T) {
	for _, test := range []struct {
		name, path, body, session, trigger, operation string
		success                                       bool
	}{
		{name: "signup validation event", path: "/api/auth/sign-up", body: `{"username":"alice","email":"alice@example.com","password":"short"}`, trigger: `CREATE TRIGGER diagnostic_fault BEFORE INSERT ON security_events FOR EACH ROW EXECUTE FUNCTION diagnostic_failure()`, operation: "auth.signup_failure_event_insert"},
		{name: "login authentication event", path: "/api/auth/login", body: `{"identifier":"missing","password":"PASSWORD_SECRET"}`, trigger: `CREATE TRIGGER diagnostic_fault BEFORE INSERT ON security_events FOR EACH ROW EXECUTE FUNCTION diagnostic_failure()`, operation: "auth.login_failure_event_insert"},
		{name: "password ownership event", path: "/api/auth/change-password", body: `{"password":"PASSWORD_SECRET"}`, session: "SESSION_SECRET", trigger: `CREATE TRIGGER diagnostic_fault BEFORE INSERT ON security_events FOR EACH ROW EXECUTE FUNCTION diagnostic_failure()`, operation: "auth.password_change_event_insert"},
		{name: "signup session rollback retry", path: "/api/auth/sign-up", body: `{"username":"alice","email":"alice@example.com","password":"PASSWORD_SECRET"}`, trigger: `CREATE TRIGGER diagnostic_fault BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION diagnostic_failure()`, operation: "auth.registration_session_insert", success: true},
		{name: "signup commit rollback retry", path: "/api/auth/sign-up", body: `{"username":"alice","email":"alice@example.com","password":"PASSWORD_SECRET"}`, trigger: `CREATE CONSTRAINT TRIGGER diagnostic_fault AFTER INSERT ON security_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.outcome = 'success') EXECUTE FUNCTION diagnostic_failure()`, operation: "auth.registration_commit", success: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			admin, db := isolatedOnboardingHTTPDatabase(t)
			if _, err := admin.Exec(`CREATE FUNCTION diagnostic_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='PASSWORD_SECRET', DETAIL='TOKEN_SECRET', HINT='QUERY_SECRET'; END $$;` + test.trigger); err != nil {
				t.Fatal(err)
			}
			logs := make(fix06LogSink, 8)
			handler, err := newAPIHandler(fix06Config(), db, slog.New(slog.NewJSONHandler(logs, nil)))
			if err != nil {
				t.Fatal(err)
			}
			server := httptest.NewServer(handler)
			defer server.Close()
			response := fix06Post(t, server, logs, test.path, test.body, test.session)
			response.assertError(t, 500, "INTERNAL_ERROR", test.operation)
			if response.header.Get("Set-Cookie") != "" {
				t.Fatal("internal failure changed cookies")
			}
			var users, sessions, events int
			if err := admin.Get(&users, `SELECT count(*) FROM users`); err != nil {
				t.Fatal(err)
			}
			if err := admin.Get(&sessions, `SELECT count(*) FROM sessions`); err != nil {
				t.Fatal(err)
			}
			if err := admin.Get(&events, `SELECT count(*) FROM security_events`); err != nil {
				t.Fatal(err)
			}
			expectedEvents := 0
			if test.success {
				expectedEvents = 1
			}
			if users != 0 || sessions != 0 || events != expectedEvents {
				t.Fatal("auth failure partially committed")
			}
			var pending int
			if err := admin.Get(&pending, `SELECT count(*) FROM auth_rate_limit_attempts WHERE outcome='pending'`); err != nil {
				t.Fatal(err)
			}
			if test.success && pending != 0 {
				t.Fatal("recording failure did not finalize reservation")
			}
			if !test.success && test.path != "/api/auth/change-password" && pending == 0 {
				t.Fatal("event failure finalized reservation outside transaction")
			}
			table := "security_events"
			if strings.Contains(test.trigger, "ON sessions") {
				table = "sessions"
			}
			if _, err := admin.Exec(`DROP TRIGGER diagnostic_fault ON ` + table); err != nil {
				t.Fatal(err)
			}
			retry := fix06Post(t, server, logs, test.path, test.body, test.session)
			if test.success {
				if retry.status != 201 || retry.header.Get("Set-Cookie") == "" || retry.log["diagnostic"] != nil {
					t.Fatal("retry did not commit safely")
				}
			} else {
				status, code := 401, "UNAUTHENTICATED"
				if test.path == "/api/auth/sign-up" {
					status, code = 422, "VALIDATION_ERROR"
				}
				retry.assertError(t, status, code, "")
			}
			var count int
			if err := admin.Get(&count, `SELECT count(*) FROM security_events WHERE request_id=$1 AND metadata='{}'::jsonb`, retry.log["requestId"]); err != nil {
				t.Fatal(err)
			}
			if count != 1 {
				t.Fatal("retry security event missing or sensitive metadata present")
			}
		})
	}
}

func TestFIX06AuthValidationOwnershipAndRateLimitOverTCP(t *testing.T) {
	admin, db := isolatedOnboardingHTTPDatabase(t)
	cfg := fix06Config()
	cfg.SignUpRateLimitAttempts = 1
	logs := make(fix06LogSink, 8)
	handler, err := newAPIHandler(cfg, db, slog.New(slog.NewJSONHandler(logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	invalid := fix06Post(t, server, logs, "/api/auth/sign-up", `{"username":"alice","email":"alice@example.com","password":"short"}`, "")
	invalid.assertError(t, 422, "VALIDATION_ERROR", "")
	var envelope httpapi.ErrorResponse
	json.Unmarshal(invalid.body, &envelope)
	if len(envelope.FieldErrors["password"]) != 1 || envelope.FieldErrors["password"][0] != "invalid" {
		t.Fatal("validation field contract changed")
	}
	limited := fix06Post(t, server, logs, "/api/auth/sign-up", `{"username":"alice","email":"alice@example.com","password":"PASSWORD_SECRET"}`, "")
	limited.assertError(t, 429, "RATE_LIMITED", "")
	if limited.header.Get("Retry-After") == "" {
		t.Fatal("rate-limit retry header missing")
	}
	unauth := fix06Post(t, server, logs, "/api/auth/login", `{"identifier":"missing","password":"PASSWORD_SECRET"}`, "")
	unauth.assertError(t, 401, "UNAUTHENTICATED", "")
	inactive := fix06Post(t, server, logs, "/api/auth/change-password", `{"password":"PASSWORD_SECRET"}`, "SESSION_SECRET")
	inactive.assertError(t, 401, "UNAUTHENTICATED", "")
	if inactive.header.Get("Set-Cookie") == "" {
		t.Fatal("inactive session cookies not cleared")
	}
	for _, r := range []fix06Response{invalid, limited, unauth, inactive} {
		var count int
		if err := admin.GetContext(context.Background(), &count, `SELECT count(*) FROM security_events WHERE request_id=$1 AND metadata='{}'::jsonb`, r.log["requestId"]); err != nil {
			t.Fatal(err)
		}
		if count != 1 {
			t.Fatal("business failure security event missing")
		}
	}
}

func TestFIX06HTTPDatabaseContextFailures(t *testing.T) {
	for _, canceled := range []bool{false, true} {
		name, category := "deadline", "timeout"
		if canceled {
			name, category = "canceled", "canceled"
		}
		t.Run(name, func(t *testing.T) {
			admin, db := isolatedOnboardingHTTPDatabase(t)
			blocker, err := admin.BeginTxx(context.Background(), nil)
			if err != nil {
				t.Fatal(err)
			}
			defer blocker.Rollback()
			if _, err = blocker.Exec(`LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE`); err != nil {
				t.Fatal(err)
			}
			logs := make(fix06LogSink, 4)
			handler, err := newAPIHandler(fix06Config(), db, slog.New(slog.NewJSONHandler(logs, nil)))
			if err != nil {
				t.Fatal(err)
			}
			handler.Use(func(next echo.HandlerFunc) echo.HandlerFunc {
				return func(c *echo.Context) error {
					ctx, cancel := context.WithTimeout(c.Request().Context(), 80*time.Millisecond)
					defer cancel()
					if canceled {
						cancel()
					}
					c.SetRequest(c.Request().WithContext(ctx))
					return next(c)
				}
			})
			server := httptest.NewServer(handler)
			defer server.Close()
			request, err := http.NewRequest(http.MethodGet, server.URL+"/api/auth/session", nil)
			if err != nil {
				t.Fatal(err)
			}
			request.AddCookie(&http.Cookie{Name: "finance_session", Value: "SESSION_SECRET"})
			response, err := server.Client().Do(request)
			if err != nil {
				t.Fatal(err)
			}
			defer response.Body.Close()
			var payload httpapi.ErrorResponse
			if err = json.NewDecoder(response.Body).Decode(&payload); err != nil {
				t.Fatal(err)
			}
			record := logs.next(t)
			diagnostic, ok := record["diagnostic"].(map[string]any)
			if response.StatusCode != 500 || payload.Code != "INTERNAL_ERROR" || payload.RequestID != response.Header.Get("X-Request-ID") || payload.RequestID != record["requestId"] || !ok || diagnostic["operation"] != "auth.current_session_query" || diagnostic["category"] != category {
				t.Fatal("HTTP DB context contract/classification changed")
			}
		})
	}
}

func TestFIX06HTTPDatabaseConnectionFailure(t *testing.T) {
	db, err := postgres.Open("postgres://user:PASSWORD_SECRET@127.0.0.1:1/finance?sslmode=disable&connect_timeout=1")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	logs := make(fix06LogSink, 4)
	handler, err := newAPIHandler(fix06Config(), db, slog.New(slog.NewJSONHandler(logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	for _, test := range []struct {
		path, operation, code string
		status                int
	}{
		{"/api/health/ready", "health.ping", "SERVICE_NOT_READY", 503},
		{"/api/auth/session", "auth.current_session_query", "INTERNAL_ERROR", 500},
	} {
		request, err := http.NewRequest(http.MethodGet, server.URL+test.path, nil)
		if err != nil {
			t.Fatal(err)
		}
		request.AddCookie(&http.Cookie{Name: "finance_session", Value: "SESSION_SECRET"})
		response, err := server.Client().Do(request)
		if err != nil {
			t.Fatal(err)
		}
		payload, err := io.ReadAll(response.Body)
		response.Body.Close()
		if err != nil {
			t.Fatal(err)
		}
		var envelope httpapi.ErrorResponse
		if err = json.Unmarshal(payload, &envelope); err != nil {
			t.Fatal(err)
		}
		record := logs.next(t)
		diagnostic, ok := record["diagnostic"].(map[string]any)
		if response.StatusCode != test.status || envelope.Code != test.code || envelope.RequestID != record["requestId"] || envelope.RequestID != response.Header.Get("X-Request-ID") || strings.Contains(string(payload), "SECRET") || !ok || diagnostic["operation"] != test.operation || diagnostic["category"] != "database_connection" {
			t.Fatal("real HTTP connection failure diagnostics changed")
		}
	}
}
