package migrations_test

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"time"

	platformmigrations "finance-tracker/apps/api/internal/platform/migrations"
	embedded "finance-tracker/apps/api/migrations"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jmoiron/sqlx"
	"github.com/pressly/goose/v3"
)

const (
	incomeAccount   = "50000000-0000-0000-0000-000000000001"
	secondAccount   = "50000000-0000-0000-0000-000000000002"
	foreignAccount  = "50000000-0000-0000-0000-000000000003"
	incomeCategory  = "60000000-0000-0000-0000-000000000001"
	expenseCategory = "60000000-0000-0000-0000-000000000002"
	foreignCategory = "60000000-0000-0000-0000-000000000003"
)

type incomeSchemaFixture struct {
	db, runtime  *sqlx.DB
	owner, other string
}

func TestTransactionMigrationRejectsInvalidIncome(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	for _, test := range []struct {
		name                                string
		amount                              int64
		source, destination, category, note any
		version                             int
		code                                string
	}{
		{"zero amount", 0, nil, incomeAccount, incomeCategory, nil, 1, "23514"},
		{"negative amount", -1, nil, incomeAccount, incomeCategory, nil, 1, "23514"},
		{"too large", 100000000000000, nil, incomeAccount, incomeCategory, nil, 1, "23514"},
		{"source present", 1, secondAccount, incomeAccount, incomeCategory, nil, 1, "23514"},
		{"missing destination", 1, nil, nil, incomeCategory, nil, 1, "23514"},
		{"missing category", 1, nil, incomeAccount, nil, nil, 1, "23514"},
		{"foreign account", 1, nil, foreignAccount, incomeCategory, nil, 1, "23503"},
		{"foreign category", 1, nil, incomeAccount, foreignCategory, nil, 1, "23503"},
		{"expense category", 1, nil, incomeAccount, expenseCategory, nil, 1, "23503"},
		{"missing account", 1, nil, "50000000-0000-0000-0000-000000000099", incomeCategory, nil, 1, "23503"},
		{"long note", 1, nil, incomeAccount, incomeCategory, strings.Repeat("ก", 501), 1, "23514"},
		{"blank note", 1, nil, incomeAccount, incomeCategory, " \t\n", 1, "23514"},
		{"zero version", 1, nil, incomeAccount, incomeCategory, nil, 0, "23514"},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := f.db.Exec(insertIncome, f.owner, "income", test.amount, test.source, test.destination, test.category, test.note, test.version)
			assertSQLState(t, err, test.code)
		})
	}
	var count int
	if err := f.db.Get(&count, `SELECT count(*) FROM transactions`); err != nil || count != 0 {
		t.Fatalf("invalid mutations persisted: %d, %v", count, err)
	}
}

func assertSQLState(t *testing.T, err error, want string) {
	t.Helper()
	var pgError *pgconn.PgError
	if !errors.As(err, &pgError) || pgError.Code != want {
		t.Fatalf("SQL error = %v; want SQLSTATE %s", err, want)
	}
}

func TestIdempotencyMigrationStoresReplayAndScopesKeys(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	insert := `INSERT INTO idempotency_records
		(user_id, operation, idempotency_key, request_hash, resource_id, response_metadata, expires_at)
		VALUES ($1, $2, 'intent-0123456789', decode(repeat('aa',32), 'hex'),
		'70000000-0000-0000-0000-000000000001', '{"status":201}', now() + interval '24 hours')`
	if _, err := f.db.Exec(insert, f.owner, "create_income"); err != nil {
		t.Fatalf("replay record: %v", err)
	}
	_, err := f.db.Exec(insert, f.owner, "create_income")
	assertSQLState(t, err, "23505")
	if _, err := f.db.Exec(insert, f.other, "create_income"); err != nil {
		t.Fatalf("different user scope: %v", err)
	}
	if _, err := f.db.Exec(insert, f.owner, "create_expense"); err != nil {
		t.Fatalf("different operation scope: %v", err)
	}
	var metadata string
	if err := f.db.Get(&metadata, `SELECT response_metadata->>'status' FROM idempotency_records WHERE user_id=$1 AND operation='create_income'`, f.owner); err != nil || metadata != "201" {
		t.Fatalf("replay metadata = %s, %v", metadata, err)
	}
}

func TestIdempotencyMigrationRejectsInvalidRecords(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	for _, test := range []struct{ name, key, hash, metadata, expiry, code string }{
		{"short key", "short", strings.Repeat("aa", 32), "{}", "24 hours", "23514"},
		{"long key", strings.Repeat("a", 129), strings.Repeat("aa", 32), "{}", "24 hours", "22001"},
		{"invalid character", "intent invalid-key", strings.Repeat("aa", 32), "{}", "24 hours", "23514"},
		{"short hash", "intent-0123456789", strings.Repeat("aa", 31), "{}", "24 hours", "23514"},
		{"nonobject metadata", "intent-0123456789", strings.Repeat("aa", 32), "[]", "24 hours", "23514"},
		{"short retention", "intent-0123456789", strings.Repeat("aa", 32), "{}", "23 hours", "23514"},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := f.db.Exec(`INSERT INTO idempotency_records
				(user_id, operation, idempotency_key, request_hash, response_metadata, expires_at)
				VALUES ($1, 'create_income', $2, decode($3,'hex'), $4::jsonb, now() + $5::interval)`, f.owner, test.key, test.hash, test.metadata, test.expiry)
			assertSQLState(t, err, test.code)
		})
	}
}

