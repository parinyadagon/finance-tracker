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
