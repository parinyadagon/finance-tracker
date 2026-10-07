package migrations_test

import (
	"context"
	"os"
	"strings"
	"testing"

	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	embedded "finance-tracker/apps/api/migrations"
	"github.com/pressly/goose/v3"
)

func TestTransactionListMigrationUpgradesVersionSixWithoutChangingLedger(t *testing.T) {
	migrator, runtime, _, cleanup := isolatedDatabases(t)
	defer cleanup()
	provider, err := goose.NewProvider(goose.DialectPostgres, migrator.DB, embedded.Files)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(context.Background(), 6); err != nil {
		t.Fatal(err)
	}
	var owner string
	if err := migrator.Get(&owner, `INSERT INTO users(username,email,email_normalized,password_hash) VALUES('history','history@example.com','history@example.com','$argon2id$test') RETURNING id::text`); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`INSERT INTO accounts(id,user_id,name,name_normalized,type,opening_balance_minor,tracking_start_date) VALUES('90000000-0000-0000-0000-000000000001',$1,'Cash','cash','cash',-100,'2026-09-28');`, owner); err != nil {
		t.Fatal(err)
	}
	if _, err := migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,note,occurred_at,version) VALUES('90000000-0000-0000-0000-000000000002',$1,'adjustment',123,'90000000-0000-0000-0000-000000000001','reason','2026-09-28T12:00:00Z',3)`, owner); err != nil {
		t.Fatal(err)
	}
	runner := platformmigrations.New(migrator.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))
	if n, err := runner.Up(context.Background()); err != nil || n != 2 {
		t.Fatalf("upgrade count=%d err=%v; want two index migrations", n, err)
	}
	if n, err := runner.Up(context.Background()); err != nil || n != 0 {
		t.Fatalf("repeat count=%d err=%v", n, err)
	}
	var intact bool
	if err := runtime.Get(&intact, `SELECT count(*)=1 AND bool_and(amount_minor=123 AND note='reason' AND version=3 AND deleted_at IS NULL) FROM transactions`); err != nil || !intact {
		t.Fatalf("intact=%v err=%v", intact, err)
	}
	for name, parts := range map[string][]string{
		"transactions_user_occurred_at_idx":      {"user_id, occurred_at DESC, id DESC", "deleted_at IS NULL"},
		"transactions_user_amount_idx":           {"user_id, amount_minor DESC, occurred_at DESC, id DESC", "deleted_at IS NULL"},
		"transactions_user_type_occurred_at_idx": {"user_id, type, occurred_at DESC, id DESC", "deleted_at IS NULL"},
	} {
		var definition string
		if err := migrator.Get(&definition, `SELECT indexdef FROM pg_indexes WHERE schemaname=current_schema() AND indexname=$1`, name); err != nil {
			t.Fatal(err)
		}
		for _, part := range parts {
			if !strings.Contains(definition, part) {
				t.Fatalf("index=%s missing=%s", definition, part)
			}
		}
	}
}
