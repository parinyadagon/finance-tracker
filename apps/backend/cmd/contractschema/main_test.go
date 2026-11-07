package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"

	"finance-tracker/apps/api/internal/platform/contractschema"
)

func TestWriteSchemasDeterministicRegistry(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	if err := writeSchemas(a); err != nil {
		t.Fatal(err)
	}
	if err := writeSchemas(b); err != nil {
		t.Fatal(err)
	}
	names := []string{"account-summary.json", "delete-transaction.json", "expense-category.json", "expense-response.json", "income-category.json", "income-response.json", "registry.json", "transaction-detail.json", "transaction-filter-options.json", "transaction-form-preferences.json", "transaction-page.json", "transaction-summary.json"}
	names = append(names, "csrf-response.json", "current-session.json", "error-response.json", "health-response.json", "login-response.json", "readiness-error.json", "sign-up-availability.json", "sign-up-response.json")
	names = append(names, "transfer-response.json", "reconciliation-created.json", "reconciliation-no-op.json", "transaction-conflict.json")
	names = append(names, "managed-account.json", "managed-account-snapshot.json", "managed-accounts.json", "managed-account-conflict.json")
	names = append(names, "managed-category.json", "managed-category-snapshot.json", "managed-categories.json", "managed-category-conflict.json", "create-category-request.json", "edit-category-request.json", "category-version-request.json")
	sort.Strings(names)
	files, err := os.ReadDir(a)
	if err != nil {
		t.Fatal(err)
	}
	var actual []string
	for _, file := range files {
		actual = append(actual, file.Name())
	}
	if !reflect.DeepEqual(actual, names) {
		t.Fatalf("unexpected schema inventory: %v", actual)
	}
	for _, name := range names {
		first, err := os.ReadFile(filepath.Join(a, name))
		if err != nil {
			t.Fatal(err)
		}
		second, err := os.ReadFile(filepath.Join(b, name))
		if err != nil || string(first) != string(second) {
			t.Fatalf("non-deterministic %s: %v", name, err)
		}
	}
	data, err := os.ReadFile(filepath.Join(a, "registry.json"))
	if err != nil {
		t.Fatal(err)
	}
	var registry contractschema.Registry
	if err := json.Unmarshal(data, &registry); err != nil {
		t.Fatal(err)
	}
	want := contractschema.Registry{Version: 1, Entries: []contractschema.Descriptor{
		{Name: "managed-category", DTO: "ManagedCategoryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-category-snapshot", DTO: "ManagedCategorySnapshotResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-categories", DTO: "ManagedCategoriesResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-category-conflict", DTO: "ManagedCategoryConflictResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "create-category-request", DTO: "CreateCategoryRequest", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "edit-category-request", DTO: "EditCategoryRequest", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "category-version-request", DTO: "CategoryVersionRequest", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-account", DTO: "ManagedAccountResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-account-snapshot", DTO: "ManagedAccountSnapshotResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-accounts", DTO: "ManagedAccountsResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "managed-account-conflict", DTO: "ManagedAccountConflictResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "reconciliation-created", DTO: "ReconciliationCreatedResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "reconciliation-no-op", DTO: "ReconciliationNoOpResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-conflict", DTO: "TransactionConflictResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transfer-response", DTO: "TransferResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "csrf-response", DTO: "CSRFResponse", GoPackage: "finance-tracker/apps/api/internal/platform/httpapi"},
		{Name: "current-session", DTO: "CurrentSessionResponse", GoPackage: "finance-tracker/apps/api/internal/auth/adapter/http"},
		{Name: "error-response", DTO: "ErrorResponse", GoPackage: "finance-tracker/apps/api/internal/platform/httpapi"},
		{Name: "health-response", DTO: "HealthResponse", GoPackage: "finance-tracker/apps/api/internal/platform/httpapi"},
		{Name: "login-response", DTO: "LoginResponse", GoPackage: "finance-tracker/apps/api/internal/auth/adapter/http"},
		{Name: "readiness-error", DTO: "ErrorResponse", GoPackage: "finance-tracker/apps/api/internal/platform/httpapi"},
		{Name: "sign-up-availability", DTO: "SignUpAvailabilityResponse", GoPackage: "finance-tracker/apps/api/internal/auth/adapter/http"},
		{Name: "sign-up-response", DTO: "SignUpResponse", GoPackage: "finance-tracker/apps/api/internal/auth/adapter/http"},
		{Name: "account-summary", DTO: "AccountSummaryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "delete-transaction", DTO: "DeleteTransactionResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "expense-category", DTO: "ExpenseCategoryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "expense-response", DTO: "ExpenseResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "income-category", DTO: "IncomeCategoryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "income-response", DTO: "IncomeResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-detail", DTO: "TransactionDetailResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-filter-options", DTO: "TransactionFilterOptionsResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-form-preferences", DTO: "TransactionFormPreferencesResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-page", DTO: "TransactionPageResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-summary", DTO: "TransactionSummaryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
	}}
	sort.Slice(want.Entries, func(i, j int) bool { return want.Entries[i].Name < want.Entries[j].Name })
	if !reflect.DeepEqual(registry, want) {
		t.Fatalf("unexpected schema registry: %+v", registry)
	}
}
