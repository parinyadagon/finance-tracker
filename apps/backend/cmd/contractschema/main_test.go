package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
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
	names := []string{"account-summary.json", "registry.json", "transaction-detail.json"}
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
		{Name: "account-summary", DTO: "AccountSummaryResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
		{Name: "transaction-detail", DTO: "TransactionDetailResponse", GoPackage: "finance-tracker/apps/api/internal/ledger/adapter/http"},
	}}
	if !reflect.DeepEqual(registry, want) {
		t.Fatalf("unexpected schema registry: %+v", registry)
	}
}
