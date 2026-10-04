package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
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
	"github.com/labstack/echo/v5"
)

type transactionListStub struct {
	owner string
	input application.TransactionListInput
	calls int
	err   error
	empty bool
}

func TestTransactionListRoutesLogTemplatesWithoutQueryOrSession(t *testing.T) {
	for _, tc := range []struct {
		path, route string
		status      int
	}{
		{"/api/transactions?search=SECRET_NOTE", "/api/transactions", 200},
		{"/api/transactions?userId=SECRET_OWNER", "/api/transactions", 422},
		{"/api/transactions/filter-options", "/api/transactions/filter-options", 200},
	} {
		t.Run(tc.path, func(t *testing.T) {
			s := &transactionListStub{}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			transactionListServer(s, &logs).ServeHTTP(r, transactionListRequest(tc.path))
			var logged struct {
				Route     string `json:"route"`
				Status    int    `json:"status"`
				RequestID string `json:"requestId"`
			}
			if err := json.Unmarshal(logs.Bytes(), &logged); err != nil {
				t.Fatal(err)
			}
			if r.Code != tc.status || logged.Route != tc.route || logged.Status != tc.status || logged.RequestID == "" || logged.RequestID != r.Header().Get("X-Request-ID") || strings.Contains(logs.String(), "SECRET_") {
				t.Fatalf("response=%d log=%s", r.Code, logs.String())
			}
		})
	}
}

func TestTransactionListHTTPRejectsAmbiguousQueriesAndMissingSessions(t *testing.T) {
	for _, query := range []string{"?page=0", "?page=-1", "?page=1.5", "?page=2147483648", "?pageSize=", "?pageSize=+2", "?sort=newest&sort=oldest", "?search=a&search=b", "?userId=SECRET_OWNER", "?search=%ZZ", "?search=a;b"} {
		s := &transactionListStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		transactionListServer(s, &logs).ServeHTTP(r, transactionListRequest("/api/transactions"+query))
		var body httpapi.ErrorResponse
		if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if r.Code != 422 || body.Code != "VALIDATION_ERROR" || s.calls != 0 || body.RequestID == "" {
			t.Fatalf("query=%s response=%d %s calls=%d", query, r.Code, r.Body.String(), s.calls)
		}
		if strings.Contains(r.Body.String()+logs.String(), "SECRET_OWNER") {
			t.Fatal("raw owner leaked")
		}
	}
	for _, path := range []string{"/api/transactions", "/api/transactions/filter-options"} {
		s := &transactionListStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		transactionListServer(s, &logs).ServeHTTP(r, httptest.NewRequest(http.MethodGet, path, nil))
		if r.Code != 401 || s.calls != 0 {
			t.Fatalf("response=%d calls=%d", r.Code, s.calls)
		}
	}
}

