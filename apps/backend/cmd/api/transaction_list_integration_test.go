package main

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

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/config"
	"finance-tracker/apps/api/internal/platform/httpapi"
)

func TestTransactionListCompositionUsesRealSessionsAndReadOnlyPersistence(t *testing.T) {
	migrator, runtime := isolatedOnboardingHTTPDatabase(t)
	owner := insertOnboardingHTTPUser(t, migrator, "list_owner")
	other := insertOnboardingHTTPUser(t, migrator, "list_other")
	insertOnboardingHTTPSession(t, migrator, owner, "list-session-a")
	insertOnboardingHTTPSession(t, migrator, other, "list-session-b")
	repo := ledgerpostgres.NewRepository(runtime)
	ledger := application.NewOnboardingService(repo)
	ctx := context.Background()
	account, err := ledger.CreateFirstAccount(ctx, owner, application.CreateFirstAccountInput{Name: "Cash", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := migrator.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' LIMIT 1`, owner); err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	created, err := application.NewIncomeService(repo, func() time.Time { return now }).CreateIncome(ctx, owner, "composition-list-0123456789", application.CreateIncomeInput{DestinationAccountID: account.ID, CategoryID: category, AmountMinor: 99999999999999, OccurredAt: now, Note: "private note"})
	if err != nil {
		t.Fatal(err)
	}
	var secret [32]byte
	secret[0] = 1
	var logs bytes.Buffer
	handler, err := newAPIHandler(config.Config{Environment: "development", TrustedOrigins: []string{"http://127.0.0.1:3000"}, AuthRateLimitHMACSecret: secret,
		SignUpRateLimitAttempts: 5, SignUpRateLimitWindow: time.Hour, LoginIPRateLimitAttempts: 20, LoginIPRateLimitWindow: 15 * time.Minute,
		LoginAccountRateLimitAttempts: 5, LoginAccountRateLimitWindow: 15 * time.Minute, LoginDelayBase: 250 * time.Millisecond, LoginDelayMax: 2 * time.Second, ReadinessTimeout: time.Second}, runtime, slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	call := func(path, token string, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: token})
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, r)
		if response.Code != status {
			t.Fatalf("%s response=%d %s; want=%d", path, response.Code, response.Body.String(), status)
		}
		return response
	}
	first := call("/api/transactions?search=PRIVATE&from=2026-09-28&to=2026-09-28&pageSize=1", "list-session-a", 200)
	var page ledgerhttp.TransactionPageResponse
	if err := json.Unmarshal(first.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if page.Total != "1" || page.Page != 1 || page.PageSize != 1 || page.HasNextPage || len(page.Items) != 1 || page.Items[0].ID != created.ID || page.Items[0].AmountMinor != "99999999999999" {
		t.Fatalf("page=%#v", page)
	}
	second := call("/api/transactions", "list-session-b", 200)
	if err := json.Unmarshal(second.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if page.Total != "0" || page.Items == nil || len(page.Items) != 0 {
		t.Fatalf("foreign=%#v", page)
	}
	call("/api/transactions?accountId="+account.ID, "list-session-b", 200)
	var options ledgerhttp.TransactionFilterOptionsResponse
	if err := json.Unmarshal(call("/api/transactions/filter-options", "list-session-b", 200).Body.Bytes(), &options); err != nil {
		t.Fatal(err)
	}
	if len(options.Accounts) != 0 || len(options.Categories) != 0 {
		t.Fatalf("foreign options=%#v", options)
	}
	for _, query := range []string{"from=2026-02-30", "to=0000-01-01", "from=2026-09-29&to=2026-09-28", "type=unknown", "pageSize=101", "categoryId=bad", "search=%00"} {
		r := call("/api/transactions?"+query, "list-session-a", 422)
		var body httpapi.ErrorResponse
		if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil || body.Code != "VALIDATION_ERROR" || len(body.FieldErrors) == 0 {
			t.Fatalf("body=%s err=%v", r.Body.String(), err)
		}
	}
	var intact bool
	if err := migrator.Get(&intact, `SELECT count(*)=1 AND bool_and(version=1 AND amount_minor=99999999999999 AND note='private note') FROM transactions`); err != nil || !intact {
		t.Fatalf("read mutated ledger=%v err=%v", intact, err)
	}
	if _, err := migrator.Exec(`DELETE FROM sessions WHERE user_id=$1`, owner); err != nil {
		t.Fatal(err)
	}
	call("/api/transactions", "list-session-a", 401)
	call("/api/transactions/filter-options", "list-session-a", 401)
	for _, private := range []string{"private note", "PRIVATE", "list-session-a", "list-session-b", owner, account.ID} {
		if strings.Contains(logs.String(), private) {
			t.Fatalf("private value logged: %s", private)
		}
	}
}
