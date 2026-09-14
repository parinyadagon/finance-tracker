package main

import (
	"context"
	"strings"
	"testing"
)

func TestRunRejectsUnsupportedCommandsBeforeConfiguration(t *testing.T) {
	for _, args := range [][]string{nil, {"down"}, {"up", "extra"}} {
		if err := run(context.Background(), args, func(string) string { return "VERY_SECRET" }); err == nil ||
			strings.Contains(err.Error(), "VERY_SECRET") {
			t.Fatal("unsupported command was accepted or exposed configuration")
		}
	}
}

func TestRunSanitizesInvalidMigrationConfiguration(t *testing.T) {
	err := run(context.Background(), []string{"up"}, func(key string) string {
		if key == "DATABASE_RUNTIME_ROLE" {
			return "finance_dev"
		}
		return "postgres://migrator:VERY_SECRET%xx@localhost/finance"
	})
	if err == nil || strings.Contains(err.Error(), "VERY_SECRET") {
		t.Fatal("migration configuration error exposed credentials")
	}
}
