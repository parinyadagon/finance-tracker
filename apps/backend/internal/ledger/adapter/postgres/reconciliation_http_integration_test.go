package postgres_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
	"github.com/labstack/echo/v5"
)

type reconciliationHTTPFixture struct {
	reconciliationFixture
	server *echo.Echo
	logs   *bytes.Buffer
	other  string
}

func newReconciliationHTTPFixture(t *testing.T) reconciliationHTTPFixture {
	f := newReconciliationFixture(t)
	other := insertLedgerUser(t, f.migrator, "reconcile_other")
	cookies := webcookie.NewPolicy(false)
	logs := new(bytes.Buffer)
	server := httpapi.New(health.New(f.runtime, nil, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	sessions := incomeHTTPSession{f.owner, other}
	edits := application.NewTransactionEditService(f.repo, f.repo, time.Now)
	ledgerhttp.RegisterReconciliation(server, f.service, sessions, cookies)
	ledgerhttp.RegisterAdjustmentReason(server, edits, sessions, cookies)
	ledgerhttp.RegisterTransactionEdit(server, edits, sessions, cookies)
	ledgerhttp.RegisterTransactionLifecycle(server, application.NewTransactionLifecycleService(f.repo, ledgertoken.UndoGenerator{}), sessions, cookies)
	ledgerhttp.RegisterTransactionList(server, application.NewTransactionListService(f.repo), sessions, cookies)
	ledgerhttp.RegisterFormPreferences(server, application.NewFormPreferencesService(f.repo), sessions, cookies)
	ledgerhttp.RegisterReadViews(server, application.NewReadService(f.repo), sessions, cookies)
	return reconciliationHTTPFixture{reconciliationFixture: f, server: server, logs: logs, other: other}
}
func (f reconciliationHTTPFixture) request(t *testing.T, method, path, session, key string, body any, status int) *httptest.ResponseRecorder {
	t.Helper()
	var payload string
	if raw, ok := body.(string); ok {
		payload = raw
	} else if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		payload = string(data)
	}
	r := httptest.NewRequest(method, path, strings.NewReader(payload)).WithContext(incomeContext(t))
	if session != "" {
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: session})
	}
	csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
	r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
	r.Header.Set("X-CSRF-Token", csrf)
	r.Header.Set("Origin", "http://127.0.0.1:3000")
	if key != "" {
		r.Header.Set("Idempotency-Key", key)
	}
	response := httptest.NewRecorder()
	f.server.ServeHTTP(response, r)
	if response.Code != status {
		t.Fatalf("%s %s status=%d want=%d body=%s", method, path, response.Code, status, response.Body.String())
	}
	if response.Header().Get("X-Request-ID") == "" || response.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("missing response protection")
	}
	return response
}
func decodeReconciliationHTTP[T any](t *testing.T, response *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(response.Body.Bytes(), &value); err != nil {
		t.Fatal(err)
	}
	return value
}
func (f reconciliationHTTPFixture) body(actual string) ledgerhttp.ReconcileAccountRequest {
	return ledgerhttp.ReconcileAccountRequest{ActualBalanceMinor: actual, OccurredAt: f.now.Format(time.RFC3339Nano), Reason: "RECONCILIATION_PRIVATE_REASON"}
}

