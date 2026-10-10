package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	ledgertoken "finance-tracker/apps/api/internal/ledger/adapter/token"
	"finance-tracker/apps/api/internal/ledger/adapter/worker"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"github.com/jmoiron/sqlx"
)

type fix07HTTPFixture struct {
	admin, runtime           *sqlx.DB
	owner, account, category string
	input                    application.CreateIncomeInput
}

func newFIX07HTTPFixture(t *testing.T) fix07HTTPFixture {
	t.Helper()
	admin, runtime := isolatedOnboardingHTTPDatabase(t)
	owner := insertOnboardingHTTPUser(t, admin, "fix07_owner")
	insertOnboardingHTTPSession(t, admin, owner, "FIX07_SESSION_SECRET")
	repo := ledgerpostgres.NewRepository(runtime)
	account, err := application.NewOnboardingService(repo).CreateFirstAccount(context.Background(), owner, application.CreateFirstAccountInput{Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 0, TrackingStartDate: "2026-01-01"})
	if err != nil {
		t.Fatal(err)
	}
	var category string
	if err := admin.Get(&category, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' LIMIT 1`, owner); err != nil {
		t.Fatal(err)
	}
	return fix07HTTPFixture{admin: admin, runtime: runtime, owner: owner, account: account.ID, category: category, input: application.CreateIncomeInput{DestinationAccountID: account.ID, CategoryID: category, AmountMinor: 918273645001, Note: "FIX07_NOTE_SECRET", OccurredAt: time.Now().UTC().Add(-time.Second)}}
}

func fix07TCPRequest(t *testing.T, server *httptest.Server, logs fix06LogSink, method, path, body string) fix06Response {
	t.Helper()
	bootstrap, err := server.Client().Get(server.URL + "/api/auth/csrf")
	if err != nil {
		t.Fatal(err)
	}
	var csrf httpapi.CSRFResponse
	if err := json.NewDecoder(bootstrap.Body).Decode(&csrf); err != nil {
		t.Fatal(err)
	}
	bootstrap.Body.Close()
	logs.next(t)
	request, err := http.NewRequest(method, server.URL+path+"?note=FIX07_QUERY_SECRET", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "http://127.0.0.1:3000")
	request.Header.Set("X-CSRF-Token", csrf.Token)
	request.Header.Set("Idempotency-Key", "fix07-http-intent-0001")
	request.Header.Set("X-Request-ID", "FIX07_REQUEST_SECRET")
	request.AddCookie(bootstrap.Cookies()[0])
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "FIX07_SESSION_SECRET"})
	response, err := server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	payload, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	record := logs.next(t)
	if response.Header.Get("X-Request-ID") == "" || record["requestId"] != response.Header.Get("X-Request-ID") || record["status"] != float64(response.StatusCode) {
		t.Fatal("TCP request correlation changed")
	}
	return fix06Response{response.StatusCode, response.Header, payload, record}
}

func assertFIX07HTTPPrivacy(t *testing.T, response fix06Response, operation string, extra ...string) {
	t.Helper()
	response.assertError(t, 500, "INTERNAL_ERROR", operation)
	encoded, err := json.Marshal(response.log)
	if err != nil {
		t.Fatal(err)
	}
	for _, marker := range append([]string{"SECRET", "918273645001", "XX000", "SQLSTATE", "PL/pgSQL"}, extra...) {
		if strings.Contains(string(response.body), marker) || strings.Contains(string(encoded), marker) {
			t.Fatal("finance/driver marker leaked over TCP or structured log")
		}
	}
	diagnostic := response.log["diagnostic"].(map[string]any)
	if len(diagnostic) != 2 {
		t.Fatal("diagnostic has fields beyond operation/category")
	}
	t.Logf("TCP status=%d code=INTERNAL_ERROR requestId=%s operation=%s category=database privacy=pass", response.status, response.log["requestId"], operation)
	t.Logf("actual TCP header X-Request-ID=%s response=%s log=%s", response.header.Get("X-Request-ID"), response.body, encoded)
}

