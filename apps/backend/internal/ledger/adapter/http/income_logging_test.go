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

func TestIncomeRoutesLogMatchedTemplatesWithoutPrivateData(t *testing.T) {
	for _, tc := range []struct {
		method, path string
		status       int
		overflow     bool
	}{
		{method: http.MethodPost, path: "/api/transactions/income", status: 201},
		{method: http.MethodPost, path: "/api/transactions/income", status: 422, overflow: true},
		{method: http.MethodGet, path: "/api/categories/income", status: 200},
		{method: http.MethodGet, path: "/api/transactions/recent", status: 200},
		{method: http.MethodGet, path: "/api/unknown/SECRET_PATH", status: 404},
	} {
		t.Run(tc.path+http.StatusText(tc.status), func(t *testing.T) {
			var logs bytes.Buffer
			cookies := webcookie.NewPolicy(false)
			server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
			lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "SECRET_OWNER"}, nil
			})
			income := &incomeCreator{}
			if tc.overflow {
				income.err = &application.ValidationError{FieldErrors: map[string][]string{"amountMinor": {"invalid"}}}
			}
			ledgerhttp.RegisterIncome(server, income, lookup, cookies)
			ledgerhttp.RegisterReadViews(server, &readViewsStub{}, lookup, cookies)
			request := authorizedRequest(tc.method, tc.path+"?private=SECRET_QUERY", strings.Replace(validIncomeBody, "เงินเดือน", "SECRET_NOTE", 1))
			request.Header.Set("Idempotency-Key", "SECRET_KEY_0123456789")
			request.Header.Set("Authorization", "Bearer SECRET_AUTH")
			request.Header.Set("X-Request-ID", "SECRET_REQUEST_ID")
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)
			if response.Code != tc.status {
				t.Fatalf("response=%d %s", response.Code, response.Body.String())
			}
			var logged struct {
				Message   string `json:"msg"`
				Route     string `json:"route"`
				Status    int    `json:"status"`
				RequestID string `json:"requestId"`
			}
			if err := json.Unmarshal(logs.Bytes(), &logged); err != nil {
				t.Fatal(err)
			}
			wantRoute := tc.path
			if tc.status == 404 {
				wantRoute = "unmatched"
			}
			if logged.Message != "http_request" || logged.Route != wantRoute || logged.Status != tc.status || logged.RequestID == "" || logged.RequestID != response.Header().Get("X-Request-ID") {
				t.Fatalf("log=%#v want route=%s status=%d", logged, wantRoute, tc.status)
			}
			for _, secret := range []string{"SECRET_", "destinationAccountId", "amountMinor", "Cookie", "Authorization", request.Header.Get("X-CSRF-Token")} {
				if secret != "" && strings.Contains(logs.String(), secret) {
					t.Fatalf("private data %q leaked in log", secret)
				}
			}
		})
	}
}
