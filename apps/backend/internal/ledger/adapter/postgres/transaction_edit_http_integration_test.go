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
	"strconv"
	"testing"
	"time"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

func TestTransactionEditHTTPIntegrationDetailConflictOwnershipAndViews(t *testing.T) {
	f := newEditFixture(t)
	other := insertLedgerUser(t, f.migrator, "http_edit_other")
	repo := ledgerpostgres.NewRepository(f.runtime)
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewTextHandler(io.Discard, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := incomeHTTPSession{f.owner, other}
	ledgerhttp.RegisterReadViews(server, application.NewReadService(repo), sessions, cookies)
	ledgerhttp.RegisterTransactionList(server, application.NewTransactionListService(repo), sessions, cookies)
	ledgerhttp.RegisterTransactionEdit(server, f.edits, sessions, cookies)
	request := func(method, path, token string, body any) *httptest.ResponseRecorder {
		t.Helper()
		var payload []byte
		if body != nil {
			var err error
			payload, err = json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
		}
		r := httptest.NewRequest(method, path, bytes.NewReader(payload))
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: token})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		response := httptest.NewRecorder()
		server.ServeHTTP(response, r)
		return response
	}
	path := "/api/transactions/" + f.id
	for _, method := range []string{http.MethodGet, http.MethodPatch} {
		var body any
		if method == http.MethodPatch {
			body = ledgerhttp.UpdateTransactionRequest{Type: f.input.Type, SourceAccountID: f.input.SourceAccountID, CategoryID: &f.input.CategoryID, AmountMinor: strconv.FormatInt(f.input.AmountMinor, 10), OccurredAt: f.now.Format(time.RFC3339), Version: 1}
		}
		if r := request(method, path, "other-session", body); r.Code != 404 {
			t.Fatalf("foreign=%d %s", r.Code, r.Body.String())
		}
		if r := request(method, path, "revoked-session", body); r.Code != 401 {
			t.Fatalf("revoked=%d %s", r.Code, r.Body.String())
		}
	}
	// Move month at a Bangkok boundary while preserving exact amount and labels.
	if _, err := f.migrator.Exec(`UPDATE accounts SET tracking_start_date='2026-08-01' WHERE user_id=$1`, f.owner); err != nil {
		t.Fatal(err)
	}
	body := ledgerhttp.UpdateTransactionRequest{Type: f.input.Type, SourceAccountID: f.input.SourceAccountID, CategoryID: &f.input.CategoryID, AmountMinor: "150", Note: " Cafe\u0301 ", OccurredAt: "2026-09-01T00:00:00+07:00", Version: 1}
	r := request(http.MethodPatch, path, "owner-session", body)
	if r.Code != 200 {
		t.Fatalf("edit=%d %s", r.Code, r.Body.String())
	}
	var updated ledgerhttp.TransactionDetailResponse
	if err := json.Unmarshal(r.Body.Bytes(), &updated); err != nil {
		t.Fatal(err)
	}
	if updated.ID != f.id || updated.Version != 2 || updated.OccurredAt != "2026-08-31T17:00:00Z" || updated.Note == nil || *updated.Note != "Café" || updated.CategoryName == nil || updated.SourceAccountName == nil {
		t.Fatalf("updated=%#v", updated)
	}
	r = request(http.MethodPatch, path, "owner-session", body)
	var conflict ledgerhttp.TransactionConflictResponse
	if err := json.Unmarshal(r.Body.Bytes(), &conflict); err != nil {
		t.Fatal(err)
	}
	if r.Code != 409 || conflict.Code != "RESOURCE_CONFLICT" || conflict.CurrentVersion != 2 || conflict.CurrentTransaction.ID != f.id || conflict.RequestID == "" {
		t.Fatalf("conflict=%d %#v", r.Code, conflict)
	}
	r = request(http.MethodGet, "/api/transactions?from=2026-09-01&to=2026-09-01&type=expense", "owner-session", nil)
	var page ledgerhttp.TransactionPageResponse
	if err := json.Unmarshal(r.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if r.Code != 200 || page.Total != "1" || len(page.Items) != 1 || page.Items[0].ID != f.id || page.Items[0].Version != 2 {
		t.Fatalf("page=%d %#v", r.Code, page)
	}
	r = request(http.MethodGet, "/api/transactions/recent", "owner-session", nil)
	var recent []ledgerhttp.TransactionSummaryResponse
	if err := json.Unmarshal(r.Body.Bytes(), &recent); err != nil {
		t.Fatal(err)
	}
	if r.Code != 200 || len(recent) != 1 || recent[0].Type != "expense" || recent[0].AmountMinor != "150" {
		t.Fatalf("recent=%d %#v", r.Code, recent)
	}
	// Expense -> Income is also supported and the old category may be selected again.
	_, err := f.edits.UpdateTransaction(context.Background(), f.owner, f.id, application.UpdateTransactionInput{Type: "income", DestinationAccountID: f.input.SourceAccountID, CategoryID: f.incomeFixture.input.CategoryID, AmountMinor: 250, OccurredAt: f.now, Version: 2})
	if err != nil {
		t.Fatal(err)
	}
	r = request(http.MethodGet, path, "owner-session", nil)
	if err := json.Unmarshal(r.Body.Bytes(), &updated); err != nil {
		t.Fatal(err)
	}
	if r.Code != 200 || updated.Version != 3 || updated.Type != "income" || updated.AmountMinor != "250" || updated.SourceAccountID != nil || updated.Note != nil {
		t.Fatalf("income=%d %#v", r.Code, updated)
	}
	accounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), f.owner)
	if err != nil {
		t.Fatal(err)
	}
	for _, a := range accounts {
		want := int64(-1000)
		if a.ID == f.input.SourceAccountID {
			want = 1250
		}
		if a.BalanceMinor != want {
			t.Fatalf("account=%#v", a)
		}
	}
}
