package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
)

func TestUpdateAccountHTTPReturnsConflictState(t *testing.T) {
	service := &ledgerStub{updatedErr: &ledgerapplication.AccountConflictError{Current: ledgerapplication.AccountResult{
		ID: "10000000-0000-0000-0000-000000000001", Name: "Other device", AccountType: "bank",
		OpeningBalanceMinor: 900, BalanceMinor: 900, TrackingStartDate: "2026-09-22", Version: 3,
	}}}
	server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), &bytes.Buffer{})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPatch, accountEditPath, accountEditBody))
	var payload struct {
		Code           string         `json:"code"`
		RequestID      string         `json:"requestId"`
		CurrentVersion int32          `json:"currentVersion"`
		CurrentAccount map[string]any `json:"currentAccount"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusConflict || payload.Code != "RESOURCE_CONFLICT" ||
		payload.CurrentVersion != 3 || payload.CurrentAccount["name"] != "Other device" ||
		payload.CurrentAccount["balanceMinor"] != "900" || payload.RequestID == "" ||
		payload.RequestID != response.Header().Get("X-Request-ID") ||
		strings.Contains(response.Body.String(), "owner-1") {
		t.Fatalf("conflict = %d %q", response.Code, response.Body.String())
	}
}

func TestUpdateAccountHTTPRejectsInvalidRequests(t *testing.T) {
	for _, tc := range []struct {
		name, path, body string
		status           int
		code             string
	}{
		{"invalid ID", "/api/accounts/not-a-uuid", accountEditBody, 404, "NOT_FOUND"},
		{"invalid money", accountEditPath, `{"name":"Cash","type":"cash","openingBalanceMinor":"1.2","trackingStartDate":"2026-09-22","version":1}`, 422, "VALIDATION_ERROR"},
		{"unknown field", accountEditPath, accountEditBody[:len(accountEditBody)-1] + `,"userId":"other"}`, 400, "BAD_REQUEST"},
		{"trailing JSON", accountEditPath, accountEditBody + `{}`, 400, "BAD_REQUEST"},
		{"oversized", accountEditPath, strings.Repeat("x", (16<<10)+1), 413, "REQUEST_TOO_LARGE"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPatch, tc.path, tc.body))
			if response.Code != tc.status || !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) || service.updatedCalls != 0 {
				t.Fatalf("invalid request = %d %q, calls = %d", response.Code, response.Body.String(), service.updatedCalls)
			}
		})
	}
}

func TestUpdateAccountHTTPMapsOwnerAndFieldFailures(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		status int
		code   string
	}{
		{"cross owner", ledgerapplication.ErrAccountNotFound, 404, "NOT_FOUND"},
		{"duplicate name", ledgerapplication.ErrAccountNameConflict, 422, "VALIDATION_ERROR"},
		{"locked opening", &ledgerapplication.ValidationError{FieldErrors: map[string][]string{"openingBalanceMinor": {"locked"}}}, 422, "VALIDATION_ERROR"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{updatedErr: tc.err}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPatch, accountEditPath, accountEditBody))
			if response.Code != tc.status || !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) {
				t.Fatalf("mapped error = %d %q", response.Code, response.Body.String())
			}
		})
	}
}

func TestUpdateAccountHTTPRequiresSessionAndCSRF(t *testing.T) {
	service := &ledgerStub{}
	server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), &bytes.Buffer{})
	for _, tc := range []struct {
		name   string
		alter  func(*http.Request)
		status int
		code   string
	}{
		{"missing session", func(r *http.Request) {
			csrf, _ := r.Cookie("finance_csrf")
			r.Header.Set("Cookie", "finance_csrf="+csrf.Value)
		}, 401, "UNAUTHENTICATED"},
		{"missing CSRF", func(r *http.Request) { r.Header.Del("X-CSRF-Token") }, 403, "CSRF_INVALID"},
		{"untrusted origin", func(r *http.Request) { r.Header.Set("Origin", "https://attacker.example") }, 403, "REQUEST_ORIGIN_INVALID"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			request := authorizedRequest(http.MethodPatch, accountEditPath, accountEditBody)
			tc.alter(request)
			response := httptest.NewRecorder()
			server.ServeHTTP(response, request)
			if response.Code != tc.status || !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) || service.updatedCalls != 0 {
				t.Fatalf("guard = %d %q, calls = %d", response.Code, response.Body.String(), service.updatedCalls)
			}
		})
	}
}
