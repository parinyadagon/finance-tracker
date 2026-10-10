package main

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"testing"

	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/postgres"
)

func TestFIX06MigrationFailureOutputUsesSafeDiagnostics(t *testing.T) {
	err := run(context.Background(), []string{"up"}, func(key string) string {
		switch key {
		case "DATABASE_RUNTIME_ROLE":
			return "finance_fix06"
		case "MIGRATION_DATABASE_URL":
			return "postgres://user:PASSWORD_SECRET@127.0.0.1:1/finance?sslmode=disable"
		}
		return ""
	})
	if err == nil {
		t.Fatal("unavailable database succeeded")
	}
	var output bytes.Buffer
	writeFailure(&output, err)
	if strings.Contains(output.String(), "SECRET") || !strings.Contains(output.String(), `"msg":"migration_failed"`) || !strings.Contains(output.String(), `"category":"database_connection"`) || !strings.Contains(output.String(), `"operation":"migration.acquire_migration_connection"`) {
		t.Fatalf("migration output = %s", output.String())
	}
	_, err = postgres.Open("postgres://user:PASSWORD_SECRET%xx@localhost/finance")
	if err == nil || !strings.Contains(fmt.Sprint(diagnostics.Inspect(err, diagnostics.MigrateCommand)), "postgres.parse_config: configuration") || strings.Contains(fmt.Sprintf("%#v", err), "SECRET") {
		t.Fatal("config diagnostics failed")
	}
}
