package postgres_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

func TestTransactionLifecycleHTTPIntegrationConflictUndoOwnershipAndCleanup(t *testing.T) {
	f := newEditFixture(t)
	ctx := incomeContext(t)
	other := insertLedgerUser(t, f.migrator, "http_lifecycle_other")
	repo := ledgerpostgres.NewRepository(f.runtime)
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewTextHandler(io.Discard, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := incomeHTTPSession{f.owner, other}
	ledgerhttp.RegisterTransactionEdit(server, f.edits, sessions, cookies)
	ledgerhttp.RegisterTransactionLifecycle(server, lifecycleService(f), sessions, cookies)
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
		r := httptest.NewRequest(method, path, bytes.NewReader(payload)).WithContext(ctx)
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: session})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		response := httptest.NewRecorder()
		server.ServeHTTP(response, r)
		if response.Code != status {
			t.Fatalf("%s returned status %d want %d", method, response.Code, status)
		}
		return response
	}
	decode := func(response *httptest.ResponseRecorder, target any) {
		t.Helper()
		if err := json.Unmarshal(response.Body.Bytes(), target); err != nil {
			t.Fatal(err)
		}
	}
	assertBalance := func(wantCash int64) {
		t.Helper()
		accounts, err := repo.ListActiveAccounts(ctx, domain.UserID(f.owner))
		if err != nil {
			t.Fatal(err)
		}
		if len(accounts) != 2 {
			t.Fatalf("accounts=%d want 2", len(accounts))
		}
		for _, account := range accounts {
			want := int64(1000)
			if account.ID == f.incomeFixture.input.DestinationAccountID {
				want = wantCash
			}
			if account.BalanceMinor != want {
				t.Fatalf("balance=%d want %d", account.BalanceMinor, want)
			}
		}
	}
	path := "/api/transactions/" + f.id
	var before ledgerhttp.TransactionDetailResponse
	decode(request(http.MethodGet, path, "owner-session", nil, 200), &before)
	assertBalance(-900)
	request(http.MethodDelete, path, "other-session", ledgerhttp.DeleteTransactionRequest{Version: 1}, 404)
	var conflict ledgerhttp.TransactionConflictResponse
	decode(request(http.MethodDelete, path, "owner-session", ledgerhttp.DeleteTransactionRequest{Version: 2}, 409), &conflict)
	if conflict.Code != "RESOURCE_CONFLICT" || conflict.CurrentVersion != 1 || conflict.RequestID == "" || !reflect.DeepEqual(conflict.CurrentTransaction, before) {
		t.Fatal("stale Delete did not return the complete current transaction")
	}
	assertBalance(-900)
	var deleted ledgerhttp.DeleteTransactionResponse
	decode(request(http.MethodDelete, path, "owner-session", ledgerhttp.DeleteTransactionRequest{Version: 1}, 200), &deleted)
	if _, err := application.UndoTokenHash(deleted.UndoToken); err != nil {
		t.Fatal("Delete returned an invalid Undo capability")
	}
	expires, err := time.Parse(time.RFC3339Nano, deleted.UndoExpiresAt)
	if err != nil {
		t.Fatal(err)
	}
	serverTime, err := time.Parse(time.RFC3339Nano, deleted.ServerTime)
	if err != nil || !expires.After(serverTime) || expires.Sub(serverTime) > domain.UndoWindow {
		t.Fatal("Delete returned an invalid Undo expiry or server time")
	}
	request(http.MethodGet, path, "owner-session", nil, 404)
	assertBalance(-1000)
	assertExpired := func(session, token string) {
		t.Helper()
		response := request(http.MethodPost, "/api/transactions/undo", session, ledgerhttp.UndoTransactionRequest{UndoToken: token}, 410)
		var envelope httpapi.ErrorResponse
		decode(response, &envelope)
		if envelope.Code != "UNDO_EXPIRED" || envelope.Message != http.StatusText(410) || envelope.RequestID == "" || envelope.RequestID != response.Header().Get("X-Request-ID") || envelope.FieldErrors == nil || len(envelope.FieldErrors) != 0 {
			t.Fatal("Undo failure did not return the safe public error envelope")
		}
		var fields map[string]json.RawMessage
		decode(response, &fields)
		if len(fields) != 4 {
			t.Fatal("Undo failure included unexpected public error fields")
		}
		for _, key := range []string{"code", "message", "fieldErrors", "requestId"} {
			if _, ok := fields[key]; !ok {
				t.Fatal("Undo failure omitted a public error field")
			}
		}
		if strings.Contains(response.Body.String(), token) || strings.Contains(response.Body.String(), f.id) {
			t.Fatal("Undo failure disclosed an Undo capability or transaction ID")
		}
	}
	assertExpired("other-session", deleted.UndoToken)
	assertExpired("owner-session", base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'z'}, 32)))
	assertBalance(-1000)
	var restored ledgerhttp.TransactionDetailResponse
	decode(request(http.MethodPost, "/api/transactions/undo", "owner-session", ledgerhttp.UndoTransactionRequest{UndoToken: deleted.UndoToken}, 200), &restored)
	before.Version = 3
	if !reflect.DeepEqual(restored, before) {
		t.Fatal("Undo did not return the original complete detail at the incremented version")
	}
	var visible ledgerhttp.TransactionDetailResponse
	decode(request(http.MethodGet, path, "owner-session", nil, 200), &visible)
	if !reflect.DeepEqual(visible, restored) {
		t.Fatal("restored detail is not visible through the detail endpoint")
	}
	assertBalance(-900)
	assertExpired("owner-session", deleted.UndoToken)
	assertBalance(-900)
	decode(request(http.MethodDelete, path, "owner-session", ledgerhttp.DeleteTransactionRequest{Version: 3}, 200), &deleted)
	if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=clock_timestamp()-interval '11 seconds',undo_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`, f.id); err != nil {
		t.Fatal(err)
	}
	assertExpired("owner-session", deleted.UndoToken)
	assertTableCount(t, f.migrator, "transactions", 1)
	if count, err := repo.CleanupExpiredTransactions(ctx, 500); err != nil || count != 1 {
		t.Fatalf("expired cleanup count=%d err=%v", count, err)
	}
	assertTableCount(t, f.migrator, "transactions", 0)
	assertExpired("owner-session", deleted.UndoToken)
	request(http.MethodGet, path, "owner-session", nil, 404)
	assertBalance(-1000)
}
