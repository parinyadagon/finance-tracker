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

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

func TestTransferHTTPIntegrationCreateConvertConflictOwnershipDeleteUndoAndPreferences(t *testing.T) {
	f := newTransferFixture(t)
	other := insertLedgerUser(t, f.migrator, "transfer_http_other")
	repo := ledgerpostgres.NewRepository(f.runtime)
	otherAccount, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), other, application.CreateFirstAccountInput{Name: "Other", AccountType: "cash", OpeningBalanceMinor: 500, TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	otherDestination, err := application.NewAccountService(repo, repo).CreateAccount(context.Background(), other, application.CreateAccountInput{Name: "Other Bank", AccountType: "bank", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewTextHandler(io.Discard, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := incomeHTTPSession{f.owner, other}
	key := "transfer-api-created-12345"
	ledgerhttp.RegisterTransfer(server, f.transfers, sessions, cookies)
	ledgerhttp.RegisterTransactionEdit(server, f.edits, sessions, cookies)
	ledgerhttp.RegisterFormPreferences(server, application.NewFormPreferencesService(repo), sessions, cookies)
	ledgerhttp.RegisterTransactionLifecycle(server, application.NewTransactionLifecycleService(repo, ledgertoken.UndoGenerator{}), sessions, cookies)
	request := func(method, path, session string, body any, status int) *httptest.ResponseRecorder {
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
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: session})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		r.Header.Set("Idempotency-Key", key)
		response := httptest.NewRecorder()
		server.ServeHTTP(response, r)
		if response.Code != status {
			t.Fatalf("%s %s status=%d want=%d body=%s", method, path, response.Code, status, response.Body.String())
		}
		return response
	}
	decode := func(r *httptest.ResponseRecorder, v any) {
		t.Helper()
		if err := json.Unmarshal(r.Body.Bytes(), v); err != nil {
			t.Fatal(err)
		}
	}
	body := ledgerhttp.CreateTransferRequest{SourceAccountID: f.input.SourceAccountID, DestinationAccountID: f.input.DestinationAccountID, AmountMinor: "10000", OccurredAt: f.now.Format(time.RFC3339Nano)}
	var created ledgerhttp.TransferResponse
	decode(request(http.MethodPost, "/api/transactions/transfer", "owner-session", body, 201), &created)
	assertTransferBalances(t, f, 90000, 210000)
	path := "/api/transactions/" + created.ID
	var preference ledgerhttp.TransactionFormPreferencesResponse
	decode(request(http.MethodGet, "/api/transactions/form-preferences?type=transfer", "owner-session", nil, 200), &preference)
	if preference.LastAccountID == nil || *preference.LastAccountID != f.input.SourceAccountID || preference.CategoryIDs == nil || len(preference.CategoryIDs) != 0 {
		t.Fatalf("preference=%#v", preference)
	}
	request(http.MethodGet, path, "other-session", nil, 404)
	request(http.MethodPatch, path, "other-session", ledgerhttp.UpdateTransactionRequest{Type: "transfer", SourceAccountID: otherAccount.ID, DestinationAccountID: otherDestination.ID, AmountMinor: "15000", OccurredAt: body.OccurredAt, Version: 1}, 404)
	request(http.MethodDelete, path, "other-session", ledgerhttp.DeleteTransactionRequest{Version: 1}, 404)
	request(http.MethodGet, path, "revoked-session", nil, 401)
	foreign := body
	foreign.DestinationAccountID = otherAccount.ID
	request(http.MethodPost, "/api/transactions/transfer", "owner-session", foreign, 409)
	key = "transfer-foreign-reference-123"
	request(http.MethodPost, "/api/transactions/transfer", "owner-session", foreign, 422)
	assertTransferBalances(t, f, 90000, 210000)
	otherAccounts, err := application.NewAccountService(repo, repo).ListActiveAccounts(context.Background(), other)
	if err != nil || len(otherAccounts) != 2 {
		t.Fatalf("other accounts=%#v err=%v", otherAccounts, err)
	}
	for _, a := range otherAccounts {
		want := int64(0)
		if a.ID == otherAccount.ID {
			want = 500
		}
		if a.BalanceMinor != want {
			t.Fatalf("foreign balance=%#v", a)
		}
	}
	var deleted ledgerhttp.DeleteTransactionResponse
	decode(request(http.MethodDelete, path, "owner-session", ledgerhttp.DeleteTransactionRequest{Version: 1}, 200), &deleted)
	assertTransferBalances(t, f, 100000, 200000)
	var restored ledgerhttp.TransactionDetailResponse
	decode(request(http.MethodPost, "/api/transactions/undo", "owner-session", ledgerhttp.UndoTransactionRequest{UndoToken: deleted.UndoToken}, 200), &restored)
	if restored.ID != created.ID || restored.Version != 3 || restored.CategoryID != nil || restored.SourceAccountID == nil || restored.DestinationAccountID == nil {
		t.Fatalf("restored=%#v", restored)
	}
	assertTransferBalances(t, f, 90000, 210000)
	update := ledgerhttp.UpdateTransactionRequest{Type: "transfer", SourceAccountID: body.DestinationAccountID, DestinationAccountID: body.SourceAccountID, AmountMinor: "15000", OccurredAt: body.OccurredAt, Version: 3}
	var updated ledgerhttp.TransactionDetailResponse
	decode(request(http.MethodPatch, path, "owner-session", update, 200), &updated)
	if updated.Version != 4 || updated.CategoryID != nil {
		t.Fatalf("updated=%#v", updated)
	}
	assertTransferBalances(t, f, 115000, 185000)
	var conflict ledgerhttp.TransactionConflictResponse
	decode(request(http.MethodPatch, path, "owner-session", update, 409), &conflict)
	if conflict.CurrentTransaction.Type != "transfer" || conflict.CurrentTransaction.CategoryID != nil || conflict.CurrentVersion != 4 {
		t.Fatalf("conflict=%#v", conflict)
	}
	version := int32(4)
	for _, step := range []struct {
		kind, category string
		a, b           int64
	}{
		{"income", f.incomeFixture.input.CategoryID, 100000, 215000},
		{"expense", f.expenseCategory, 85000, 200000},
		{"transfer", "", 85000, 215000},
		{"expense", f.expenseCategory, 85000, 200000},
		{"income", f.incomeFixture.input.CategoryID, 100000, 215000},
		{"transfer", "", 85000, 215000},
	} {
		command := ledgerhttp.UpdateTransactionRequest{Type: step.kind, AmountMinor: "15000", OccurredAt: body.OccurredAt, Version: version}
		if step.kind != "income" {
			command.SourceAccountID = f.input.SourceAccountID
		}
		if step.kind != "expense" {
			command.DestinationAccountID = f.input.DestinationAccountID
		}
		if step.category != "" {
			command.CategoryID = &step.category
		}
		decode(request(http.MethodPatch, path, "owner-session", command, 200), &updated)
		version++
		if updated.ID != created.ID || updated.Version != version || updated.Type != step.kind {
			t.Fatalf("HTTP conversion %s=%#v", step.kind, updated)
		}
		if step.kind == "transfer" && updated.CategoryID != nil || step.kind == "income" && updated.SourceAccountID != nil || step.kind == "expense" && updated.DestinationAccountID != nil {
			t.Fatalf("HTTP conversion shape=%#v", updated)
		}
		assertTransferBalances(t, f, step.a, step.b)
	}
	assertTableCount(t, f.migrator, "transactions", 1)
}