func TestTransactionListHTTPEmptyOptionsAndSafeErrors(t *testing.T) {
	for _, path := range []string{"/api/transactions", "/api/transactions/filter-options"} {
		s := &transactionListStub{empty: true}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		server := transactionListServer(s, &logs)
		server.ServeHTTP(r, transactionListRequest(path))
		if r.Code != 200 || strings.Contains(r.Body.String(), ":null") || !strings.Contains(r.Body.String(), "[]") {
			t.Fatalf("response=%d %s", r.Code, r.Body.String())
		}
		s.err = errors.New("SECRET_DRIVER")
		r = httptest.NewRecorder()
		server.ServeHTTP(r, transactionListRequest(path))
		if r.Code != 500 || strings.Contains(r.Body.String()+logs.String(), "SECRET_DRIVER") || strings.Contains(logs.String(), "SECRET_SESSION") {
			t.Fatalf("response=%d %s logs=%s", r.Code, r.Body.String(), logs.String())
		}
	}
	s := &transactionListStub{err: &application.ValidationError{FieldErrors: map[string][]string{"from": {"invalid"}, "userId": {"SECRET_OWNER"}, "internal": {"SECRET_DRIVER"}}}}
	var logs bytes.Buffer
	r := httptest.NewRecorder()
	transactionListServer(s, &logs).ServeHTTP(r, transactionListRequest("/api/transactions?search=SECRET_NOTE"))
	var body httpapi.ErrorResponse
	_ = json.Unmarshal(r.Body.Bytes(), &body)
	if r.Code != 422 || len(body.FieldErrors) != 1 || len(body.FieldErrors["from"]) == 0 || strings.Contains(r.Body.String()+logs.String(), "SECRET_") {
		t.Fatalf("response=%d %s logs=%s", r.Code, r.Body.String(), logs.String())
	}
	options := &transactionListStub{}
	r = httptest.NewRecorder()
	transactionListServer(options, &logs).ServeHTTP(r, transactionListRequest("/api/transactions/filter-options"))
	var result ledgerhttp.TransactionFilterOptionsResponse
	if err := json.Unmarshal(r.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if r.Code != 200 || len(result.Accounts) != 1 || !result.Accounts[0].Archived || result.Categories == nil || options.owner != "owner-from-session" {
		t.Fatalf("response=%d %s", r.Code, r.Body.String())
	}
	r = httptest.NewRecorder()
	options.calls = 0
	transactionListServer(options, &logs).ServeHTTP(r, transactionListRequest("/api/transactions/filter-options?userId=other"))
	if r.Code != 422 || options.calls != 0 {
		t.Fatalf("response=%d calls=%d", r.Code, options.calls)
	}
}

func (s *transactionListStub) ListTransactions(_ context.Context, owner string, input application.TransactionListInput) (application.TransactionPageResult, error) {
	s.owner, s.input = owner, input
	s.calls++
	if s.empty {
		return application.TransactionPageResult{Page: 1, PageSize: 20}, s.err
	}
	return application.TransactionPageResult{Items: []application.TransactionResult{{ID: "tx-1", Type: "adjustment", AmountMinor: 99999999999999, OccurredAt: time.Date(2026, 9, 28, 12, 0, 0, 123000000, time.UTC), Version: 2}}, Total: 3, Page: 1, PageSize: 2}, s.err
}
func (s *transactionListStub) ReadFilterOptions(_ context.Context, owner string) (application.TransactionFilterOptionsResult, error) {
	s.owner = owner
	s.calls++
	if s.empty {
		return application.TransactionFilterOptionsResult{}, s.err
	}
	return application.TransactionFilterOptionsResult{Accounts: []application.TransactionFilterOption{{ID: "account-1", Name: "Cash", Type: "cash", Archived: true}}}, s.err
}
func transactionListServer(s *transactionListStub, logs *bytes.Buffer) *echo.Echo {
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false)})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterTransactionList(server, s, lookup, webcookie.NewPolicy(false))
	return server
}
func transactionListRequest(path string) *http.Request {
	r := httptest.NewRequest(http.MethodGet, path, nil)
	r.AddCookie(&http.Cookie{Name: "finance_session", Value: "SECRET_SESSION"})
	return r
}
func TestTransactionListHTTPContractAndSessionOwner(t *testing.T) {
	s := &transactionListStub{}
	var logs bytes.Buffer
	r := httptest.NewRecorder()
	transactionListServer(s, &logs).ServeHTTP(r, transactionListRequest("/api/transactions?search=note&type=expense&page=1&pageSize=2&sort=oldest"))
	var result struct {
		Items          []ledgerhttp.TransactionSummaryResponse `json:"items"`
		Total          string                                  `json:"total"`
		Page, PageSize int
		HasNextPage    bool
	}
	if err := json.Unmarshal(r.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if r.Code != 200 || result.Total != "3" || len(result.Items) != 1 || result.Items[0].AmountMinor != "99999999999999" || result.Items[0].Version != 2 || result.Items[0].OccurredAt != "2026-09-28T12:00:00.123Z" || !result.HasNextPage || result.PageSize != 2 || s.owner != "owner-from-session" || s.input.Sort != "oldest" || s.input.Type != "expense" || s.input.Search != "note" {
		t.Fatalf("response=%d %s stub=%#v", r.Code, r.Body.String(), s)
	}
	if r.Header().Get("Cache-Control") != "no-store" || r.Header().Get("X-Request-ID") == "" {
		t.Fatal("missing safe response headers")
	}
}
