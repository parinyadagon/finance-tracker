package ledgerhttp_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	authapplication "finance-tracker/apps/api/internal/auth/application"
	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/health"
	"finance-tracker/apps/api/internal/platform/httpapi"
	"finance-tracker/apps/api/internal/platform/webcookie"
)

type available struct{}

func (available) PingContext(context.Context) error { return nil }
func (available) CheckSchema(context.Context) error { return nil }

type sessionLookup func(context.Context, string) (authapplication.CurrentSession, error)

func (f sessionLookup) Lookup(ctx context.Context, token string) (authapplication.CurrentSession, error) {
	return f(ctx, token)
}

type ledgerStub struct {
	prepareOwners []string
}

func (s *ledgerStub) PrepareDefaultCategories(_ context.Context, owner string) error {
	s.prepareOwners = append(s.prepareOwners, owner)
	return nil
}

func (s *ledgerStub) CreateFirstAccount(context.Context, string, ledgerapplication.CreateFirstAccountInput) (ledgerapplication.AccountResult, error) {
	return ledgerapplication.AccountResult{}, nil
}

func (s *ledgerStub) ListActiveAccounts(context.Context, string) ([]ledgerapplication.AccountResult, error) {
	return nil, nil
}

func newLedgerServer(service *ledgerStub, lookup sessionLookup, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second),
		slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{
			Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"},
		})
	ledgerhttp.Register(server, service, lookup, cookies)
	return server
}

func authorizedRequest(method, path, body string) *http.Request {
	request := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	request.AddCookie(&http.Cookie{Name: "finance_session", Value: "SECRET_SESSION"})
	if method != http.MethodGet {
		token := base64.RawURLEncoding.EncodeToString(bytes.Repeat([]byte{'x'}, 32))
		request.AddCookie(&http.Cookie{Name: "finance_csrf", Value: token})
		request.Header.Set("X-CSRF-Token", token)
		request.Header.Set("Origin", "http://127.0.0.1:3000")
		request.Header.Set("Sec-Fetch-Site", "same-origin")
	}
	return request
}

func TestPrepareUsesAuthenticatedOwnerAndReturnsNoContent(t *testing.T) {
	service := &ledgerStub{}
	lookup := sessionLookup(func(_ context.Context, token string) (authapplication.CurrentSession, error) {
		if token != "SECRET_SESSION" {
			t.Fatalf("unexpected session token: %q", token)
		}
		return authapplication.CurrentSession{UserID: "owner-1"}, nil
	})
	var logs bytes.Buffer
	server := newLedgerServer(service, lookup, &logs)
	response := httptest.NewRecorder()
	server.ServeHTTP(response, authorizedRequest(http.MethodPost, "/api/onboarding/prepare", ""))
	if response.Code != http.StatusNoContent || response.Body.Len() != 0 {
		t.Fatalf("prepare response = %d %q", response.Code, response.Body.String())
	}
	if len(service.prepareOwners) != 1 || service.prepareOwners[0] != "owner-1" {
		t.Fatalf("prepare owners = %#v", service.prepareOwners)
	}
}