func TestIncomeFoundationRuntimePrivileges(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	role := os.Getenv("TEST_DATABASE_RUNTIME_ROLE")
	for _, test := range []struct {
		table, privilege string
		want             bool
	}{
		{"transactions", "SELECT", true}, {"transactions", "INSERT", true},
		{"transactions", "UPDATE", false}, {"transactions", "DELETE", true},
		{"idempotency_records", "SELECT", true}, {"idempotency_records", "INSERT", true},
		{"idempotency_records", "UPDATE", true}, {"idempotency_records", "DELETE", false},
	} {
		t.Run(test.table+" "+test.privilege, func(t *testing.T) {
			var got bool
			if err := f.db.Get(&got, `SELECT has_table_privilege($1, current_schema() || '.' || $2, $3)`, role, test.table, test.privilege); err != nil || got != test.want {
				t.Fatalf("privilege = %v, %v; want %v", got, err, test.want)
			}
		})
	}
	var canMark, canRename bool
	if err := f.db.Get(&canMark, `SELECT has_column_privilege($1, current_schema() || '.categories','first_used_at','UPDATE')`, role); err != nil || !canMark {
		t.Fatalf("category usage marker grant = %v, %v", canMark, err)
	}
	if err := f.db.Get(&canRename, `SELECT has_column_privilege($1, current_schema() || '.categories','name','UPDATE')`, role); err != nil || canRename {
		t.Fatalf("unexpected category rename grant = %v, %v", canRename, err)
	}
	if _, err := f.runtime.Exec(insertIncome, f.owner, "income", 1, nil, incomeAccount, incomeCategory, nil, 1); err != nil {
		t.Fatalf("runtime create: %v", err)
	}
	tx, err := f.runtime.Beginx()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`SELECT id FROM categories WHERE id=$1 FOR UPDATE`, incomeCategory); err != nil {
		t.Fatalf("category lock: %v", err)
	}
	if _, err := tx.Exec(`UPDATE categories SET first_used_at=now() WHERE id=$1`, incomeCategory); err != nil {
		t.Fatalf("usage marker: %v", err)
	}
	_, err = f.runtime.Exec(`DELETE FROM transactions WHERE user_id=$1`, f.owner)
	if err != nil {
		t.Fatalf("runtime cleanup delete: %v", err)
	}
}

