package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type formPreferenceUseCase struct {
	owner, kind string
	err         error
}

func TestFormPreferencesHTTPLogsOnlyTheMatchedRoute(t *testing.T) {
	u := &formPreferenceUseCase{}
	var logs bytes.Buffer
	response := httptest.NewRecorder()
	formPreferencesServer(u, &logs).ServeHTTP(response, authorizedRequest(http.MethodGet, "/api/transactions/form-preferences?type=expense&userId=SECRET_OWNER", ""))
	if !strings.Contains(logs.String(), `"route":"/api/transactions/form-preferences"`) || strings.Contains(logs.String(), "SECRET_OWNER") || u.owner != "owner-from-session" {
		t.Fatalf("logs=%s owner=%s", logs.String(), u.owner)
	}
}

func TestFormPreferencesHTTPRejectsUnsupportedOrRepeatedTypeWithoutReading(t *testing.T) {
	for _, query := range []string{"", "?type=adjustment", "?type=expense&type=income"} {
		u := &formPreferenceUseCase{}
		var logs bytes.Buffer
		response := httptest.NewRecorder()
		formPreferencesServer(u, &logs).ServeHTTP(response, authorizedRequest(http.MethodGet, "/api/transactions/form-preferences"+query, ""))
		if response.Code != 422 || u.owner != "" || !strings.Contains(response.Body.String(), `"type":["invalid"]`) {
			t.Fatalf("response=%d %s owner=%s", response.Code, response.Body.String(), u.owner)
		}
	}
}

func (u *formPreferenceUseCase) ReadFormPreferences(_ context.Context, owner, kind string) (application.FormPreferencesResult, error) {
	u.owner, u.kind = owner, kind
	return application.FormPreferencesResult{CategoryIDs: []string{}}, u.err
}
func formPreferencesServer(u *formPreferenceUseCase, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterFormPreferences(server, u, lookup, cookies)
	return server
}
func TestFormPreferencesHTTPUsesSessionOwnerAndNullableGeneratedContract(t *testing.T) {
	u := &formPreferenceUseCase{}
	var logs bytes.Buffer
	response := httptest.NewRecorder()
	formPreferencesServer(u, &logs).ServeHTTP(response, authorizedRequest(http.MethodGet, "/api/transactions/form-preferences?type=expense", ""))
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if response.Code != 200 || u.owner != "owner-from-session" || u.kind != "expense" || len(body) != 2 || body["lastAccountId"] != nil {
		t.Fatalf("response=%d %s owner=%s type=%s", response.Code, response.Body.String(), u.owner, u.kind)
	}
	if ids, ok := body["categoryIds"].([]any); !ok || len(ids) != 0 {
		t.Fatalf("ids=%v", body["categoryIds"])
	}
}
