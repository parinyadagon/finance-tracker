package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
)

const accountEditPath = "/api/accounts/10000000-0000-0000-0000-000000000001"
const accountEditBody = `{"name":" Savings ","type":"bank","openingBalanceMinor":"-125075","trackingStartDate":"2026-09-22","version":1}`

func TestUpdateAccountHTTPUsesAuthenticatedOwnerAndReturnsLatestVersion(t *testing.T) {
	service := &ledgerStub{updatedResult: ledgerapplication.AccountResult{
		ID: "10000000-0000-0000-0000-000000000001", Name: "Savings", AccountType: "bank",
		OpeningBalanceMinor: -125075, BalanceMinor: -125075,
		TrackingStartDate: "2026-09-22", Version: 2,
	}}
	server := newLedgerServer(service, sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	}), &bytes.Buffer{})
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPatch, accountEditPath, accountEditBody))
	if response.Code != http.StatusOK || service.updatedCalls != 1 || service.updatedOwner != "owner-1" ||
		service.updatedID != "10000000-0000-0000-0000-000000000001" ||
		service.updatedInput.Version != 1 || service.updatedInput.OpeningBalanceMinor != -125075 {
		t.Fatalf("response = %d %q; update = %#v", response.Code, response.Body.String(), service.updatedInput)
	}
	var payload map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload["name"] != "Savings" || payload["balanceMinor"] != "-125075" || payload["version"] != float64(2) {
		t.Fatalf("updated response = %#v", payload)
	}
}

func TestUpdateAccountHTTPReturnsConflictState(t *testing.T)   { t.Skip("next TDG cycle") }
func TestUpdateAccountHTTPRejectsInvalidRequests(t *testing.T) { t.Skip("next TDG cycle") }
