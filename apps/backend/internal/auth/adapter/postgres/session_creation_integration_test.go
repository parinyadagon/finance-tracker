package postgres_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	authhttp "finance-tracker/apps/api/internal/auth/adapter/http"
	authpostgres "finance-tracker/apps/api/internal/auth/adapter/postgres"
	"finance-tracker/apps/api/internal/auth/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"

	"github.com/jmoiron/sqlx"
)

// Password cryptography has its own adapter tests. These doubles isolate the
// transaction and HTTP boundaries without weakening production hashing policy.
type sessionTestPasswords struct{}

func (sessionTestPasswords) Hash(context.Context, string) (string, error)         { return "stored-hash", nil }
func (sessionTestPasswords) Verify(context.Context, string, string) (bool, error) { return true, nil }

type sessionTestSchema struct{}

func (sessionTestSchema) CheckSchema(context.Context) error { return nil }

func sessionCreationServer(t *testing.T, runtime *sqlx.DB, logs *bytes.Buffer) http.Handler {
	t.Helper()
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(runtime, sessionTestSchema{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{
			Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"},
		})
	rateLimits := application.NewRateLimitGuard(authpostgres.NewRateLimitRepository(runtime), application.RateLimitHMACSecret{1})
	signupPolicy, err := application.NewRateLimitPolicy(20, time.Hour)
	if err != nil {
		t.Fatal(err)
	}
	loginPolicy, err := application.NewRateLimitPolicy(20, 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	delay, err := application.NewProgressiveDelayPolicy(time.Millisecond, time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	authhttp.RegisterSignUp(server, application.NewSignUpService(true, rateLimits,
		authpostgres.NewRegistrationRepository(runtime), sessionTestPasswords{}, signupPolicy),
		application.NewCurrentSessionService(authpostgres.NewSessionRepository(runtime)), cookies, false)
	authhttp.RegisterLogin(server, application.NewLoginService(rateLimits,
		authpostgres.NewLoginRepository(runtime), sessionTestPasswords{}, "dummy-hash",
		loginPolicy, loginPolicy, delay), cookies, false)
	return server
}

func createSessionHTTP(t *testing.T, server http.Handler, operation string, previous *http.Cookie) *httptest.ResponseRecorder {
	t.Helper()
	bootstrap := httptest.NewRecorder()
	server.ServeHTTP(bootstrap, httptest.NewRequest(http.MethodGet, "/api/auth/csrf", nil))
	var csrf httpapi.CSRFResponse
	if err := json.Unmarshal(bootstrap.Body.Bytes(), &csrf); err != nil {
		t.Fatal(err)
	}
	body := `{"username":"alice","email":"Alice@example.com","password":"VERY_SECRET_PASSWORD"}`
	if operation == "login" {
		body = `{"identifier":"alice","password":"VERY_SECRET_PASSWORD"}`
	}
	request := httptest.NewRequest(http.MethodPost, "/api/auth/"+operation, strings.NewReader(body))
	request.RemoteAddr = "203.0.113.10:12345"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("Sec-Fetch-Site", "same-origin")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.AddCookie(bootstrap.Result().Cookies()[0])
	if previous != nil {
		request.AddCookie(previous)
	}
	response := httptest.NewRecorder()
	server.ServeHTTP(response, request)
	return response
}

func assertPersistedSessionCookie(t *testing.T, db *sqlx.DB, response *httptest.ResponseRecorder) time.Time {
	t.Helper()
	cookies := response.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("session cookies = %d; want 1", len(cookies))
	}
	cookie := cookies[0]
	hash := application.HashSessionToken(cookie.Value)
	var expiry time.Time
	if err := db.Get(&expiry, `SELECT expires_at FROM sessions WHERE token_hash = $1`, hash[:]); err != nil {
		t.Fatal(err)
	}
	if !cookie.Expires.Equal(expiry.UTC().Truncate(time.Second)) || !cookie.HttpOnly || cookie.Secure ||
		cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/" || cookie.Domain != "" {
		t.Fatalf("cookie expiry/attributes differ from persisted session: %#v / %s", cookie, expiry)
	}
	var payload map[string]json.RawMessage
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if len(payload) != 2 || payload["username"] == nil || payload["email"] == nil {
		t.Fatalf("Auth response contract changed: %s", response.Body.String())
	}
	return expiry
}

func TestSessionCreationCookieUsesPersistedExpiryAcrossDatabaseClockDifference(t *testing.T) {
	for _, operation := range []string{"sign-up", "login"} {
		t.Run(operation, func(t *testing.T) {
			migrator, runtime := isolatedAuthDatabase(t)
			if operation == "login" {
				insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
			}
			// Simulate a different database clock without changing the host clock:
			// shift all persisted timestamps together, preserving their invariants.
			if _, err := migrator.Exec(`CREATE FUNCTION shift_session_clock() RETURNS trigger LANGUAGE plpgsql AS $$
			BEGIN
				NEW.created_at := NEW.created_at - interval '2 hours';
				NEW.last_seen_at := NEW.last_seen_at - interval '2 hours';
				NEW.expires_at := NEW.expires_at - interval '2 hours';
				RETURN NEW;
			END $$;
			CREATE TRIGGER shift_session_clock BEFORE INSERT ON sessions
			FOR EACH ROW EXECUTE FUNCTION shift_session_clock()`); err != nil {
				t.Fatal(err)
			}
			response := createSessionHTTP(t, sessionCreationServer(t, runtime, &bytes.Buffer{}), operation, nil)
			if response.Code != http.StatusOK && response.Code != http.StatusCreated {
				t.Fatalf("session creation failed: %d %s", response.Code, response.Body.String())
			}
			expiry := assertPersistedSessionCookie(t, migrator, response)
			if remaining := time.Until(expiry); remaining > application.SessionAbsoluteLifetime-time.Hour ||
				remaining < application.SessionAbsoluteLifetime-3*time.Hour {
				t.Fatalf("fixture did not shift persisted expiry: remaining=%s", remaining)
			}
		})
	}
}

func TestSessionCreationFailuresRollbackWithoutSuccessCookieAndAllowRetry(t *testing.T) {
	faults := []struct{ name, table, event, condition, deferred string }{
		{name: "session", table: "sessions", event: "BEFORE INSERT"},
		{name: "event", table: "security_events", event: "BEFORE INSERT", condition: "WHEN (NEW.outcome = 'success')"},
		{name: "finalization", table: "auth_rate_limit_attempts", event: "BEFORE UPDATE", condition: "WHEN (NEW.outcome = 'success')"},
		{name: "commit", table: "security_events", event: "AFTER INSERT", condition: "WHEN (NEW.outcome = 'success')", deferred: "DEFERRABLE INITIALLY DEFERRED"},
	}
	for _, operation := range []string{"sign-up", "login"} {
		for _, fault := range faults {
			t.Run(operation+"/"+fault.name, func(t *testing.T) {
				migrator, runtime := isolatedAuthDatabase(t)
				var previous *http.Cookie
				var userID string
				oldHash := application.HashSessionToken("OLD_SECRET_SESSION")
				wantUsers, wantSessions, wantAttempts := 0, 0, 1
				if operation == "login" {
					userID = insertLoginUser(t, migrator, "alice", "Alice@example.com", "stored-hash")
					insertLoginSession(t, migrator, userID, oldHash)
					previous = &http.Cookie{Name: "finance_session", Value: "OLD_SECRET_SESSION"}
					wantUsers, wantSessions, wantAttempts = 1, 1, 2
				}
				trigger := "CREATE TRIGGER"
				if fault.deferred != "" {
					trigger = "CREATE CONSTRAINT TRIGGER"
				}
				if _, err := migrator.Exec(`CREATE FUNCTION fail_session_creation() RETURNS trigger LANGUAGE plpgsql AS $$
				BEGIN RAISE EXCEPTION 'FAULT_SECRET_DETAIL'; END $$;` + fmt.Sprintf(
					`%s fail_session_creation %s ON %s %s FOR EACH ROW %s EXECUTE FUNCTION fail_session_creation()`,
					trigger, fault.event, fault.table, fault.deferred, fault.condition)); err != nil {
					t.Fatal(err)
				}
				var logs bytes.Buffer
				server := sessionCreationServer(t, runtime, &logs)
				response := createSessionHTTP(t, server, operation, previous)
				if response.Code != http.StatusInternalServerError || len(response.Header().Values("Set-Cookie")) != 0 {
					t.Fatalf("failed transaction emitted success/cookie: %d %#v", response.Code, response.Header())
				}
				for _, secret := range []string{"FAULT_SECRET_DETAIL", "VERY_SECRET_PASSWORD", "OLD_SECRET_SESSION", "stored-hash"} {
					if strings.Contains(response.Body.String(), secret) || strings.Contains(logs.String(), secret) {
						t.Fatalf("failure exposed sensitive data: %s", secret)
					}
				}
				for table, want := range map[string]int{"users": wantUsers, "sessions": wantSessions, "security_events": 1, "auth_rate_limit_attempts": wantAttempts} {
					var count int
					if err := migrator.Get(&count, `SELECT count(*) FROM `+table); err != nil {
						t.Fatal(err)
					}
					if count != want {
						t.Fatalf("%s count=%d; want %d after rollback", table, count, want)
					}
				}
				var failures int
				if err := migrator.Get(&failures, `SELECT count(*) FROM auth_rate_limit_attempts WHERE outcome = 'failure'`); err != nil {
					t.Fatal(err)
				}
				if failures != wantAttempts {
					t.Fatalf("failed reservations=%d; want %d", failures, wantAttempts)
				}
				var failedEvents int
				if err := migrator.Get(&failedEvents, `SELECT count(*) FROM security_events WHERE outcome = 'failure' AND metadata = '{}'::jsonb`); err != nil {
					t.Fatal(err)
				}
				if failedEvents != 1 {
					t.Fatalf("safe failure events=%d; want 1", failedEvents)
				}
				if operation == "login" {
					var oldCount int
					if err := migrator.Get(&oldCount, `SELECT count(*) FROM sessions WHERE token_hash = $1 AND user_id = $2`, oldHash[:], userID); err != nil {
						t.Fatal(err)
					}
					if oldCount != 1 {
						t.Fatal("failed login revoked the presented session")
					}
				}
				if _, err := migrator.Exec(`DROP TRIGGER fail_session_creation ON ` + fault.table); err != nil {
					t.Fatal(err)
				}
				retried := createSessionHTTP(t, server, operation, previous)
				wantStatus := http.StatusCreated
				if operation == "login" {
					wantStatus = http.StatusOK
				}
				if retried.Code != wantStatus {
					t.Fatalf("retry failed: %d %s", retried.Code, retried.Body.String())
				}
				assertPersistedSessionCookie(t, migrator, retried)
				if operation == "login" {
					var oldCount int
					if err := migrator.Get(&oldCount, `SELECT count(*) FROM sessions WHERE token_hash = $1`, oldHash[:]); err != nil {
						t.Fatal(err)
					}
					if oldCount != 0 {
						t.Fatal("successful retry did not rotate the presented session")
					}
				}
			})
		}
	}
}
