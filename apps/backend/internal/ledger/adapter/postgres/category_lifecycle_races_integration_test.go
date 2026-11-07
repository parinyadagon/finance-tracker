package postgres_test

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
)

func categoryFinancial(f categoryFixture, kind, target, id string, version int32) func() error {
	return func() error {
		ctx := context.Background()
		if id != "" {
			i := application.UpdateTransactionInput{Type: kind, CategoryID: target, AmountMinor: 100, OccurredAt: f.now, Version: version}
			if kind == "income" {
				i.DestinationAccountID = f.input.DestinationAccountID
			} else {
				i.SourceAccountID = f.input.DestinationAccountID
			}
			_, e := application.NewTransactionEditService(f.repo, f.repo, func() time.Time { return f.now }).UpdateTransaction(ctx, f.owner, id, i)
			return e
		}
		if kind == "income" {
			i := f.input
			i.CategoryID = target
			_, e := f.service.CreateIncome(ctx, f.owner, "category-race-0123456789", i)
			return e
		}
		_, e := application.NewExpenseService(f.repo, func() time.Time { return f.now }).CreateExpense(ctx, f.owner, "category-race-0123456789", application.CreateExpenseInput{SourceAccountID: f.input.DestinationAccountID, CategoryID: target, AmountMinor: 100, OccurredAt: f.now})
		return e
	}
}
func receiveCategory(t *testing.T, ch <-chan error) error {
	t.Helper()
	select {
	case e := <-ch:
		return e
	case <-time.After(10 * time.Second):
		t.Fatal("category race did not finish")
		return nil
	}
}
func TestCategoryLifecycleFinancialAdmissionRaceMatrix(t *testing.T) {
	for _, kind := range []string{"income", "expense"} {
		for _, move := range []bool{false, true} {
			for _, action := range []string{"archive", "delete"} {
				for _, financialFirst := range []bool{false, true} {
					t.Run(fmt.Sprintf("%s/move-%t/%s/financial-first-%t", kind, move, action, financialFirst), func(t *testing.T) {
						f := newCategoryFixture(t)
						ctx := incomeContext(t)
						target := f.create(t, kind, "Race target")
						var id string
						if move {
							source := f.create(t, kind, "Source")
							if e := categoryFinancial(f, kind, source.ID, "", 0)(); e != nil {
								t.Fatal(e)
							}
							if e := f.migrator.Get(&id, `SELECT id::text FROM transactions WHERE user_id=$1`, f.owner); e != nil {
								t.Fatal(e)
							}
							if _, e := f.migrator.Exec(`DELETE FROM idempotency_records WHERE user_id=$1`, f.owner); e != nil {
								t.Fatal(e)
							}
						}
						financialBefore := categoryFinancialSnapshot(t, f)
						unrelatedBefore := categoryUnrelatedSnapshot(t, f, target.ID)
						accountBefore := categoryAccountImmutableSnapshot(t, f)
						financial := categoryFinancial(f, kind, target.ID, id, 1)
						lifecycle := func(s *application.CategoryLifecycleService) error {
							if action == "delete" {
								return s.DeleteCategory(ctx, f.owner, target.ID, 1)
							}
							_, e := s.ArchiveCategory(ctx, f.owner, target.ID, 1)
							return e
						}
						locked, release := make(chan struct{}), make(chan struct{})
						released := false
						defer func() {
							if !released {
								close(release)
							}
						}()
						financialResult, lifecycleResult := make(chan error, 1), make(chan error, 1)
						if financialFirst {
							if move {
								s := application.NewTransactionEditService(&categoryEditBarrier{f.repo, locked, release}, f.repo, func() time.Time { return f.now })
								i := application.UpdateTransactionInput{Type: kind, CategoryID: target.ID, AmountMinor: 100, OccurredAt: f.now, Version: 1}
								if kind == "income" {
									i.DestinationAccountID = f.input.DestinationAccountID
								} else {
									i.SourceAccountID = f.input.DestinationAccountID
								}
								go func() { _, e := s.UpdateTransaction(ctx, f.owner, id, i); financialResult <- e }()
							} else if kind == "income" {
								s := application.NewIncomeService(&observedIncomeUOW{base: f.repo, afterComplete: func() error {
									close(locked)
									select {
									case <-release:
										return nil
									case <-ctx.Done():
										return ctx.Err()
									}
								}}, func() time.Time { return f.now })
								i := f.input
								i.CategoryID = target.ID
								go func() { _, e := s.CreateIncome(ctx, f.owner, "category-race-0123456789", i); financialResult <- e }()
							} else {
								s := application.NewExpenseService(&observedExpenseUOW{base: f.repo, afterComplete: func() error {
									close(locked)
									select {
									case <-release:
										return nil
									case <-ctx.Done():
										return ctx.Err()
									}
								}}, func() time.Time { return f.now })
								i := application.CreateExpenseInput{SourceAccountID: f.input.DestinationAccountID, CategoryID: target.ID, AmountMinor: 100, OccurredAt: f.now}
								go func() { _, e := s.CreateExpense(ctx, f.owner, "category-race-0123456789", i); financialResult <- e }()
							}
							select {
							case <-locked:
							case <-ctx.Done():
								t.Fatal(ctx.Err())
							}
							go func() { lifecycleResult <- lifecycle(f.lifecycle) }()
							waitForIncomeLock(t, f.migrator, "categories")
						} else {
							s := application.NewCategoryLifecycleService(&categoryInterceptStore{Repository: f.repo, locked: func(domain.Category) error {
								close(locked)
								select {
								case <-release:
									return nil
								case <-ctx.Done():
									return ctx.Err()
								}
							}})
							go func() { lifecycleResult <- lifecycle(s) }()
							select {
							case <-locked:
							case <-ctx.Done():
								t.Fatal(ctx.Err())
							}
							go func() { financialResult <- financial() }()
							waitForIncomeLock(t, f.migrator, "categories")
						}
						close(release)
						released = true
						fe, le := receiveCategory(t, financialResult), receiveCategory(t, lifecycleResult)
						if financialFirst {
							if fe != nil {
								t.Fatal("financial winner", fe)
							}
							if action == "delete" {
								assertLifecycleField(t, le, "categoryId", "used")
							} else if le != nil {
								t.Fatal(le)
							}
						} else {
							if le != nil {
								t.Fatal("lifecycle winner", le)
							}
							if move {
								assertLifecycleField(t, fe, "categoryId", "invalid")
							} else if !errors.Is(fe, application.ErrCategoryNotFound) {
								t.Fatal("financial create admission must return category not found, not deadlock/timeout/storage failure", fe)
							}
						}
						var count int
						if e := f.migrator.Get(&count, `SELECT count(*) FROM transactions WHERE user_id=$1 AND category_id=$2`, f.owner, target.ID); e != nil {
							t.Fatal(e)
						}
						expected := 0
						if financialFirst {
							expected = 1
						}
						if count != expected {
							t.Fatalf("references=%d want=%d", count, expected)
						}
						if unrelatedBefore != categoryUnrelatedSnapshot(t, f, target.ID) {
							t.Fatal("race changed unrelated category rows/markers")
						}
						if accountBefore != categoryAccountImmutableSnapshot(t, f) {
							t.Fatal("race changed immutable account fields")
						}
						if action == "delete" && !financialFirst {
							if _, err := f.lifecycle.ReadManagedCategory(ctx, f.owner, target.ID); !errors.Is(err, application.ErrCategoryNotFound) {
								t.Fatal("winning Delete retained target", err)
							}
						} else {
							c := f.read(t, target.ID)
							expectedVersion := int32(1)
							if action == "archive" {
								expectedVersion = 2
							}
							if c.Version != expectedVersion || c.Archived != (action == "archive") || c.HasBeenUsed != financialFirst {
								t.Fatal("target differs from serial result", c)
							}
						}
						if financialFirst {
							categoryAssertFinancialWinner(t, f, kind, target.ID, move)
						}
						if !financialFirst && financialBefore != categoryFinancialSnapshot(t, f) {
							t.Fatal("rejected financial writer changed transaction, account/usage marker or idempotency claim")
						}
						categoryNoDangling(t, f)
						if !financialFirst && move {
							var v int32
							if e := f.migrator.Get(&v, `SELECT version FROM transactions WHERE id=$1`, id); e != nil || v != 1 {
								t.Fatal("failed move changed transaction", v, e)
							}
						}
					})
				}
			}
		}
	}
}

