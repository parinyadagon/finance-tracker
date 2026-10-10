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
)

const editPath = "/api/transactions/30000000-0000-0000-0000-000000000001"
const editBody = `{"type":"expense","sourceAccountId":"10000000-0000-0000-0000-000000000001","categoryId":"20000000-0000-0000-0000-000000000001","amountMinor":"99999999999999","occurredAt":"2026-09-28T19:00:00+07:00","note":"SECRET_NOTE","version":1}`

type editHTTPStub struct {
	owner, id string
	input     application.UpdateTransactionInput
	result    application.TransactionDetailResult
	err       error
	calls     int
}

func TestTransactionEditHTTPProtectsErrorsBodiesAndSession(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		status int
		code   string
	}{
		{"conflict", &application.TransactionConflictError{Current: application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "id", Type: "income", Version: 2}}}, 409, "RESOURCE_CONFLICT"},
		{"not found", application.ErrTransactionNotFound, 404, "NOT_FOUND"},
		{"validation", &application.ValidationError{FieldErrors: map[string][]string{"version": {"invalid"}, "sourceAccountId": {"invalid"}, "userId": {"SECRET_OWNER"}}}, 422, "VALIDATION_ERROR"},
		{"internal", errors.New("SECRET_DRIVER"), 500, "INTERNAL_ERROR"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &editHTTPStub{err: tc.err}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, editBody))
			var body map[string]any
			if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if r.Code != tc.status || body["code"] != tc.code || body["requestId"] == "" || r.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("response=%d %s", r.Code, r.Body.String())
			}
			if tc.code == "RESOURCE_CONFLICT" {
				if body["currentVersion"] != float64(2) || body["currentTransaction"].(map[string]any)["id"] != "id" {
					t.Fatalf("conflict=%v", body)
				}
			}
			for _, secret := range []string{"SECRET_OWNER", "SECRET_DRIVER", "SECRET_NOTE"} {
				if strings.Contains(logs.String()+r.Body.String(), secret) {
					t.Fatalf("leaked=%s", secret)
				}
			}
		})
	}
	for _, body := range []string{`null`, `[]`, `{}`, `{`, editBody + ` {}`, strings.Replace(editBody, `"version":1`, `"version":0`, 1), strings.Replace(editBody, `"amountMinor":"99999999999999"`, `"amountMinor":"-1"`, 1), strings.Replace(editBody, `"note":"SECRET_NOTE"`, `"userId":"owner"`, 1), strings.Repeat("x", 16385)} {
		s := &editHTTPStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, body))
		if r.Code < 400 || s.calls != 0 {
			t.Fatalf("body=%s status=%d calls=%d", body, r.Code, s.calls)
		}
		if len(body) > 16384 && r.Code != 413 {
			t.Fatal("body limit not enforced")
		}
	}
	for _, change := range []func(*http.Request){func(r *http.Request) { r.Header.Del("Cookie") }, func(r *http.Request) { r.Header.Del("X-CSRF-Token") }, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }, func(r *http.Request) { r.Header.Set("Sec-Fetch-Site", "cross-site") }, func(r *http.Request) { r.URL.Path = "/api/transactions/not-a-uuid" }} {
		s := &editHTTPStub{}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		req := authorizedRequest(http.MethodPatch, editPath, editBody)
		change(req)
		editServer(s, &logs).ServeHTTP(r, req)
		if r.Code < 400 || s.calls != 0 {
			t.Fatalf("unprotected=%d calls=%d", r.Code, s.calls)
		}
	}
}

