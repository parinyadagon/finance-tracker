package postgres_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type expenseHTTPSession struct{ owner, other string }

func (s expenseHTTPSession) Lookup(_ context.Context, token string) (authapplication.CurrentSession, error) {
	if token == "owner-session" {
		return authapplication.CurrentSession{UserID: s.owner}, nil
	}
	if token == "other-session" {
		return authapplication.CurrentSession{UserID: s.other}, nil
	}
	return authapplication.CurrentSession{}, authapplication.ErrUnauthenticated
}

func TestExpenseHTTPIntegrationReplayValidationOwnershipAndReadViews(t *testing.T) {
	f := newExpenseFixture(t)
	other := insertLedgerUser(t, f.migrator, "http_other")
	repo := ledgerpostgres.NewRepository(f.runtime)
	ledger := application.NewAccountService(repo, repo)
	ledgerOnboarding := application.NewOnboardingService(repo)
	if _, err := ledgerOnboarding.CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"}); err != nil {
		t.Fatal(err)
	}
	untouched, err := ledger.CreateAccount(context.Background(), f.owner, application.CreateAccountInput{Name: "Wallet", AccountType: "cash", OpeningBalanceMinor: 77700, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=115075 WHERE id=$1`, f.input.SourceAccountID); err != nil {
		t.Fatal(err)
	}
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewTextHandler(io.Discard, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := expenseHTTPSession{f.owner, other}
	ledgerhttp.RegisterOnboarding(server, ledgerOnboarding, sessions, cookies)
	ledgerhttp.RegisterAccounts(server, ledger, sessions, cookies)
	ledgerhttp.RegisterExpense(server, f.service, sessions, cookies)
	ledgerhttp.RegisterReadViews(server, application.NewReadService(repo), sessions, cookies)
	request := func(method, path, token, key string, body any) *httptest.ResponseRecorder {
		t.Helper()
		payload, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, path, bytes.NewReader(payload))
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: token})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		r.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		server.ServeHTTP(response, r)
		return response
	}
	body := ledgerhttp.CreateExpenseRequest{SourceAccountID: f.input.SourceAccountID, CategoryID: f.input.CategoryID, AmountMinor: "25025", Note: " Cafe\u0301 ", OccurredAt: f.now.Format(time.RFC3339Nano)}
	first := request("POST", "/api/transactions/expense", "owner-session", "http-intent-012345", body)
	replay := request("POST", "/api/transactions/expense", "owner-session", "http-intent-012345", body)
	if first.Code != 201 || replay.Code != 201 || first.Body.String() != replay.Body.String() {
		t.Fatalf("first=%d %s replay=%d %s", first.Code, first.Body.String(), replay.Code, replay.Body.String())
	}
	for _, tc := range []struct {
		token, key, field string
		body              ledgerhttp.CreateExpenseRequest
		status            int
	}{
		{"owner-session", "http-intent-012345", "", func() ledgerhttp.CreateExpenseRequest { b := body; b.AmountMinor = "1"; return b }(), 409},
		{"other-session", "other-intent-012345", "sourceAccountId", body, 422},
		{"owner-session", "invalid-time-012345", "occurredAt", func() ledgerhttp.CreateExpenseRequest {
			b := body
			b.OccurredAt = f.now.Add(6 * time.Minute).Format(time.RFC3339)
			return b
		}(), 422},
		{"owner-session", "old-time-intent-0123", "occurredAt", func() ledgerhttp.CreateExpenseRequest { b := body; b.OccurredAt = "2026-09-27T16:59:59Z"; return b }(), 422},
		{"owner-session", "bad-category-012345", "categoryId", func() ledgerhttp.CreateExpenseRequest {
			b := body
			b.CategoryID = "00000000-0000-0000-0000-000000000000"
			return b
		}(), 422},
	} {
		response := request("POST", "/api/transactions/expense", tc.token, tc.key, tc.body)
		var errBody httpapi.ErrorResponse
		if err := json.Unmarshal(response.Body.Bytes(), &errBody); err != nil {
			t.Fatal(err)
		}
		if response.Code != tc.status || (tc.field != "" && len(errBody.FieldErrors[tc.field]) == 0) {
			t.Fatalf("response=%d %s", response.Code, response.Body.String())
		}
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 1)
	accountResponse := request("GET", "/api/accounts", "owner-session", "", nil)
	var accounts []ledgerhttp.AccountSummaryResponse
	if err := json.Unmarshal(accountResponse.Body.Bytes(), &accounts); err != nil {
		t.Fatal(err)
	}
	if accountResponse.Code != 200 || len(accounts) != 2 || accounts[0].BalanceMinor != "90050" || !accounts[0].HasBeenUsed {
		t.Fatalf("accounts=%d %s", accountResponse.Code, accountResponse.Body.String())
	}
	if accounts[1].ID != untouched.ID || accounts[1].BalanceMinor != "77700" || accounts[1].HasBeenUsed {
		t.Fatalf("other account changed: %#v", accounts[1])
	}
	categoriesResponse := request("GET", "/api/categories/expense", "owner-session", "", nil)
	var categories []ledgerhttp.ExpenseCategoryResponse
	if err := json.Unmarshal(categoriesResponse.Body.Bytes(), &categories); err != nil {
		t.Fatal(err)
	}
	if categoriesResponse.Code != 200 || len(categories) == 0 {
		t.Fatalf("categories=%d %s", categoriesResponse.Code, categoriesResponse.Body.String())
	}
	found := false
	for _, category := range categories {
		if category.ID == body.CategoryID {
			found = true
		}
	}
	if !found {
		t.Fatal("selected expense category missing from HTTP read view")
	}
	edit := ledgerhttp.UpdateAccountRequest{Name: "Savings", Type: "bank", OpeningBalanceMinor: "115076", TrackingStartDate: "2026-09-28", Version: 1}
	guard := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	if guard.Code != 422 {
		t.Fatalf("guard=%d %s", guard.Code, guard.Body.String())
	}
	edit.OpeningBalanceMinor = "115075"
	updated := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	conflict := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	var snapshot ledgerhttp.AccountConflictResponse
	if err := json.Unmarshal(conflict.Body.Bytes(), &snapshot); err != nil {
		t.Fatal(err)
	}
	if updated.Code != 200 || conflict.Code != 409 || snapshot.CurrentAccount.BalanceMinor != "90050" || !snapshot.CurrentAccount.HasBeenUsed {
		t.Fatalf("updated=%d %s conflict=%d %s", updated.Code, updated.Body.String(), conflict.Code, conflict.Body.String())
	}
	recent := request("GET", "/api/transactions/recent", "owner-session", "", nil)
	var transactions []ledgerhttp.TransactionSummaryResponse
	if err := json.Unmarshal(recent.Body.Bytes(), &transactions); err != nil {
		t.Fatal(err)
	}
	if recent.Code != 200 || len(transactions) != 1 || transactions[0].AmountMinor != "25025" || transactions[0].Type != "expense" || transactions[0].SourceAccountID == nil || *transactions[0].SourceAccountID != body.SourceAccountID || transactions[0].DestinationAccountID != nil || transactions[0].SourceAccountName == nil || transactions[0].Note == nil || *transactions[0].Note != "Café" || *transactions[0].SourceAccountName != "Savings" {
		t.Fatalf("recent=%d %s", recent.Code, recent.Body.String())
	}
	otherRecent := request("GET", "/api/transactions/recent", "other-session", "", nil)
	if otherRecent.Code != 200 || otherRecent.Body.String() != "[]\n" {
		t.Fatalf("other recent=%d %s", otherRecent.Code, otherRecent.Body.String())
	}
}