func TestReconciliationHTTPCreatedRowsReasonConflictReadDeleteUndoPurgeReplay(t *testing.T) {
	for _, actual := range []string{"-1200", "-800"} {
		t.Run(actual, func(t *testing.T) {
			f := newReconciliationHTTPFixture(t)
			path := "/api/accounts/" + f.input.AccountID + "/reconciliations"
			body := f.body(actual)
			key := "reconcile-http-0123456789"
			created := decodeReconciliationHTTP[ledgerhttp.ReconciliationCreatedResponse](t, f.request(t, "POST", path, "owner-session", key, body, 201))
			id := created.Adjustment.ID
			detailPath := "/api/transactions/" + id
			reasonPath := detailPath + "/adjustment-reason"
			before := decodeReconciliationHTTP[ledgerhttp.TransactionDetailResponse](t, f.request(t, "GET", detailPath, "owner-session", "", nil, 200))
			if before.Type != "adjustment" || before.CategoryID != nil || before.Note == nil || *before.Note != body.Reason {
				t.Fatal("read recategorized adjustment")
			}
			updated := decodeReconciliationHTTP[ledgerhttp.TransactionDetailResponse](t, f.request(t, "PATCH", reasonPath, "owner-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: " new reason ", Version: 1}, 200))
			if updated.Version != 2 || updated.Note == nil || *updated.Note != "new reason" {
				t.Fatal("reason edit did not increment")
			}
			financial := updated
			financial.Version, financial.Note = before.Version, before.Note
			if !reflect.DeepEqual(financial, before) {
				t.Fatal("reason edit changed immutable fields")
			}
			conflict := decodeReconciliationHTTP[ledgerhttp.TransactionConflictResponse](t, f.request(t, "PATCH", reasonPath, "owner-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: "stale", Version: 1}, 409))
			if conflict.Code != "RESOURCE_CONFLICT" || conflict.CurrentVersion != 2 || !reflect.DeepEqual(conflict.CurrentTransaction, updated) {
				t.Fatal("wrong conflict snapshot")
			}
			f.request(t, "PATCH", reasonPath, "other-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: "foreign", Version: 2}, 404)
			f.request(t, "PATCH", detailPath, "owner-session", "", ledgerhttp.UpdateTransactionRequest{Type: "income", AmountMinor: "200", DestinationAccountID: f.input.AccountID, CategoryID: &f.incomeFixture.input.CategoryID, OccurredAt: f.now.Format(time.RFC3339Nano), Version: 2}, 422)
			for _, field := range []string{`"amountMinor":"1"`, `"accountId":"x"`, `"type":"income"`, `"occurredAt":"2026-09-28T00:00:00Z"`} {
				f.request(t, "PATCH", reasonPath, "owner-session", "", `{"reason":"new","version":2,`+field+`}`, 400)
			}
			page := decodeReconciliationHTTP[ledgerhttp.TransactionPageResponse](t, f.request(t, "GET", "/api/transactions?type=adjustment", "owner-session", "", nil, 200))
			if len(page.Items) != 1 || page.Items[0].ID != id || page.Items[0].Type != "adjustment" {
				t.Fatal("list lost adjustment")
			}
			recent := decodeReconciliationHTTP[[]ledgerhttp.TransactionSummaryResponse](t, f.request(t, "GET", "/api/transactions/recent", "owner-session", "", nil, 200))
			if len(recent) != 1 || recent[0].ID != id || recent[0].Type != "adjustment" || !reflect.DeepEqual(recent[0].SourceAccountID, before.SourceAccountID) || !reflect.DeepEqual(recent[0].DestinationAccountID, before.DestinationAccountID) {
				t.Fatal("recent lost adjustment direction")
			}
			income := decodeReconciliationHTTP[ledgerhttp.TransactionPageResponse](t, f.request(t, "GET", "/api/transactions?type=income", "owner-session", "", nil, 200))
			if len(income.Items) != 0 {
				t.Fatal("adjustment counted as income")
			}
			for _, kind := range []string{"income", "expense", "transfer"} {
				preferences := decodeReconciliationHTTP[ledgerhttp.TransactionFormPreferencesResponse](t, f.request(t, "GET", "/api/transactions/form-preferences?type="+kind, "owner-session", "", nil, 200))
				if preferences.LastAccountID != nil {
					t.Fatal("adjustment changed preferences")
				}
			}
			assertReplay := func() {
				t.Helper()
				replay := decodeReconciliationHTTP[ledgerhttp.ReconciliationCreatedResponse](t, f.request(t, "POST", path, "owner-session", key, body, 201))
				if !reflect.DeepEqual(replay, created) {
					t.Fatal("immutable replay changed")
				}
			}
			assertReplay()
			deleted := decodeReconciliationHTTP[ledgerhttp.DeleteTransactionResponse](t, f.request(t, "DELETE", detailPath, "owner-session", "", ledgerhttp.DeleteTransactionRequest{Version: 2}, 200))
			expires, err := time.Parse(time.RFC3339Nano, deleted.UndoExpiresAt)
			if err != nil {
				t.Fatal(err)
			}
			var duration int64
			if err := f.migrator.Get(&duration, `SELECT EXTRACT(epoch FROM undo_expires_at-deleted_at)::bigint FROM transactions WHERE id=$1`, id); err != nil || duration != 10 || expires.IsZero() {
				t.Fatal("Undo window changed", err)
			}
			if reconcileBalance(t, f.reconciliationFixture) != -1000 {
				t.Fatal("delete did not reverse effect")
			}
			assertReplay()
			f.request(t, "PATCH", reasonPath, "owner-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: "deleted", Version: 3}, 404)
			restored := decodeReconciliationHTTP[ledgerhttp.TransactionDetailResponse](t, f.request(t, "POST", "/api/transactions/undo", "owner-session", "", ledgerhttp.UndoTransactionRequest{UndoToken: deleted.UndoToken}, 200))
			if restored.Version != 4 || restored.ID != id {
				t.Fatal("undo changed identity")
			}
			assertReplay()
			finalDeleted := decodeReconciliationHTTP[ledgerhttp.DeleteTransactionResponse](t, f.request(t, "DELETE", detailPath, "owner-session", "", ledgerhttp.DeleteTransactionRequest{Version: 4}, 200))
			if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=clock_timestamp()-interval '20 seconds',undo_expires_at=clock_timestamp()-interval '10 seconds' WHERE id=$1`, id); err != nil {
				t.Fatal(err)
			}
			f.request(t, "POST", "/api/transactions/undo", "owner-session", "", ledgerhttp.UndoTransactionRequest{UndoToken: finalDeleted.UndoToken}, 410)
			if n, err := f.repo.CleanupExpiredTransactions(incomeContext(t), 500); err != nil || n != 1 {
				t.Fatalf("cleanup %d %v", n, err)
			}
			if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=clock_timestamp() WHERE id=$1`, f.input.AccountID); err != nil {
				t.Fatal(err)
			}
			assertReplay()
			var used bool
			if err := f.migrator.Get(&used, `SELECT first_used_at IS NOT NULL FROM accounts WHERE id=$1`, f.input.AccountID); err != nil || !used {
				t.Fatal("marker history lost")
			}
			assertTableCount(t, f.migrator, "transactions", 0)
			assertTableCount(t, f.migrator, "idempotency_records", 1)
			logs := f.logs.String()
			for _, secret := range []string{body.Reason, key, id, f.input.AccountID, deleted.UndoToken, actual} {
				if strings.Contains(logs, secret) {
					t.Fatalf("logs leaked private data")
				}
			}
			if !strings.Contains(logs, `"route":"/api/accounts/:id/reconciliations"`) || !strings.Contains(logs, `"route":"/api/transactions/:id/adjustment-reason"`) {
				t.Fatal("route allowlist missing")
			}
		})
	}
}

func TestReconciliationHTTPNoOpReplayAfterLedgerChangeAndStrictValidation(t *testing.T) {
	f := newReconciliationHTTPFixture(t)
	path := "/api/accounts/" + f.input.AccountID + "/reconciliations"
	key := "reconcile-no-op-0123456789"
	body := f.body("-01000")
	first := decodeReconciliationHTTP[ledgerhttp.ReconciliationNoOpResponse](t, f.request(t, "POST", path, "owner-session", key, body, 200))
	if first.Status != "no-op" || first.Adjustment != nil || first.DifferenceMinor != "0" {
		t.Fatal("wrong no-op variant")
	}
	income, err := f.incomeFixture.service.CreateIncome(incomeContext(t), f.owner, "after-no-op-0123456789", f.incomeFixture.input)
	if err != nil {
		t.Fatal(err)
	}
	f.request(t, "PATCH", "/api/transactions/"+income.ID+"/adjustment-reason", "owner-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: "forbidden conversion", Version: 1}, 422)
	f.request(t, "PATCH", "/api/transactions/00000000-0000-4000-8000-000000000000/adjustment-reason", "owner-session", "", ledgerhttp.UpdateAdjustmentReasonRequest{Reason: "missing", Version: 1}, 404)
	body.ActualBalanceMinor = "-1000"
	if replay := decodeReconciliationHTTP[ledgerhttp.ReconciliationNoOpResponse](t, f.request(t, "POST", path, "owner-session", key, body, 200)); !reflect.DeepEqual(replay, first) {
		t.Fatal("no-op recalculated")
	}
	body.Reason = "changed"
	f.request(t, "POST", path, "owner-session", key, body, 409)
	for _, raw := range []string{"1.00", "1e3", "+1", " 1", "1 ", "9223372036854775808", "-9223372036854775809", ""} {
		invalid := f.body(raw)
		response := f.request(t, "POST", path, "owner-session", "validation-0123456789", invalid, 422)
		if !strings.Contains(response.Body.String(), "actualBalanceMinor") {
			t.Fatal("unsafe money field mapping")
		}
	}
	for _, reason := range []string{"", " \t", strings.Repeat("ก", 501)} {
		invalid := f.body("0")
		invalid.Reason = reason
		f.request(t, "POST", path, "owner-session", "validation-0123456789", invalid, 422)
	}
	for _, raw := range []string{`null`, `[]`, `{} {}`, `{"actualBalanceMinor":"0","occurredAt":"x","reason":"x","userId":"private"}`, `{"actualBalanceMinor":0}`} {
		f.request(t, "POST", path, "owner-session", "validation-0123456789", raw, 400)
	}
	f.request(t, "POST", path, "owner-session", "validation-0123456789", `{"reason":"`+strings.Repeat("x", 17000)+`"}`, 413)
	f.request(t, "POST", path, "", "validation-0123456789", f.body("0"), 401)
	f.request(t, "POST", path, "other-session", "validation-0123456789", f.body("0"), 422)
	f.request(t, "POST", "/api/accounts/00000000-0000-4000-8000-000000000000/reconciliations", "owner-session", "validation-0123456789", f.body("0"), 422)
	f.request(t, "POST", path, "owner-session", "short", f.body("0"), 422)
	for _, security := range []string{"origin", "csrf", "duplicate-key"} {
		r := httptest.NewRequest("POST", path, strings.NewReader(`{"actualBalanceMinor":"0","occurredAt":"2026-09-28T12:00:00Z","reason":"x"}`))
		r.AddCookie(&http.Cookie{Name: "finance_session", Value: "owner-session"})
		csrf := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		r.AddCookie(&http.Cookie{Name: "finance_csrf", Value: csrf})
		r.Header.Set("X-CSRF-Token", csrf)
		r.Header.Set("Origin", "http://127.0.0.1:3000")
		r.Header.Set("Idempotency-Key", "security-0123456789")
		want := 403
		if security == "origin" {
			r.Header.Set("Origin", "https://evil.invalid")
		}
		if security == "csrf" {
			r.Header.Del("X-CSRF-Token")
		}
		if security == "duplicate-key" {
			r.Header.Add("Idempotency-Key", "another-0123456789")
			want = 422
		}
		response := httptest.NewRecorder()
		f.server.ServeHTTP(response, r)
		if response.Code != want {
			t.Fatalf("security %s %d", security, response.Code)
		}
	}
	assertTableCount(t, f.migrator, "transactions", 1)
	assertTableCount(t, f.migrator, "idempotency_records", 2)
}

func TestReconciliationHTTPDeferredCommitFailureIsSafeAndNeverSuccess(t *testing.T) {
	f := newReconciliationHTTPFixture(t)
	if _, err := f.migrator.Exec(`CREATE FUNCTION reject_http_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'PRIVATE_RECONCILIATION_DRIVER_SECRET'; END $$; CREATE CONSTRAINT TRIGGER reject_http_commit AFTER INSERT ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_http_commit()`); err != nil {
		t.Fatal(err)
	}
	response := f.request(t, "POST", "/api/accounts/"+f.input.AccountID+"/reconciliations", "owner-session", "private-reconcile-key-123456", f.body("-1200"), 500)
	for _, secret := range []string{"PRIVATE_RECONCILIATION_DRIVER_SECRET", "private-reconcile-key-123456", "RECONCILIATION_PRIVATE_REASON", "-1200", f.input.AccountID} {
		if strings.Contains(response.Body.String()+f.logs.String(), secret) {
			t.Fatal("failure leaked private payload")
		}
	}
	if !strings.Contains(f.logs.String(), `"operation":"ledger.reconciliation_commit"`) {
		t.Fatal("safe reconciliation diagnostic missing")
	}
	assertTableCount(t, f.migrator, "transactions", 0)
	assertTableCount(t, f.migrator, "idempotency_records", 0)
}
