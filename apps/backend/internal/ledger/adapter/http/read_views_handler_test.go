package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/json"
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

type readViewsStub struct {
	owner string
	err   error
	empty bool
}

func (s *readViewsStub) ListActiveIncomeCategories(_ context.Context, owner string) ([]application.CategoryResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	return []application.CategoryResult{{ID: "category-1", Name: "เงินเดือน", Color: "#123456", Icon: "wallet", Version: 1}}, s.err
}

func (s *readViewsStub) ListActiveExpenseCategories(_ context.Context, owner string) ([]application.CategoryResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	return []application.CategoryResult{{ID: "category-1", Name: "อาหาร", Color: "#123456", Icon: "wallet", Version: 1}}, s.err
}

func (s *readViewsStub) ListRecentTransactions(_ context.Context, owner string) ([]application.TransactionResult, error) {
	s.owner = owner
	if s.empty {
		return nil, s.err
	}
	accountID, accountName, categoryID, categoryName, note := "account-1", "Cash", "category-1", "เงินเดือน", "note"
	return []application.TransactionResult{{ID: "income-1", Type: "income", AmountMinor: 99999999999999, DestinationAccountID: &accountID, DestinationAccountName: &accountName, CategoryID: &categoryID, CategoryName: &categoryName, Note: &note, OccurredAt: time.Date(2026, 9, 29, 12, 34, 56, 123000000, time.FixedZone("Bangkok", 7*3600)), Version: 1}}, s.err
}

func TestReadViewsHTTPReturnsOwnerScopedContracts(t *testing.T) {
	s := &readViewsStub{}
	var logs bytes.Buffer
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(&logs, nil)), httpapi.SecurityOptions{Cookies: webcookie.NewPolicy(false)})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "owner-from-session"}, nil
	})
	ledgerhttp.RegisterReadViews(server, s, lookup, webcookie.NewPolicy(false))
	for _, path := range []string{"/api/categories/income", "/api/categories/expense", "/api/transactions/recent"} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, authorizedRequest(http.MethodGet, path, ""))
		if response.Code != 200 || s.owner != "owner-from-session" {
			t.Fatalf("response=%d %s owner=%s", response.Code, response.Body.String(), s.owner)
		}
		if strings.Contains(response.Body.String(), "userId") {
			t.Fatal("owner leaked")
		}
		if path == "/api/transactions/recent" {
			var result []map[string]any
			if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result[0]["amountMinor"] != "99999999999999" || result[0]["occurredAt"] != "2026-09-29T05:34:56.123Z" || result[0]["sourceAccountId"] != nil || result[0]["destinationAccountName"] != "Cash" {
				t.Fatalf("result=%#v", result)
			}
		}
	}
	s.empty = true
	for _, path := range []string{"/api/categories/income", "/api/categories/expense", "/api/transactions/recent"} {
		response := httptest.NewRecorder()
		server.ServeHTTP(response, authorizedRequest(http.MethodGet, path, ""))
		if response.Code != 200 || strings.TrimSpace(response.Body.String()) != "[]" {
			t.Fatalf("empty=%d %s", response.Code, response.Body.String())
		}
		response = httptest.NewRecorder()
		server.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
		if response.Code != 401 {
			t.Fatalf("missing session=%d %s", response.Code, response.Body.String())
		}
	}
}
