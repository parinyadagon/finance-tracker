package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteSchemasDeterministicRegistry(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	if err := writeSchemas(a); err != nil {
		t.Fatal(err)
	}
	if err := writeSchemas(b); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"registry.json", "transaction-detail.json"} {
		first, err := os.ReadFile(filepath.Join(a, name))
		if err != nil {
			t.Fatal(err)
		}
		second, err := os.ReadFile(filepath.Join(b, name))
		if err != nil || string(first) != string(second) {
			t.Fatalf("non-deterministic %s: %v", name, err)
		}
	}
}
