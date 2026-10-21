package ledgerhttp_test

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"finance-tracker/apps/api/internal/ledger/application"
)

func TestTransactionEditCategorizedCategoryWireCompatibility(t *testing.T) {
	for _, replacement := range []string{"", `"categoryId":null,`, `"categoryId":"",`} {
		s := &editHTTPStub{err: &application.ValidationError{FieldErrors: map[string][]string{"categoryId": {"invalid"}}}}
		body := strings.Replace(editBody, `"categoryId":"20000000-0000-0000-0000-000000000001",`, replacement, 1)
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, body))
		if r.Code != 422 || s.input.CategoryID != "" {
			t.Fatalf("category %s status=%d input=%#v", replacement, r.Code, s.input)
		}
	}
}

func TestTransactionEditTransferAcceptsOnlyAbsentOrNullCategory(t *testing.T) {
	for _, category := range []string{"", `"categoryId":null,`, `"categoryId":"",`, `"categoryId":"20000000-0000-0000-0000-000000000001",`} {
		s := &editHTTPStub{}
		body := `{"type":"transfer","sourceAccountId":"10000000-0000-0000-0000-000000000001","destinationAccountId":"10000000-0000-0000-0000-000000000002",` + category + `"amountMinor":"100","occurredAt":"2026-09-28T12:00:00Z","version":1}`
		var logs bytes.Buffer
		r := httptest.NewRecorder()
		editServer(s, &logs).ServeHTTP(r, authorizedRequest(http.MethodPatch, editPath, body))
		valid := category == "" || category == `"categoryId":null,`
		if valid && (r.Code != 200 || s.calls != 1 || s.input.CategoryID != "") {
			t.Fatalf("accepted %s status=%d calls=%d", category, r.Code, s.calls)
		}
		if !valid && (r.Code != 422 || s.calls != 0) {
			t.Fatalf("invalid %s status=%d calls=%d", category, r.Code, s.calls)
		}
	}
}