func newIncomeSchemaFixture(t *testing.T) incomeSchemaFixture {
	t.Helper()
	db, runtime, _, cleanup := isolatedDatabases(t)
	t.Cleanup(cleanup)
	if _, err := platformmigrations.New(db.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE")).Up(context.Background()); err != nil {
		t.Fatal(err)
	}
	f := incomeSchemaFixture{db: db, runtime: runtime}
	for i, target := range []*string{&f.owner, &f.other} {
		if err := db.Get(target, `INSERT INTO users (username, email, email_normalized, password_hash)
			VALUES ($1, $2, $2, 'hash') RETURNING id`, []string{"income_owner", "income_other"}[i], []string{"owner@example.com", "other@example.com"}[i]); err != nil {
			t.Fatal(err)
		}
	}
	for i, id := range []string{incomeAccount, secondAccount, foreignAccount} {
		owner := f.owner
		if i == 2 {
			owner = f.other
		}
		if _, err := db.Exec(`INSERT INTO accounts (id, user_id, name, name_normalized, type, opening_balance_minor, tracking_start_date)
			VALUES ($1, $2, $3, $3, 'cash', -100, '2026-09-28')`, id, owner, id); err != nil {
			t.Fatal(err)
		}
	}
	for i, id := range []string{incomeCategory, expenseCategory, foreignCategory} {
		owner, categoryType := f.owner, "income"
		if i == 1 {
			categoryType = "expense"
		}
		if i == 2 {
			owner = f.other
		}
		if _, err := db.Exec(`INSERT INTO categories (id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES ($1, $2, $3, $4, $4, '#737373', 'circle', false)`, id, owner, categoryType, id); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

const insertIncome = `INSERT INTO transactions
	(id, user_id, type, amount_minor, source_account_id, destination_account_id, category_id, note, occurred_at, version)
	VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, '2026-09-28T10:00:00+07:00', $8)`

func TestTransactionMigrationStoresIncome(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	if _, err := f.db.Exec(insertIncome, f.owner, "income", int64(99999999999999), nil, incomeAccount, incomeCategory, "เงินเดือน", 1); err != nil {
		t.Fatalf("valid Income insert: %v", err)
	}
	var got struct {
		Amount   int64     `db:"amount_minor"`
		Note     string    `db:"note"`
		Occurred time.Time `db:"occurred_at"`
		Version  int       `db:"version"`
	}
	if err := f.db.Get(&got, `SELECT amount_minor, note, occurred_at, version FROM transactions WHERE user_id = $1`, f.owner); err != nil {
		t.Fatal(err)
	}
	if got.Amount != 99999999999999 || got.Note != "เงินเดือน" || got.Version != 1 || !got.Occurred.Equal(time.Date(2026, 9, 28, 3, 0, 0, 0, time.UTC)) {
		t.Fatalf("Income round trip = %#v", got)
	}
}

func TestIncomeMigrationsUpgradeVersionFourWithoutChangingLedgerData(t *testing.T) {
	db, runtime, _, cleanup := isolatedDatabases(t)
	defer cleanup()
	provider, err := goose.NewProvider(goose.DialectPostgres, db.DB, embedded.Files)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(context.Background(), 4); err != nil {
		t.Fatal(err)
	}
	var owner string
	if err := db.Get(&owner, `INSERT INTO users(username,email,email_normalized,password_hash)
		VALUES('legacy_income','legacy@example.com','legacy@example.com','hash') RETURNING id`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO accounts(id,user_id,name,name_normalized,type,opening_balance_minor,tracking_start_date,version)
		VALUES($1,$2,'เดิม','เดิม','cash',-125075,'2026-09-28',7)`, incomeAccount, owner); err != nil {
		t.Fatal(err)
	}
	runner := platformmigrations.New(db.DB, os.Getenv("TEST_DATABASE_RUNTIME_ROLE"))
	if n, err := runner.Up(context.Background()); err != nil || n != int(embedded.LatestVersion)-4 {
		t.Fatalf("upgrade = %d,%v; want %d", n, err, embedded.LatestVersion-4)
	}
	if n, err := runner.Up(context.Background()); err != nil || n != 0 {
		t.Fatalf("repeat = %d,%v; want 0", n, err)
	}
	var balance int64
	if err := runtime.Get(&balance, `SELECT opening_balance_minor FROM accounts WHERE id=$1 AND user_id=$2 AND version=7 AND first_used_at IS NULL AND tracking_start_date='2026-09-28'`, incomeAccount, owner); err != nil || balance != -125075 {
		t.Fatalf("preserved account = %d,%v", balance, err)
	}
}

func TestTransactionMigrationEnforcesOtherShapesAndUndoMetadata(t *testing.T) {
	f := newIncomeSchemaFixture(t)
	for _, test := range []struct {
		name, typ                           string
		source, destination, category, note any
		valid                               bool
		code                                string
	}{
		{"expense", "expense", incomeAccount, nil, expenseCategory, nil, true, ""},
		{"transfer", "transfer", incomeAccount, secondAccount, nil, nil, true, ""},
		{"positive adjustment", "adjustment", nil, incomeAccount, nil, "ปรับยอด", true, ""},
		{"negative adjustment", "adjustment", incomeAccount, nil, nil, "ปรับยอด", true, ""},
		{"unknown type", "unknown", nil, incomeAccount, nil, nil, false, "23514"},
		{"transfer same account", "transfer", incomeAccount, incomeAccount, nil, nil, false, "23514"},
		{"transfer category", "transfer", incomeAccount, secondAccount, incomeCategory, nil, false, "23514"},
		{"foreign source", "transfer", foreignAccount, incomeAccount, nil, nil, false, "23503"},
		{"adjustment no note", "adjustment", nil, incomeAccount, nil, nil, false, "23514"},
		{"adjustment both accounts", "adjustment", incomeAccount, secondAccount, nil, "ปรับยอด", false, "23514"},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := f.db.Exec(insertIncome, f.owner, test.typ, 1, test.source, test.destination, test.category, test.note, 1)
			if test.valid {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			assertSQLState(t, err, test.code)
		})
	}
	for _, metadata := range []string{
		`now(), NULL, NULL`,
		`NULL, now()+interval '10 seconds', decode(repeat('aa',32),'hex')`,
		`now(), now()-interval '1 second', decode(repeat('aa',32),'hex')`,
		`now(), now()+interval '10 seconds', decode(repeat('aa',31),'hex')`,
	} {
		_, err := f.db.Exec(`UPDATE transactions SET (deleted_at,undo_expires_at,undo_token_hash)=(` + metadata + `)`)
		assertSQLState(t, err, "23514")
	}
	if _, err := f.db.Exec(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('aa',32),'hex')`); err != nil {
		t.Fatalf("valid Undo metadata: %v", err)
	}
	// Ownership references retain accounts/categories while ledger history exists.
	_, err := f.db.Exec(`DELETE FROM accounts WHERE id=$1`, incomeAccount)
	assertSQLState(t, err, "23001")
	_, err = f.db.Exec(`DELETE FROM categories WHERE id=$1`, expenseCategory)
	assertSQLState(t, err, "23001")
}
