package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSourceBoundaries(t *testing.T) {
	tests := []struct {
		name, path, code, rule string
	}{
		{"pure domain", "internal/ledger/domain/probe.go", `package domain; import "net/mail"; var _ = mail.ParseAddress`, ""},
		{"own domain", "internal/ledger/application/probe.go", `package application; import "finance-tracker/apps/api/internal/ledger/domain"; var _ = domain.Account{}`, ""},
		{"cross public application", "internal/ledger/application/probe.go", `package application; import "finance-tracker/apps/api/internal/auth/application"; var _ = application.Login{}`, ""},
		{"technical port alias", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ claim.Store; var _ = claim.ValidKey`, ""},
		{"shadowed package name", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ claim.Store; func local() { claim := struct{ Other int }{}; _ = claim.Other }`, ""},
		{"parameter shadows package", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ claim.Store; func local(claim struct{ Other int }) { _ = claim.Other }`, ""},
		{"closure shadows package", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ claim.Store; var local = func(claim struct{ Other int }) { _ = claim.Other }`, ""},
		{"named return shadows package", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ claim.Store; func local() (claim struct{ Other int }) { _ = claim.Other; return }`, ""},
		{"short declaration RHS is package", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; func local() { claim := claim.NewPostgresStore(); _ = claim }`, "technical-contract"},
		{"composition", "cmd/api/probe.go", `package main; import "finance-tracker/apps/api/internal/ledger/adapter/postgres"; var _ = postgres.New`, ""},
		{"exact fixture", "internal/platform/migrations/runner_integration_test.go", `package migrations_test; import "finance-tracker/apps/api/internal/ledger/adapter/postgres"; var _ = postgres.New`, ""},
		{"lifecycle HTTP fixture", "internal/ledger/adapter/postgres/transaction_lifecycle_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransactionLifecycle`, ""},
		{"lifecycle production sibling", "internal/ledger/adapter/postgres/transaction_delete_undo_repository.go", `package postgres; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransactionLifecycle`, "dependency"},
		{"lifecycle unrelated fixture", "internal/ledger/adapter/postgres/other_lifecycle_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransactionLifecycle`, "dependency"},
		{"Transfer HTTP fixture", "internal/ledger/adapter/postgres/transfer_repository_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransfer`, ""},
		{"Transfer HTTP token fixture", "internal/ledger/adapter/postgres/transfer_repository_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/token"; var _ = token.UndoGenerator{}`, ""},
		{"Transfer token fixture", "internal/ledger/adapter/postgres/transfer_repository_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/token"; var _ = token.UndoGenerator{}`, ""},
		{"Reconciliation HTTP fixture", "internal/ledger/adapter/postgres/reconciliation_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterReconciliation`, ""},
		{"Reconciliation token fixture", "internal/ledger/adapter/postgres/reconciliation_repository_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/token"; var _ = token.UndoGenerator{}`, ""},
		{"Reconciliation unrelated fixture", "internal/ledger/adapter/postgres/other_reconciliation_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterReconciliation`, "dependency"},
		{"Transfer production sibling", "internal/ledger/adapter/postgres/transfer_create_repository.go", `package postgres; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransfer`, "dependency"},
		{"Transfer unrelated HTTP fixture", "internal/ledger/adapter/postgres/other_transfer_http_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/http"; var _ = http.RegisterTransfer`, "dependency"},
		{"Transfer unrelated token fixture", "internal/ledger/adapter/postgres/other_transfer_integration_test.go", `package postgres_test; import "finance-tracker/apps/api/internal/ledger/adapter/token"; var _ = token.UndoGenerator{}`, "dependency"},
		{"platform migration data", "internal/platform/migrations/probe.go", `package migrations; import "finance-tracker/apps/api/migrations"; var _ = migrations.Files`, ""},
		{"excluded build tag", "internal/ledger/domain/probe_windows.go", "//go:build never_archcheck\n\npackage domain\nimport alias \"net/http\"\nvar _ = alias.Get", "dependency"},
		{"dot reverse", "internal/ledger/domain/probe.go", `package domain; import . "finance-tracker/apps/api/internal/ledger/application"; var _ = Foo`, "dependency"},
		{"foreign domain", "internal/ledger/application/probe.go", `package application; import "finance-tracker/apps/api/internal/auth/domain"; var _ = domain.Foo`, "dependency"},
		{"runtime I/O", "internal/ledger/domain/probe.go", `package domain; import "os"; var _ = os.Open`, "dependency"},
		{"unknown third party", "internal/ledger/application/probe.go", `package application; import "example.com/framework"; var _ = framework.New`, "dependency"},
		{"technical implementation alias", "internal/ledger/application/probe.go", `package application; import claim "finance-tracker/apps/api/internal/platform/idempotency"; var _ = claim.NewPostgresStore`, "technical-contract"},
		{"technical implementation dot", "internal/ledger/application/probe.go", `package application; import . "finance-tracker/apps/api/internal/platform/idempotency"; var _ = NewPostgresStore`, "technical-contract"},
		{"technical blank", "internal/ledger/application/probe.go", `package application; import _ "finance-tracker/apps/api/internal/platform/idempotency"`, "technical-contract"},
		{"platform reverse", "internal/platform/postgres/probe.go", `package postgres; import "finance-tracker/apps/api/internal/auth/application"; var _ = application.Foo`, "dependency"},
		{"fixture is not blanket", "internal/platform/migrations/other_integration_test.go", `package migrations_test; import "finance-tracker/apps/api/internal/ledger/adapter/postgres"; var _ = postgres.New`, "dependency"},
		{"fixture production sibling", "internal/platform/migrations/runner.go", `package migrations; import "finance-tracker/apps/api/internal/ledger/adapter/postgres"; var _ = postgres.New`, "dependency"},
		{"unknown layout", "internal/ledger/shared/probe.go", `package shared`, "source-layout"},
		{"syntax even excluded", "internal/ledger/domain/probe.go", "//go:build never_archcheck\n\npackage domain; func broken(", "parse"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			for _, directory := range []string{"cmd", "internal", "migrations"} {
				if err := os.Mkdir(filepath.Join(root, directory), 0700); err != nil {
					t.Fatal(err)
				}
			}
			filename := filepath.Join(root, filepath.FromSlash(test.path))
			if err := os.MkdirAll(filepath.Dir(filename), 0700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filename, []byte(test.code), 0600); err != nil {
				t.Fatal(err)
			}
			diagnostics, err := check(root)
			if err != nil {
				t.Fatal(err)
			}
			if test.rule == "" {
				if len(diagnostics) != 0 {
					t.Fatalf("valid dependency rejected: %+v", diagnostics)
				}
				return
			}
			if len(diagnostics) != 1 || diagnostics[0].rule != test.rule || diagnostics[0].path != test.path || diagnostics[0].line < 1 {
				t.Fatalf("want one %s diagnostic at %s, got %+v", test.rule, test.path, diagnostics)
			}
		})
	}
}

func TestRepositoryArchitecture(t *testing.T) {
	diagnostics, err := check(filepath.Join("..", ".."))
	if err != nil {
		t.Fatal(err)
	}
	if len(diagnostics) != 0 {
		t.Fatalf("repository violates architecture: %+v", diagnostics)
	}
}

func TestMissingSourceRootFails(t *testing.T) {
	_, err := check(t.TempDir())
	if err == nil || !strings.Contains(err.Error(), "cmd") {
		t.Fatalf("missing source tree did not fail: %v", err)
	}
}