func assertFIX07HTTPCount(t *testing.T, db *sqlx.DB, table, owner string, want int) {
	t.Helper()
	query := `SELECT count(*) FROM transactions WHERE user_id=$1`
	if table == "idempotency_records" {
		query = `SELECT count(*) FROM idempotency_records WHERE user_id=$1`
	} else if table != "transactions" {
		t.Fatal("unexpected FIX-07 count table")
	}
	var got int
	if err := db.Get(&got, query, owner); err != nil || got != want {
		t.Fatalf("%s count=%d expected=%d", table, got, want)
	}
}

func TestFIX07LedgerFaultPrivacyOverTCPAndPostgres(t *testing.T) {
	for _, test := range []struct{ name, table, trigger, operation string }{
		{"write", "transactions", `CREATE TRIGGER fix07_fault BEFORE INSERT ON transactions FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "ledger.income_insert"},
		{"commit", "transactions", `CREATE CONSTRAINT TRIGGER fix07_fault AFTER INSERT ON transactions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "ledger.income_commit"},
		{"claim", "idempotency_records", `CREATE TRIGGER fix07_fault BEFORE INSERT ON idempotency_records FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "idempotency.claim"},
		{"complete", "idempotency_records", `CREATE TRIGGER fix07_fault BEFORE UPDATE ON idempotency_records FOR EACH ROW EXECUTE FUNCTION fix07_failure()`, "idempotency.complete"},
	} {
		t.Run(test.name, func(t *testing.T) {
			f := newFIX07HTTPFixture(t)
			if _, err := f.admin.Exec(`CREATE FUNCTION fix07_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='FIX07_DRIVER_SECRET', DETAIL='918273645001 FIX07_NOTE_SECRET', HINT='FIX07_UNDO_TOKEN_SECRET', COLUMN='FIX07_COLUMN_SECRET', CONSTRAINT='FIX07_CONSTRAINT_SECRET'; END $$;` + test.trigger); err != nil {
				t.Fatal(err)
			}
			logs := make(fix06LogSink, 16)
			handler, err := newAPIHandler(fix06Config(), f.runtime, slog.New(slog.NewJSONHandler(logs, nil)))
			if err != nil {
				t.Fatal(err)
			}
			server := httptest.NewServer(handler)
			defer server.Close()
			body := fmt.Sprintf(`{"destinationAccountId":%q,"categoryId":%q,"amountMinor":"918273645001","note":"FIX07_NOTE_SECRET","occurredAt":%q}`, f.account, f.category, f.input.OccurredAt.Format(time.RFC3339Nano))
			failed := fix07TCPRequest(t, server, logs, http.MethodPost, "/api/transactions/income", body)
			assertFIX07HTTPPrivacy(t, failed, test.operation)
			assertFIX07HTTPCount(t, f.admin, "transactions", f.owner, 0)
			assertFIX07HTTPCount(t, f.admin, "idempotency_records", f.owner, 0)
			if _, err := f.admin.Exec(`DROP TRIGGER fix07_fault ON ` + test.table); err != nil {
				t.Fatal(err)
			}
			retry := fix07TCPRequest(t, server, logs, http.MethodPost, "/api/transactions/income", body)
			replay := fix07TCPRequest(t, server, logs, http.MethodPost, "/api/transactions/income", body)
			if retry.status != 201 || replay.status != 201 || string(retry.body) != string(replay.body) || retry.log["diagnostic"] != nil || replay.log["diagnostic"] != nil {
				t.Fatal("HTTP fault retry/replay changed")
			}
			assertFIX07HTTPCount(t, f.admin, "transactions", f.owner, 1)
		})
	}
}

func TestFIX07UndoCapabilityPrivacyOverTCP(t *testing.T) {
	f := newFIX07HTTPFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	created, err := application.NewIncomeService(repo, time.Now).CreateIncome(context.Background(), f.owner, "fix07-undo-intent-0001", f.input)
	if err != nil {
		t.Fatal(err)
	}
	lifecycle := application.NewTransactionLifecycleService(repo, ledgertoken.UndoGenerator{})
	deleted, err := lifecycle.DeleteTransaction(context.Background(), f.owner, created.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.Exec(`CREATE FUNCTION fix07_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='FIX07_UNDO_DRIVER_SECRET', DETAIL='918273645001 FIX07_NOTE_SECRET', HINT='FIX07_TOKEN_SECRET'; END $$; CREATE TRIGGER fix07_fault BEFORE UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION fix07_failure()`); err != nil {
		t.Fatal(err)
	}
	logs := make(fix06LogSink, 8)
	handler, err := newAPIHandler(fix06Config(), f.runtime, slog.New(slog.NewJSONHandler(logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(handler)
	defer server.Close()
	body := fmt.Sprintf(`{"undoToken":%q}`, deleted.UndoToken)
	failed := fix07TCPRequest(t, server, logs, http.MethodPost, "/api/transactions/undo", body)
	assertFIX07HTTPPrivacy(t, failed, "ledger.transaction_restore", deleted.UndoToken)
	var remainsDeleted bool
	if err := f.admin.Get(&remainsDeleted, `SELECT deleted_at IS NOT NULL AND version=2 FROM transactions WHERE id=$1`, created.ID); err != nil || !remainsDeleted {
		t.Fatal("failed Undo modified lifecycle")
	}
}

func TestFIX07RealCleanupWorkerRetriesSafeRepositoryFailure(t *testing.T) {
	f := newFIX07HTTPFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	created, err := application.NewIncomeService(repo, time.Now).CreateIncome(context.Background(), f.owner, "fix07-worker-intent-0001", f.input)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.Exec(`UPDATE transactions SET deleted_at=clock_timestamp()-interval '20 seconds',undo_expires_at=clock_timestamp()-interval '10 seconds',undo_token_hash=decode(repeat('01',32),'hex') WHERE id=$1`, created.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.admin.Exec(`CREATE FUNCTION fix07_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION USING ERRCODE='XX000', MESSAGE='FIX07_WORKER_TOKEN_SECRET', DETAIL='918273645001 FIX07_NOTE_SECRET'; END $$; CREATE TRIGGER fix07_fault BEFORE DELETE ON transactions FOR EACH ROW EXECUTE FUNCTION fix07_failure()`); err != nil {
		t.Fatal(err)
	}
	logs := make(fix06LogSink, 64)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		worker.RunTransactionCleanup(ctx, repo, slog.New(slog.NewJSONHandler(logs, nil)), 20*time.Millisecond)
	}()
	defer func() {
		cancel()
		select {
		case <-done:
		case <-time.After(time.Second):
			t.Error("worker shutdown did not join")
		}
	}()
	failed := logs.next(t)
	diagnostic, ok := failed["diagnostic"].(map[string]any)
	if failed["msg"] != "transaction_cleanup_failed" || !ok || len(diagnostic) != 2 || diagnostic["operation"] != "ledger.transaction_cleanup" || diagnostic["category"] != "database" || failed["requestId"] != nil {
		t.Fatal("worker failure summary changed")
	}
	encoded, _ := json.Marshal(failed)
	if strings.Contains(string(encoded), "918273645001") {
		t.Fatal("worker amount leaked")
	}
	t.Logf("actual worker failure=%s", encoded)
	assertFIX07HTTPCount(t, f.admin, "transactions", f.owner, 1)
	if _, err := f.admin.Exec(`DROP TRIGGER fix07_fault ON transactions`); err != nil {
		t.Fatal(err)
	}
	for {
		record := logs.next(t)
		if record["msg"] == "transaction_cleanup_complete" {
			if record["deletedCount"] != float64(1) || record["diagnostic"] != nil {
				t.Fatal("cleanup retry count changed")
			}
			encoded, _ := json.Marshal(record)
			t.Logf("actual worker recovery=%s", encoded)
			break
		}
	}
	assertFIX07HTTPCount(t, f.admin, "transactions", f.owner, 0)
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("worker did not stop")
	}
	t.Log("real cleanup event=transaction_cleanup_failed operation=ledger.transaction_cleanup category=database then ticker retry deletedCount=1 privacy=pass shutdown=joined")
}
