package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/config"
)

func TestExpenseCompositionUsesDatabaseSessionsAndRejectsRevokedReplay(t *testing.T) {
	migrator, runtime := isolatedOnboardingHTTPDatabase(t)
	owner := insertOnboardingHTTPUser(t, migrator, "expense_http_owner")
	insertOnboardingHTTPSession(t, migrator, owner, "expense-session")
	repo := ledgerpostgres.NewRepository(runtime)
	account, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 100000, TrackingStartDate: "2026-01-01"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, owner); err != nil {
		t.Fatal(err)
	}
	var secret [32]byte
	secret[0] = 1
	handler, err := newAPIHandler(config.Config{Environment: "development", TrustedOrigins: []string{"http://127.0.0.1:3000"}, AuthRateLimitHMACSecret: secret, SignUpRateLimitAttempts: 5, SignUpRateLimitWindow: time.Hour, LoginIPRateLimitAttempts: 20, LoginIPRateLimitWindow: 15 * time.Minute, LoginAccountRateLimitAttempts: 5, LoginAccountRateLimitWindow: 15 * time.Minute, LoginDelayBase: 250 * time.Millisecond, LoginDelayMax: 2 * time.Second, ReadinessTimeout: time.Second}, runtime, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	command, err := json.Marshal(ledgerhttp.CreateExpenseRequest{SourceAccountID: account.ID, CategoryID: category, AmountMinor: "50000", OccurredAt: time.Now().UTC().Add(-time.Second).Format(time.RFC3339Nano)})
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, bytes.NewReader(command))
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: "expense-session"})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		r.Header.Set("Idempotency-Key", "composition-012345")
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, r)
		return response
	}
	first := call("POST", "/api/transactions/expense")
	replay := call("POST", "/api/transactions/expense")
	if first.Code != 201 || replay.Code != 201 || first.Body.String() != replay.Body.String() {
		t.Fatalf("first=%d %s replay=%d %s", first.Code, first.Body.String(), replay.Code, replay.Body.String())
	}
	accounts := call("GET", "/api/accounts")
	if accounts.Code != 200 || !strings.Contains(accounts.Body.String(), `"balanceMinor":"50000"`) || !strings.Contains(accounts.Body.String(), `"hasBeenUsed":true`) {
		t.Fatalf("accounts=%d %s", accounts.Code, accounts.Body.String())
	}
	if _, err := migrator.Exec(`DELETE FROM sessions WHERE user_id=$1`, owner); err != nil {
		t.Fatal(err)
	}
	for _, route := range []struct{ method, path string }{{"POST", "/api/transactions/expense"}, {"GET", "/api/categories/expense"}, {"GET", "/api/transactions/recent"}} {
		response := call(route.method, route.path)
		if response.Code != 401 {
			t.Fatalf("revoked %s=%d %s", route.path, response.Code, response.Body.String())
		}
	}
	var count int
	if err := migrator.Get(&count, `SELECT count(*) FROM transactions WHERE user_id=$1`, owner); err != nil || count != 1 {
		t.Fatalf("count=%d err=%v", count, err)
	}
}
