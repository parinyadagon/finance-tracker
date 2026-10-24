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

func TestAccountsListsOnlyCurrentOwnerWithArrayResponse(t *testing.T) {
	for _, tc := range []struct {
		name     string
		accounts []ledgerapplication.AccountResult
		want     int
	}{
		{"before onboarding", nil, 0},
		{"active account", []ledgerapplication.AccountResult{{
			ID: "account-1", Name: "Bank", AccountType: "bank", OpeningBalanceMinor: 5000,
			BalanceMinor: 5000, TrackingStartDate: "2026-09-22", Version: 1,
		}}, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{listedResults: tc.accounts}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodGet, "/api/accounts", ""))
			var payload []map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			if response.Code != http.StatusOK || payload == nil || len(payload) != tc.want || service.listedOwner != "owner-1" {
				t.Fatalf("list response = %d %#v, owner = %q", response.Code, payload, service.listedOwner)
			}
			if tc.want == 1 && (len(payload[0]) != 8 || payload[0]["hasBeenUsed"] != false || payload[0]["openingBalanceMinor"] != "5000" ||
				payload[0]["balanceMinor"] != "5000") {
				t.Fatalf("account representation = %#v", payload[0])
			}
		})
	}
}

func TestCreateAdditionalAccountHTTP(t *testing.T) {
	service := &ledgerStub{additionalResult: ledgerapplication.AccountResult{
		ID: "account-2", Name: "Savings", AccountType: "bank",
		OpeningBalanceMinor: -125075, BalanceMinor: -125075,
		TrackingStartDate: "2026-09-22", Version: 1,
	}}
	server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), &bytes.Buffer{})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/accounts",
		`{"name":"Savings","type":"bank","openingBalanceMinor":"-125075","trackingStartDate":"2026-09-22"}`))
	if response.Code != http.StatusCreated {
		t.Fatalf("create response = %d %q", response.Code, response.Body.String())
	}
	if service.additionalCalls != 1 || service.additionalOwner != "owner-1" ||
		service.additionalInput.OpeningBalanceMinor != -125075 {
		t.Fatalf("create command = %q %#v", service.additionalOwner, service.additionalInput)
	}
	var account map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &account); err != nil {
		t.Fatal(err)
	}
	if account["id"] != "account-2" || account["balanceMinor"] != "-125075" || account["version"] != float64(1) {
		t.Fatalf("account response = %#v", account)
	}
}

func TestCreateAdditionalAccountHTTPRejectsInvalidBodies(t *testing.T) {
	for _, tc := range []struct {
		name, body, code string
		status           int
	}{
		{"invalid money", `{"name":"Cash","type":"cash","openingBalanceMinor":"1.2","trackingStartDate":"2026-09-22"}`, "VALIDATION_ERROR", 422},
		{"overflow money", `{"name":"Cash","type":"cash","openingBalanceMinor":"9223372036854775808","trackingStartDate":"2026-09-22"}`, "VALIDATION_ERROR", 422},
		{"unknown field", `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22","userId":"other"}`, "BAD_REQUEST", 400},
		{"trailing JSON", `{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}{}`, "BAD_REQUEST", 400},
		{"array", `[]`, "BAD_REQUEST", 400},
		{"oversized", strings.Repeat("x", (16<<10)+1), "REQUEST_TOO_LARGE", 413},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/accounts", tc.body))
			if response.Code != tc.status || !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) || service.additionalCalls != 0 {
				t.Fatalf("response = %d %q, calls = %d", response.Code, response.Body.String(), service.additionalCalls)
			}
		})
	}
}

func TestCreateAdditionalAccountHTTPMapsBusinessErrors(t *testing.T) {
	for _, tc := range []struct {
		name   string
		err    error
		code   string
		status int
	}{
		{"onboarding required", ledgerapplication.ErrOnboardingRequired, "ONBOARDING_REQUIRED", 409},
		{"duplicate name", ledgerapplication.ErrAccountNameConflict, "VALIDATION_ERROR", 422},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &ledgerStub{additionalErr: tc.err}
			server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
				return authapplication.CurrentSession{UserID: "owner-1"}, nil
			}), &bytes.Buffer{})
			response := httptest.NewRecorder()
			server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/accounts",
				`{"name":"Cash","type":"cash","openingBalanceMinor":"0","trackingStartDate":"2026-09-22"}`))
			if response.Code != tc.status || !strings.Contains(response.Body.String(), `"code":"`+tc.code+`"`) {
				t.Fatalf("response = %d %q", response.Code, response.Body.String())
			}
		})
	}
}