type categoryEditBarrier struct {
	application.TransactionEditUnitOfWork
	locked  chan struct{}
	release chan struct{}
}

func (s *categoryEditBarrier) WithinTransactionEdit(ctx context.Context, fn func(application.TransactionEditTransaction) error) error {
	return s.TransactionEditUnitOfWork.WithinTransactionEdit(ctx, func(tx application.TransactionEditTransaction) error {
		if e := fn(tx); e != nil {
			return e
		}
		close(s.locked)
		select {
		case <-s.release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	})
}
func TestCategoryLifecyclePermanentUsageAndRetainedReferenceFallback(t *testing.T) {
	for _, kind := range []string{"income", "expense"} {
		t.Run(kind, func(t *testing.T) {
			f := newCategoryFixture(t)
			ctx := incomeContext(t)
			used := f.create(t, kind, "Used")
			replacement := f.create(t, kind, "Replacement")
			if e := categoryFinancial(f, kind, used.ID, "", 0)(); e != nil {
				t.Fatal(e)
			}
			markers := map[string]time.Time{}
			assertMarkers := func(stage string) {
				t.Helper()
				for id, marker := range markers {
					var exact bool
					if err := f.migrator.Get(&exact, `SELECT first_used_at=$2 FROM categories WHERE id=$1`, id, marker); err != nil || !exact {
						t.Fatalf("%s changed permanent first_used_at: %v", stage, err)
					}
				}
			}
			var marker time.Time
			if e := f.migrator.Get(&marker, `SELECT first_used_at FROM categories WHERE id=$1`, used.ID); e != nil {
				t.Fatal(e)
			}
			markers[used.ID] = marker
			var id string
			if e := f.migrator.Get(&id, `SELECT id::text FROM transactions WHERE user_id=$1`, f.owner); e != nil {
				t.Fatal(e)
			}
			edited, e := f.lifecycle.EditCategory(ctx, f.owner, used.ID, 1, "Used renamed", "#2563EB", "house")
			if e != nil || edited.Version != 2 || !edited.HasBeenUsed {
				t.Fatal("used metadata", edited, e)
			}
			financialBefore := categoryFinancialSnapshot(t, f)
			a, e := f.lifecycle.ArchiveCategory(ctx, f.owner, used.ID, 2)
			if e != nil || !a.HasBeenUsed {
				t.Fatal(a, e)
			}
			if financialBefore != categoryFinancialSnapshot(t, f) {
				t.Fatal("Archive changed financial history or balances")
			}
			if e := categoryFinancial(f, kind, used.ID, id, 1)(); e != nil {
				t.Fatal("retain historical archived ref", e)
			}
			if e := categoryFinancial(f, kind, replacement.ID, id, 2)(); e != nil {
				t.Fatal("reference move", e)
			}
			if e := f.migrator.Get(&marker, `SELECT first_used_at FROM categories WHERE id=$1`, replacement.ID); e != nil {
				t.Fatal(e)
			}
			markers[replacement.ID] = marker
			assertMarkers("move")
			assertLifecycleField(t, f.lifecycle.DeleteCategory(ctx, f.owner, used.ID, 3), "categoryId", "used")
			life := lifecycleService(editFixture{incomeFixture: f.incomeFixture})
			d, e := life.DeleteTransaction(ctx, f.owner, id, 3)
			if e != nil {
				t.Fatal(e)
			}
			assertLifecycleField(t, f.lifecycle.DeleteCategory(ctx, f.owner, replacement.ID, 1), "categoryId", "used")
			assertMarkers("soft delete")
			if _, e := life.UndoTransaction(ctx, f.owner, d.UndoToken); e != nil {
				t.Fatal("undo", e)
			}
			assertMarkers("undo")
			var clock time.Time
			if e := f.migrator.Get(&clock, `SELECT clock_timestamp()`); e != nil {
				t.Fatal(e)
			}
			if _, e := application.NewTransactionLifecycleService(freshLifecycleDeleteClock{f.repo, clock.Add(-11 * time.Second)}, reconciliationTestTokens{}).DeleteTransaction(ctx, f.owner, id, 5); e != nil {
				t.Fatal("real expired delete", e)
			}
			assertMarkers("expired delete")
			if count, e := f.repo.CleanupExpiredTransactions(ctx, 10); e != nil || count != 1 {
				t.Fatal("real cleanup", count, e)
			}
			assertMarkers("physical cleanup")
			var remaining int
			if e := f.migrator.Get(&remaining, `SELECT count(*) FROM transactions WHERE id=$1`, id); e != nil || remaining != 0 {
				t.Fatal("cleanup retained transaction", remaining, e)
			}
			for _, c := range []application.ManagedCategory{used, replacement} {
				current := f.read(t, c.ID)
				if !current.HasBeenUsed {
					t.Fatal("marker lost")
				}
				assertLifecycleField(t, f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, current.Version), "categoryId", "used")
			}
			legacy := f.create(t, kind, "Legacy retained")
			if _, e := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,occurred_at,deleted_at,undo_expires_at,undo_token_hash) VALUES(gen_random_uuid(),$1,$2,100,CASE WHEN $2='expense' THEN $3::uuid END,CASE WHEN $2='income' THEN $3::uuid END,$4,now(),now(),now()+interval '1 minute',decode(repeat('11',32),'hex'))`, f.owner, kind, f.input.DestinationAccountID, legacy.ID); e != nil {
				t.Fatal(e)
			}
			assertLifecycleField(t, f.lifecycle.DeleteCategory(ctx, f.owner, legacy.ID, 1), "categoryId", "used")
		})
	}
}
func TestCategoryLifecycleNameAndVersionRaces(t *testing.T) {
	for _, kind := range []string{"create-create", "create-edit", "create-unarchive", "rename-swap", "same-version"} {
		t.Run(kind, func(t *testing.T) {
			f := newCategoryFixture(t)
			ctx := incomeContext(t)
			a := f.create(t, "income", "First")
			b := f.create(t, "income", "Second")
			if kind == "create-unarchive" {
				if _, e := f.lifecycle.ArchiveCategory(ctx, f.owner, a.ID, 1); e != nil {
					t.Fatal(e)
				}
			}
			start := make(chan struct{})
			result := make(chan error, 2)
			run := func(fn func() error) { go func() { <-start; result <- fn() }() }
			run(func() error {
				switch kind {
				case "same-version":
					_, e := f.lifecycle.ArchiveCategory(ctx, f.owner, a.ID, 1)
					return e
				case "rename-swap":
					_, e := f.lifecycle.EditCategory(ctx, f.owner, a.ID, 1, b.Name, a.Color, a.Icon)
					return e
				default:
					name := "Claim"
					if kind == "create-unarchive" {
						name = a.Name
					}
					_, e := f.lifecycle.CreateCategory(ctx, f.owner, "income", name, a.Color, a.Icon)
					return e
				}
			})
			run(func() error {
				switch kind {
				case "create-create":
					_, e := f.lifecycle.CreateCategory(ctx, f.owner, "income", "CLAIM", a.Color, a.Icon)
					return e
				case "create-edit":
					_, e := f.lifecycle.EditCategory(ctx, f.owner, a.ID, 1, "Claim", a.Color, a.Icon)
					return e
				case "create-unarchive":
					_, e := f.lifecycle.UnarchiveCategory(ctx, f.owner, a.ID, 2)
					return e
				case "rename-swap":
					_, e := f.lifecycle.EditCategory(ctx, f.owner, b.ID, 1, a.Name, b.Color, b.Icon)
					return e
				default:
					_, e := f.lifecycle.EditCategory(ctx, f.owner, a.ID, 1, "Edited", a.Color, a.Icon)
					return e
				}
			})
			close(start)
			success := 0
			for range 2 {
				e := receiveCategory(t, result)
				if e == nil {
					success++
				} else {
					var conflict *application.ManagedCategoryConflictError
					if !errors.Is(e, application.ErrCategoryNameConflict) && !errors.As(e, &conflict) {
						t.Fatal(e)
					}
				}
			}
			expected := 1
			if kind == "rename-swap" {
				expected = 0
			}
			if success != expected {
				t.Fatal("unexpected success count", success)
			}
		})
	}
}

func categoryFinancialSnapshot(t *testing.T, f categoryFixture) string {
	t.Helper()
	var result string
	err := f.migrator.Get(&result, `SELECT jsonb_build_object('accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM accounts a),'transactions',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM transactions t),'claims',(SELECT jsonb_agg(to_jsonb(i) ORDER BY idempotency_key) FROM idempotency_records i))::text`)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func categoryUnrelatedSnapshot(t *testing.T, f categoryFixture, target string) string {
	t.Helper()
	var result string
	if err := f.migrator.Get(&result, `SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]'::jsonb)::text FROM categories c WHERE user_id=$1 AND id<>$2`, f.owner, target); err != nil {
		t.Fatal(err)
	}
	return result
}
func categoryAccountImmutableSnapshot(t *testing.T, f categoryFixture) string {
	t.Helper()
	var result string
	if err := f.migrator.Get(&result, `SELECT jsonb_agg(to_jsonb(a)-'first_used_at' ORDER BY id)::text FROM accounts a WHERE user_id=$1`, f.owner); err != nil {
		t.Fatal(err)
	}
	return result
}
func categoryAssertFinancialWinner(t *testing.T, f categoryFixture, kind, target string, move bool) {
	t.Helper()
	version := int32(1)
	note := ""
	if move {
		version = 2
	} else if kind == "income" {
		note = "Café"
	}
	var matches bool
	err := f.migrator.Get(&matches, `SELECT count(*)=1 AND bool_and(type=$2 AND amount_minor=100 AND category_id=$3 AND version=$4 AND note IS NOT DISTINCT FROM NULLIF($5,'') AND occurred_at=$6 AND deleted_at IS NULL AND undo_expires_at IS NULL AND undo_token_hash IS NULL AND ((type='income' AND source_account_id IS NULL AND destination_account_id=$7) OR (type='expense' AND destination_account_id IS NULL AND source_account_id=$7))) FROM transactions WHERE user_id=$1`, f.owner, kind, target, version, note, f.now, f.input.DestinationAccountID)
	if err != nil || !matches {
		t.Fatal("financial winner transaction payload/version/owner/reference differs from serial result", matches, err)
	}
	var balance int64
	err = f.migrator.Get(&balance, `SELECT (a.opening_balance_minor::numeric+COALESCE(SUM(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor::numeric ELSE -t.amount_minor::numeric END),0))::bigint FROM accounts a LEFT JOIN transactions t ON t.user_id=a.user_id AND (t.source_account_id=a.id OR t.destination_account_id=a.id) AND t.deleted_at IS NULL AND t.occurred_at<=$3 AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date>=a.tracking_start_date WHERE a.user_id=$1 AND a.id=$2 GROUP BY a.id`, f.owner, f.input.DestinationAccountID, f.now)
	expected := int64(-900)
	if kind == "expense" {
		expected = -1100
	}
	if err != nil || balance != expected {
		t.Fatal("financial winner derived balance", balance, expected, err)
	}
	if err := f.migrator.Get(&matches, `SELECT count(*)=1 AND bool_and(first_used_at IS NOT NULL AND version=1 AND opening_balance_minor=-1000) FROM accounts WHERE user_id=$1`, f.owner); err != nil || !matches {
		t.Fatal("account marker/version/opening changed", matches, err)
	}
	var claims int
	if err := f.migrator.Get(&claims, `SELECT count(*) FROM idempotency_records WHERE user_id=$1`, f.owner); err != nil {
		t.Fatal(err)
	}
	if move {
		if claims != 0 {
			t.Fatal("Edit created unexpected receipt", claims)
		}
	} else {
		if claims != 1 {
			t.Fatal("Create did not commit exactly one claim", claims)
		}
		err = f.migrator.Get(&matches, `SELECT count(*)=1 AND bool_and(i.operation=$2 AND i.idempotency_key='category-race-0123456789' AND i.resource_id=t.id AND i.response_metadata->>'id'=t.id::text AND (i.response_metadata->>'version')::integer=1 AND octet_length(i.request_hash)=32 AND i.expires_at>=i.created_at+interval '24 hours') FROM idempotency_records i JOIN transactions t ON t.user_id=i.user_id AND t.id=i.resource_id WHERE i.user_id=$1`, f.owner, "create_"+kind)
		if err != nil || !matches {
			t.Fatal("Create claim/result differs from serial result", matches, err)
		}
	}
}