func (s *editHTTPStub) ReadTransaction(_ context.Context, owner, id string) (application.TransactionDetailResult, error) {
	s.owner, s.id = owner, id
	s.calls++
	return s.result, s.err
}
func (s *editHTTPStub) UpdateTransaction(_ context.Context, owner, id string, input application.UpdateTransactionInput) (application.TransactionDetailResult, error) {
	s.owner, s.id, s.input = owner, id, input
	s.calls++
	return s.result, s.err
}
func editServer(s *editHTTPStub, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	e := httpapi.New(health.New(nil, nil, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	ledgerhttp.RegisterTransactionEdit(e, s, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), cookies)
	return e
}
func TestTransactionEditHTTPUsesOwnerAndExactMoneyWithoutCreationKey(t *testing.T) {
	s := &editHTTPStub{result: application.TransactionDetailResult{TransactionResult: application.TransactionResult{ID: "30000000-0000-0000-0000-000000000001", Type: "expense", AmountMinor: 99999999999999, OccurredAt: time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC), Version: 2}, SourceAccountArchived: true}}
	var logs bytes.Buffer
	r := httptest.NewRecorder()
	editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, editBody))
	if r.Code != 200 || s.owner != "owner-1" || s.id != s.result.ID || s.input.AmountMinor != 99999999999999 || s.input.Version != 1 || !s.input.OccurredAt.Equal(s.result.OccurredAt) {
		t.Fatalf("response=%d %s stub=%#v", r.Code, r.Body.String(), s)
	}
	var body ledgerhttp.TransactionDetailResponse
	if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.AmountMinor != "99999999999999" || body.Version != 2 || !body.SourceAccountArchived {
		t.Fatalf("body=%#v", body)
	}
	r = httptest.NewRecorder()
	editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodGet, editPath, ""))
	if r.Code != 200 || s.calls != 2 {
		t.Fatalf("read=%d %s", r.Code, r.Body.String())
	}
}

func TestTransactionRouteLoggingSuccessUsesTemplate(t *testing.T) {
	for _, id := range []string{"30000000-0000-0000-0000-000000000001", "30000000-0000-0000-0000-000000000002"} {
		for _, method := range []string{http.MethodGet, http.MethodPatch} {
			t.Run(method+"/"+id, func(t *testing.T) {
				note := "SECRET_RESPONSE_NOTE"
				s := &editHTTPStub{result: application.TransactionDetailResult{TransactionResult: application.TransactionResult{
					ID: id, Type: "expense", AmountMinor: 99999999999999, Note: &note, Version: 2,
				}}}
				request := transactionLogRequest(method, id)
				var logs bytes.Buffer
				response := httptest.NewRecorder()
				editServer(s, &logs).ServeHTTP(response, request)
				if response.Code != http.StatusOK || s.calls != 1 || s.id != id || s.owner != "owner-1" {
					t.Fatalf("unexpected success: status=%d calls=%d owner=%q id=%q", response.Code, s.calls, s.owner, s.id)
				}
				var body ledgerhttp.TransactionDetailResponse
				if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
					t.Fatal(err)
				}
				if body.ID != id || body.AmountMinor != "99999999999999" || body.Note == nil || *body.Note != note || body.Version != 2 {
					t.Fatalf("public success payload changed: %#v", body)
				}
				assertTransactionRouteLog(t, &logs, request, response)
			})
		}
	}
}

