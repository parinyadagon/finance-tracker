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

type incomeHTTPSession struct{ owner, other string }

func (s incomeHTTPSession) Lookup(_ context.Context, token string) (authapplication.CurrentSession, error) {
	if token == "owner-session" {
		return authapplication.CurrentSession{UserID: s.owner}, nil
	}
	if token == "other-session" {
		return authapplication.CurrentSession{UserID: s.other}, nil
	}
	return authapplication.CurrentSession{}, authapplication.ErrUnauthenticated
}

func TestIncomeHTTPIntegrationReplayValidationOwnershipAndReadViews(t *testing.T) {
	f := newIncomeFixture(t)
	other := insertLedgerUser(t, f.migrator, "http_other")
	repo := ledgerpostgres.NewRepository(f.runtime)
	ledger := application.NewAccountService(repo, repo)
	ledgerOnboarding := application.NewOnboardingService(repo)
	if _, err := ledgerOnboarding.CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", TrackingStartDate: "2026-09-28"}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET opening_balance_minor=100000 WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewTextHandler(io.Discard, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := incomeHTTPSession{f.owner, other}
	ledgerhttp.RegisterOnboarding(server, ledgerOnboarding, sessions, cookies)
	ledgerhttp.RegisterAccounts(server, ledger, sessions, cookies)
	ledgerhttp.RegisterIncome(server, f.service, sessions, cookies)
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
	body := ledgerhttp.CreateIncomeRequest{DestinationAccountID: f.input.DestinationAccountID, CategoryID: f.input.CategoryID, AmountMinor: "50000", Note: " Cafe\u0301 ", OccurredAt: f.now.Format(time.RFC3339Nano)}
	first := request("POST", "/api/transactions/income", "owner-session", "http-intent-012345", body)
	replay := request("POST", "/api/transactions/income", "owner-session", "http-intent-012345", body)
	if first.Code != 201 || replay.Code != 201 || first.Body.String() != replay.Body.String() {
		t.Fatalf("first=%d %s replay=%d %s", first.Code, first.Body.String(), replay.Code, replay.Body.String())
	}
	for _, tc := range []struct {
		token, key, field string
		body              ledgerhttp.CreateIncomeRequest
		status            int
	}{
		{"owner-session", "http-intent-012345", "", func() ledgerhttp.CreateIncomeRequest { b := body; b.AmountMinor = "1"; return b }(), 409},
		{"other-session", "other-intent-012345", "destinationAccountId", body, 422},
		{"owner-session", "invalid-time-012345", "occurredAt", func() ledgerhttp.CreateIncomeRequest {
			b := body
			b.OccurredAt = f.now.Add(6 * time.Minute).Format(time.RFC3339)
			return b
		}(), 422},
		{"owner-session", "old-time-intent-0123", "occurredAt", func() ledgerhttp.CreateIncomeRequest { b := body; b.OccurredAt = "2026-09-27T16:59:59Z"; return b }(), 422},
		{"owner-session", "bad-category-012345", "categoryId", func() ledgerhttp.CreateIncomeRequest {
			b := body
			b.CategoryID = "00000000-0000-0000-0000-000000000000"
			return b
		}(), 422},
	} {
		response := request("POST", "/api/transactions/income", tc.token, tc.key, tc.body)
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
	if accountResponse.Code != 200 || len(accounts) != 1 || accounts[0].BalanceMinor != "150000" || !accounts[0].HasBeenUsed {
		t.Fatalf("accounts=%d %s", accountResponse.Code, accountResponse.Body.String())
	}
	edit := ledgerhttp.UpdateAccountRequest{Name: "Savings", Type: "bank", OpeningBalanceMinor: "100001", TrackingStartDate: "2026-09-28", Version: 1}
	guard := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	if guard.Code != 422 {
		t.Fatalf("guard=%d %s", guard.Code, guard.Body.String())
	}
	edit.OpeningBalanceMinor = "100000"
	updated := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	conflict := request("PATCH", "/api/accounts/"+accounts[0].ID, "owner-session", "", edit)
	var snapshot ledgerhttp.AccountConflictResponse
	if err := json.Unmarshal(conflict.Body.Bytes(), &snapshot); err != nil {
		t.Fatal(err)
	}
	if updated.Code != 200 || conflict.Code != 409 || snapshot.CurrentAccount.BalanceMinor != "150000" || !snapshot.CurrentAccount.HasBeenUsed {
		t.Fatalf("updated=%d %s conflict=%d %s", updated.Code, updated.Body.String(), conflict.Code, conflict.Body.String())
	}
	recent := request("GET", "/api/transactions/recent", "owner-session", "", nil)
	var transactions []ledgerhttp.TransactionSummaryResponse
	if err := json.Unmarshal(recent.Body.Bytes(), &transactions); err != nil {
		t.Fatal(err)
	}
	if recent.Code != 200 || len(transactions) != 1 || transactions[0].AmountMinor != "50000" || transactions[0].Note == nil || *transactions[0].Note != "Café" || *transactions[0].DestinationAccountName != "Savings" {
		t.Fatalf("recent=%d %s", recent.Code, recent.Body.String())
	}
	otherRecent := request("GET", "/api/transactions/recent", "other-session", "", nil)
	if otherRecent.Code != 200 || otherRecent.Body.String() != "[]\n" {
		t.Fatalf("other recent=%d %s", otherRecent.Code, otherRecent.Body.String())
	}
}
