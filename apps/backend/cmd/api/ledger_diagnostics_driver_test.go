package main

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"finance-tracker/apps/api/internal/platform/idempotency"
	"github.com/jmoiron/sqlx"
)

var fix07SyntheticCause = errors.New("SYNTHETIC_DRIVER_SECRET")

type fix07ResultDriver struct{}
type fix07ResultConnection struct{ mode string }
type fix07Result struct{ mode string }
type fix07Rows struct{}
type fix07DriverTransaction struct{}

func init() { sql.Register("fix07-result-seams", fix07ResultDriver{}) }
func (fix07ResultDriver) Open(mode string) (driver.Conn, error) {
	return &fix07ResultConnection{mode}, nil
}
func (*fix07ResultConnection) Prepare(string) (driver.Stmt, error) {
	return nil, errors.New("unexpected prepare")
}
func (*fix07ResultConnection) Close() error              { return nil }
func (*fix07ResultConnection) Begin() (driver.Tx, error) { return fix07DriverTransaction{}, nil }
func (*fix07ResultConnection) BeginTx(context.Context, driver.TxOptions) (driver.Tx, error) {
	return fix07DriverTransaction{}, nil
}
func (fix07DriverTransaction) Commit() error   { return nil }
func (fix07DriverTransaction) Rollback() error { return nil }
func (c *fix07ResultConnection) ExecContext(context.Context, string, []driver.NamedValue) (driver.Result, error) {
	return fix07Result{c.mode}, nil
}
func (*fix07ResultConnection) QueryContext(context.Context, string, []driver.NamedValue) (driver.Rows, error) {
	return fix07Rows{}, nil
}
func (fix07Result) LastInsertId() (int64, error) { return 0, nil }
func (r fix07Result) RowsAffected() (int64, error) {
	if r.mode == "affected-error" {
		return 0, fix07SyntheticCause
	}
	return 0, nil
}
func (fix07Rows) Columns() []string         { return []string{"unused"} }
func (fix07Rows) Next([]driver.Value) error { return io.EOF }
func (fix07Rows) Close() error              { return fix07SyntheticCause }

// These driver-only seams cannot be induced through pgx's fixed RowsAffected result or a completed readiness SELECT.
func TestFIX07SyntheticRowsAffectedAndCloseSeams(t *testing.T) {
	for _, mode := range []string{"affected-error", "zero-count"} {
		t.Run(mode, func(t *testing.T) {
			db, err := sql.Open("fix07-result-seams", mode)
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			repo := ledgerpostgres.NewRepository(sqlx.NewDb(db, "fix07-result-seams"))
			ctx := context.Background()
			for _, test := range []struct {
				name, operation, invariant string
				run                        func() error
			}{
				{"idempotency", "idempotency.complete_rows_affected", "idempotency.complete_invariant", func() error {
					return idempotency.NewPostgresStore(db).Complete(ctx, idempotency.Request{}, idempotency.Record{Metadata: []byte(`{"finalized":true}`)})
				}},
				{"account", "ledger.account_update_rows_affected", "ledger.account_update_invariant", func() error {
					return repo.WithinTransaction(ctx, func(tx application.AccountTransaction) error { return tx.UpdateAccount(ctx, domain.FinancialAccount{}) })
				}},
				{"edit", "ledger.transaction_edit_rows_affected", "", func() error {
					return repo.WithinTransactionEdit(ctx, func(tx application.TransactionEditTransaction) error {
						changed, err := tx.UpdateTransaction(ctx, domain.Transaction{})
						if changed {
							t.Fatal("zero count edit became success")
						}
						return err
					})
				}},
				{"delete", "ledger.transaction_delete_rows_affected", "", func() error {
					return repo.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
						changed, err := tx.DeleteTransaction(ctx, "", "", 1, domain.TransactionLifecycle{})
						if changed {
							t.Fatal("zero count delete became success")
						}
						return err
					})
				}},
				{"restore", "ledger.transaction_restore_rows_affected", "", func() error {
					return repo.WithinTransactionLifecycle(ctx, func(tx application.TransactionLifecycleTransaction) error {
						changed, err := tx.RestoreTransaction(ctx, "", "", 1, [32]byte{}, domain.TransactionLifecycle{})
						if changed {
							t.Fatal("zero count restore became success")
						}
						return err
					})
				}},
				{"cleanup", "ledger.transaction_cleanup_rows_affected", "", func() error {
					count, err := repo.CleanupExpiredTransactions(ctx, 500)
					if count != 0 {
						t.Fatal("cleanup count changed")
					}
					return err
				}},
			} {
				t.Run(test.name, func(t *testing.T) {
					err := test.run()
					operation, category := test.operation, "database"
					if mode == "zero-count" {
						if test.invariant == "" {
							if err != nil {
								t.Fatal("zero count changed business outcome")
							}
							return
						}
						operation, category = test.invariant, "internal"
						if errors.Unwrap(err) != nil {
							t.Fatal("invariant invented a driver cause")
						}
					} else if !errors.Is(err, fix07SyntheticCause) {
						t.Fatal("RowsAffected cause lost")
					}
					value := diagnostics.Inspect(err, diagnostics.Unknown).LogValue()
					fields := value.Group()
					if len(fields) != 2 || fields[0].Value.String() != operation || fields[1].Value.String() != category {
						t.Fatalf("synthetic seam diagnostic = %v", fields)
					}
				})
			}
		})
	}
	for _, name := range []string{"ledger", "idempotency"} {
		t.Run(name+" close", func(t *testing.T) {
			db, err := sql.Open("fix07-result-seams", "close-error")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var got error
			operation := "ledger.schema_close"
			if name == "ledger" {
				got = ledgerpostgres.NewSchemaChecker(db).CheckSchema(context.Background())
			} else {
				got = idempotency.NewSchemaChecker(db).CheckSchema(context.Background())
				operation = "idempotency.schema_close"
			}
			if !errors.Is(got, fix07SyntheticCause) {
				t.Fatal("Rows.Close cause lost")
			}
			fields := diagnostics.Inspect(got, diagnostics.Unknown).LogValue().Group()
			if len(fields) != 2 || fields[0].Value.String() != operation || fields[1].Value.String() != "database" {
				t.Fatal("close seam diagnostic changed")
			}
		})
	}
}
