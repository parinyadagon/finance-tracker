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

type categoryHTTPStub struct {
	ledgerhttp.CategoryLifecycleUseCase
	result application.ManagedCategory
	err    error
	calls  int
}

func (s *categoryHTTPStub) CreateCategory(context.Context, string, string, string, string, string) (application.ManagedCategory, error) {
	s.calls++
	return s.result, s.err
}
func (s *categoryHTTPStub) ReadManagedCategory(context.Context, string, string) (application.ManagedCategory, error) {
	s.calls++
	return s.result, s.err
}
func (s *categoryHTTPStub) ArchiveCategory(context.Context, string, string, int32) (application.ManagedCategory, error) {
	s.calls++
	return s.result, s.err
}
func categoryServer(s *categoryHTTPStub, logs *bytes.Buffer) http.Handler {
	cookies := webcookie.NewPolicy(false)
	server := httpapi.New(health.New(available{}, available{}, time.Second), slog.New(slog.NewJSONHandler(logs, nil)), httpapi.SecurityOptions{Cookies: cookies, TrustedOrigins: []string{"http://127.0.0.1:3000"}})
	lookup := sessionLookup(func(context.Context, string) (authapplication.CurrentSession, error) {
		return authapplication.CurrentSession{UserID: "10000000-0000-0000-0000-000000000001"}, nil
	})
	ledgerhttp.RegisterCategoryLifecycle(server, s, lookup, cookies)
	return server
}
func TestCategoryLifecycleHTTPStrictAuthCSRFAndSafeErrors(t *testing.T) {
	path := "/api/categories/20000000-0000-0000-0000-000000000001/archive"
	for _, tc := range []struct {
		name, method, path, body string
		status                   int
		alter                    func(*http.Request)
	}{
		{"success", "POST", "/api/categories", `{"type":"income","name":"Name","color":"#16A34A","icon":"gift"}`, 201, nil},
		{"unknown", "POST", "/api/categories", `{"type":"income","name":"Name","color":"#16A34A","icon":"gift","ownerId":"SECRET_OWNER"}`, 400, nil},
		{"immutable", "POST", path, `{"version":1,"type":"expense"}`, 400, nil},
		{"malformed", "POST", path, `{"version":1} {}`, 400, nil},
		{"no-session", "GET", "/api/categories/20000000-0000-0000-0000-000000000001", "", 401, func(r *http.Request) { r.Header.Del("Cookie") }},
		{"csrf", "POST", path, `{"version":1}`, 403, func(r *http.Request) { r.Header.Del("X-CSRF-Token") }},
		{"origin", "POST", path, `{"version":1}`, 403, func(r *http.Request) { r.Header.Set("Origin", "https://evil.invalid") }},
		{"bad-id", "GET", "/api/categories/SECRET_ID", "", 404, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &categoryHTTPStub{result: application.ManagedCategory{ID: "id", Version: 1}}
			var logs bytes.Buffer
			r := httptest.NewRecorder()
			request := authorizedRequest(tc.method, tc.path, tc.body)
			if tc.alter != nil {
				tc.alter(request)
			}
			categoryServer(s, &logs).ServeHTTP(r, request)
			if r.Code != tc.status {
				t.Fatalf("status %d body %s", r.Code, r.Body)
			}
			if tc.status != 201 && s.calls != 0 {
				t.Fatal("invalid request reached service")
			}
			for _, secret := range []string{"SECRET_SESSION", "SECRET_OWNER", "SECRET_ID"} {
				if strings.Contains(logs.String(), secret) {
					t.Fatal("secret in logs")
				}
			}
		})
	}
	for _, e := range []error{&application.ValidationError{FieldErrors: map[string][]string{"color": {"invalid"}, "internalSecret": {"hidden"}}}, application.ErrCategoryNameConflict, application.ErrCategoryNotFound, &application.ManagedCategoryConflictError{Current: application.ManagedCategory{ID: "owned", Color: "legacy", Icon: "old", Version: 2}}} {
		s := &categoryHTTPStub{err: e}
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		categoryServer(s, &logs).ServeHTTP(r, authorizedRequest("POST", path, `{"version":1}`))
		if r.Code != 422 && r.Code != 404 && r.Code != 409 {
			t.Fatal(r.Code, r.Body)
		}
		var response map[string]json.RawMessage
		if err := json.Unmarshal(r.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(r.Body.Bytes(), []byte("internalSecret")) {
			t.Fatal("unsafe validation field")
		}
		if r.Code == 409 && !bytes.Contains(response["currentCategory"], []byte("legacy")) {
			t.Fatal("lost legacy conflict")
		}
	}
}

func TestCategoryLifecycleHTTPPreparationRequiredUsesExistingPublicError(t *testing.T) {
	s := &categoryHTTPStub{err: application.ErrOnboardingRequired}
	var logs bytes.Buffer
	r := httptest.NewRecorder()
	categoryServer(s, &logs).ServeHTTP(r, authorizedRequest("POST", "/api/categories", `{"type":"income","name":"อื่น ๆ","color":"#16A34A","icon":"gift"}`))
	if r.Code != 409 || !bytes.Contains(r.Body.Bytes(), []byte(`"code":"ONBOARDING_REQUIRED"`)) {
		t.Fatal(r.Code, r.Body)
	}
}