func TestTransactionRouteLoggingFailuresKeepTemplateAndStatus(t *testing.T) {
	removeSession := func(request *http.Request) {
		cookies := request.Cookies()
		request.Header.Del("Cookie")
		for _, cookie := range cookies {
			if cookie.Name != "finance_session" {
				request.AddCookie(cookie)
			}
		}
	}
	for _, test := range []struct {
		name, method, code string
		status, calls      int
		err                error
		change             func(*http.Request)
	}{
		{name: "validation", method: http.MethodPatch, status: 422, code: "VALIDATION_ERROR", calls: 1,
			err: &application.ValidationError{FieldErrors: map[string][]string{"note": {"invalid"}}}},
		{name: "conflict", method: http.MethodPatch, status: 409, code: "RESOURCE_CONFLICT", calls: 1,
			err: &application.TransactionConflictError{Current: application.TransactionDetailResult{TransactionResult: application.TransactionResult{
				ID: "30000000-0000-0000-0000-000000000001", Type: "expense", AmountMinor: 99999999999999, Version: 2,
			}}}},
		{name: "patch missing session", method: http.MethodPatch, status: 401, code: "UNAUTHENTICATED", change: removeSession},
		{name: "csrf", method: http.MethodPatch, status: 403, code: "CSRF_INVALID", change: func(r *http.Request) { r.Header.Del("X-CSRF-Token") }},
		{name: "origin", method: http.MethodPatch, status: 403, code: "REQUEST_ORIGIN_INVALID", change: func(r *http.Request) { r.Header.Set("Origin", "https://SECRET_ORIGIN.example") }},
		{name: "not found", method: http.MethodGet, status: 404, code: "NOT_FOUND", calls: 1, err: application.ErrTransactionNotFound},
		{name: "invalid path id", method: http.MethodGet, status: 404, code: "NOT_FOUND", change: func(r *http.Request) { r.URL.Path = "/api/transactions/SECRET_INVALID_ID" }},
		{name: "get missing session", method: http.MethodGet, status: 401, code: "UNAUTHENTICATED", change: removeSession},
		{name: "internal", method: http.MethodGet, status: 500, code: "INTERNAL_ERROR", calls: 1, err: errors.New("SECRET_DRIVER")},
	} {
		t.Run(test.name, func(t *testing.T) {
			s := &editHTTPStub{err: test.err}
			request := transactionLogRequest(test.method, "30000000-0000-0000-0000-000000000001")
			if test.change != nil {
				test.change(request)
			}
			var logs bytes.Buffer
			response := httptest.NewRecorder()
			editServer(s, &logs).ServeHTTP(response, request)
			var body httpapi.ErrorResponse
			if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if response.Code != test.status || s.calls != test.calls || body.Code != test.code ||
				body.Message != http.StatusText(test.status) || body.FieldErrors == nil || body.RequestID != response.Header().Get("X-Request-ID") {
				t.Fatalf("public failure contract changed: status=%d calls=%d body=%#v", response.Code, s.calls, body)
			}
			if test.code == "VALIDATION_ERROR" && (len(body.FieldErrors["note"]) != 1 || body.FieldErrors["note"][0] != "invalid") {
				t.Fatalf("validation fields changed: %#v", body.FieldErrors)
			}
			if test.code == "RESOURCE_CONFLICT" {
				var conflict ledgerhttp.TransactionConflictResponse
				if err := json.Unmarshal(response.Body.Bytes(), &conflict); err != nil || conflict.CurrentVersion != 2 || conflict.CurrentTransaction.ID != s.id {
					t.Fatalf("conflict payload changed: %#v, %v", conflict, err)
				}
			}
			assertTransactionRouteLog(t, &logs, request, response)
		})
	}
}

func transactionLogRequest(method, id string) *http.Request {
	body := ""
	if method == http.MethodPatch {
		body = editBody
	}
	request := authorizedRequest(method, "/api/transactions/"+id+"?note=SECRET_QUERY&amountMinor=99999999999999", body)
	request.Header.Set("Authorization", "Bearer SECRET_CREDENTIAL")
	request.Header.Set("X-Request-ID", "SECRET_CLIENT_REQUEST_ID")
	return request
}

func assertTransactionRouteLog(t *testing.T, logs *bytes.Buffer, request *http.Request, response *httptest.ResponseRecorder) {
	t.Helper()
	var event map[string]any
	if err := json.Unmarshal(logs.Bytes(), &event); err != nil {
		t.Fatalf("want exactly one JSON request log: %v", err)
	}
	if response.Code == http.StatusInternalServerError {
		diagnostic, ok := event["diagnostic"].(map[string]any)
		if !ok || len(diagnostic) != 2 || diagnostic["operation"] != "http.request" || diagnostic["category"] != "internal" {
			t.Fatalf("unexpected internal diagnostic: %#v", event["diagnostic"])
		}
		delete(event, "diagnostic")
	} else if _, ok := event["diagnostic"]; ok {
		t.Fatalf("unexpected public diagnostic: %#v", event["diagnostic"])
	}
	requestID := response.Header().Get("X-Request-ID")
	duration, hasDuration := event["durationMs"].(float64)
	if len(event) != 7 || event["msg"] != "http_request" || event["level"] != "INFO" || event["time"] == nil ||
		event["route"] != "/api/transactions/:id" || event["status"] != float64(response.Code) ||
		requestID == "" || requestID == request.Header.Get("X-Request-ID") || event["requestId"] != requestID || !hasDuration || duration < 0 {
		t.Fatalf("unexpected request log: %#v", event)
	}
	for _, secret := range []string{"SECRET_", strings.TrimPrefix(request.URL.Path, "/api/transactions/"),
		"10000000-0000-0000-0000-000000000001", "20000000-0000-0000-0000-000000000001", "99999999999999", editBody} {
		if strings.Contains(logs.String(), secret) {
			t.Fatalf("request/financial data leaked into log: %q", secret)
		}
	}
	for _, cookie := range request.Cookies() {
		if cookie.Value != "" && strings.Contains(logs.String(), cookie.Value) {
			t.Fatal("cookie leaked into request log")
		}
	}
}
