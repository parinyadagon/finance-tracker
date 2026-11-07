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

type categoryAdmissionStore struct {
	application.CategoryLifecycleStore
	name, row func() error
	fault     string
}
type categoryAdmissionTx struct {
	application.CategoryLifecycleTransaction
	store *categoryAdmissionStore
}

func (s *categoryAdmissionStore) WithinCategoryLifecycle(ctx context.Context, fn func(application.CategoryLifecycleTransaction) error) error {
	return s.CategoryLifecycleStore.WithinCategoryLifecycle(ctx, func(tx application.CategoryLifecycleTransaction) error { return fn(&categoryAdmissionTx{tx, s}) })
}
func (tx *categoryAdmissionTx) LockCategoryNames(ctx context.Context, owner domain.UserID, kind domain.CategoryType) error {
	if tx.store.fault == "name" {
		return categoryFaultError
	}
	if e := tx.CategoryLifecycleTransaction.LockCategoryNames(ctx, owner, kind); e != nil {
		return e
	}
	if tx.store.name != nil {
		return tx.store.name()
	}
	return nil
}
func (tx *categoryAdmissionTx) LockEditCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.Category, error) {
	if tx.store.fault == "row" {
		return domain.Category{}, categoryFaultError
	}
	c, e := tx.CategoryLifecycleTransaction.LockEditCategory(ctx, owner, id)
	if e == nil && tx.store.row != nil {
		e = tx.store.row()
	}
	return c, e
}
func (tx *categoryAdmissionTx) CategoryType(ctx context.Context, owner domain.UserID, id domain.CategoryID) (domain.CategoryType, error) {
	if tx.store.fault == "type" {
		return "", categoryFaultError
	}
	return tx.CategoryLifecycleTransaction.CategoryType(ctx, owner, id)
}
func (tx *categoryAdmissionTx) HasPreparedCategories(ctx context.Context, owner domain.UserID) (bool, error) {
	if tx.store.fault == "prepared" {
		return false, categoryFaultError
	}
	return tx.CategoryLifecycleTransaction.HasPreparedCategories(ctx, owner)
}
func (tx *categoryAdmissionTx) HasCategoryReferences(ctx context.Context, owner domain.UserID, id domain.CategoryID) (bool, error) {
	if tx.store.fault == "reference" {
		return false, categoryFaultError
	}
	return tx.CategoryLifecycleTransaction.HasCategoryReferences(ctx, owner, id)
}
func categoryBlock(ctx context.Context, locked, release chan struct{}) func() error {
	return func() error {
		close(locked)
		select {
		case <-release:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}
func categoryWaitAdmission(t *testing.T, f categoryFixture, advisory bool, kind string) {
	t.Helper()
	if !advisory {
		waitForIncomeLock(t, f.migrator, "categories")
		return
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting bool
		if e := f.migrator.Get(&waiting, `SELECT EXISTS(SELECT 1 FROM pg_locks w JOIN pg_locks h ON h.locktype=w.locktype AND h.database=w.database AND h.classid=w.classid AND h.objid=w.objid AND h.objsubid=w.objsubid AND h.granted WHERE w.locktype='advisory' AND NOT w.granted AND w.classid=((hashtextextended($1,0)>>32)&4294967295)::oid AND w.objid=(hashtextextended($1,0)&4294967295)::oid AND h.pid=ANY(pg_blocking_pids(w.pid)))`, "ledger:category-names:"+f.owner+":"+kind); e != nil {
			t.Fatal(e)
		}
		if waiting {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("second writer did not wait on held name admission")
}
func categoryNoDangling(t *testing.T, f categoryFixture) {
	t.Helper()
	var count int
	if e := f.migrator.Get(&count, `SELECT count(*) FROM transactions t LEFT JOIN categories c ON c.id=t.category_id AND c.user_id=t.user_id WHERE t.category_id IS NOT NULL AND c.id IS NULL`); e != nil || count != 0 {
		t.Fatal("dangling category reference", count, e)
	}
}

func TestCategoryLifecycleCHeldNameAdmissionBothOrders(t *testing.T) {
	for _, kind := range []string{"income", "expense"} {
		for _, other := range []string{"create", "edit", "unarchive"} {
			for _, createFirst := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/create-%s/create-first-%t", kind, other, createFirst), func(t *testing.T) {
					f := newCategoryFixture(t)
					ctx := incomeContext(t)
					a := f.create(t, kind, "Initial")
					untouched := f.create(t, kind, "Untouched")
					claim := "Claim"
					if other == "unarchive" {
						claim = a.Name
						var e error
						a, e = f.lifecycle.ArchiveCategory(ctx, f.owner, a.ID, 1)
						if e != nil {
							t.Fatal(e)
						}
					}
					before := categoryFinancialSnapshot(t, f)
					excluded := ""
					if !createFirst && other != "create" {
						excluded = a.ID
					}
					rawBefore := categoryCRawExcept(t, f, excluded)
					winnerID := ""
					locked, release := make(chan struct{}), make(chan struct{})
					defer func() {
						select {
						case <-release:
						default:
							close(release)
						}
					}()
					held := application.NewCategoryLifecycleService(&categoryAdmissionStore{CategoryLifecycleStore: f.repo, name: categoryBlock(ctx, locked, release)})
					create := func(s *application.CategoryLifecycleService) error {
						c, e := s.CreateCategory(ctx, f.owner, kind, claim, "#16A34A", "gift")
						if e == nil {
							winnerID = c.ID
						}
						return e
					}
					second := func(s *application.CategoryLifecycleService) error {
						switch other {
						case "create":
							c, e := s.CreateCategory(ctx, f.owner, kind, claim, "#2563EB", "house")
							if e == nil {
								winnerID = c.ID
							}
							return e
						case "edit":
							_, e := s.EditCategory(ctx, f.owner, a.ID, a.Version, claim, "#2563EB", "house")
							return e
						default:
							_, e := s.UnarchiveCategory(ctx, f.owner, a.ID, a.Version)
							return e
						}
					}
					winner, loser := create, second
					if !createFirst {
						winner, loser = second, create
					}
					one, two := make(chan error, 1), make(chan error, 1)
					go func() { one <- winner(held) }()
					select {
					case <-locked:
					case <-ctx.Done():
						t.Fatal(ctx.Err())
					}
					go func() { two <- loser(f.lifecycle) }()
					categoryWaitAdmission(t, f, true, kind)
					close(release)
					if e := receiveCategory(t, one); e != nil {
						t.Fatal("held winner", e)
					}
					if e := receiveCategory(t, two); !errors.Is(e, application.ErrCategoryNameConflict) {
						t.Fatal("name loser", e)
					}
					if !createFirst && other != "create" {
						winnerID = a.ID
					}
					expectedVersion := int32(1)
					if winnerID == a.ID {
						expectedVersion = a.Version + 1
					}
					if winnerID == "" {
						t.Fatal("winner result missing")
					}
					if rawBefore != categoryCRawExcept(t, f, winnerID) {
						t.Fatal("name loser changed hidden fields or category row set")
					}
					var exact bool
					color, icon := "#16A34A", "gift"
					if !createFirst && other != "unarchive" {
						color, icon = "#2563EB", "house"
					}
					if e := f.migrator.Get(&exact, `SELECT count(*)=1 AND bool_and(id::text=$6 AND version=$7 AND name=$3 AND name_normalized=lower($3) AND color=$4 AND icon=$5 AND first_used_at IS NULL AND NOT is_system_default AND created_at IS NOT NULL AND updated_at IS NOT NULL) FROM categories WHERE user_id=$1 AND type=$2 AND name_normalized=lower($3) AND archived_at IS NULL`, f.owner, kind, claim, color, icon, winnerID, expectedVersion); e != nil || !exact {
						t.Fatal("exact unique final claim", exact, e)
					}
					current := f.read(t, a.ID)
					if createFirst || other == "create" {
						if current != a {
							t.Fatal("loser modified original", current, a)
						}
					} else {
						if current.Version != a.Version+1 || current.Name != claim || current.Archived {
							t.Fatal("winner row", current)
						}
					}
					if f.read(t, untouched.ID) != untouched || before != categoryFinancialSnapshot(t, f) {
						t.Fatal("name race changed unrelated/financial rows")
					}
					categoryNoDangling(t, f)
				})
			}
		}
	}
}

func categoryOperation(ctx context.Context, s *application.CategoryLifecycleService, owner string, c application.ManagedCategory, op string) error {
	switch op {
	case "edit":
		_, e := s.EditCategory(ctx, owner, c.ID, c.Version, "Edited", "#2563EB", "house")
		return e
	case "archive":
		_, e := s.ArchiveCategory(ctx, owner, c.ID, c.Version)
		return e
	case "unarchive":
		_, e := s.UnarchiveCategory(ctx, owner, c.ID, c.Version)
		return e
	default:
		return s.DeleteCategory(ctx, owner, c.ID, c.Version)
	}
}
func TestCategoryLifecycleCHeldRowLegalVersionMatrix(t *testing.T) {
	for _, archived := range []bool{false, true} {
		for _, first := range []string{"edit", "archive", "unarchive", "delete"} {
			for _, second := range []string{"edit", "archive", "unarchive", "delete"} {
				t.Run(fmt.Sprintf("archived-%t/%s-before-%s", archived, first, second), func(t *testing.T) {
					f := newCategoryFixture(t)
					ctx := incomeContext(t)
					c := f.create(t, "income", "Version target")
					untouched := f.create(t, "expense", "Untouched")
					if archived {
						var e error
						c, e = f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 1)
						if e != nil {
							t.Fatal(e)
						}
					}
					before := categoryFinancialSnapshot(t, f)
					locked, release := make(chan struct{}), make(chan struct{})
					defer func() {
						select {
						case <-release:
						default:
							close(release)
						}
					}()
					held := application.NewCategoryLifecycleService(&categoryAdmissionStore{CategoryLifecycleStore: f.repo, row: categoryBlock(ctx, locked, release)})
					one, two := make(chan error, 1), make(chan error, 1)
					go func() { one <- categoryOperation(ctx, held, f.owner, c, first) }()
					select {
					case <-locked:
					case <-ctx.Done():
						t.Fatal(ctx.Err())
					}
					go func() { two <- categoryOperation(ctx, f.lifecycle, f.owner, c, second) }()
					categoryWaitAdmission(t, f, (first == "edit" || first == "unarchive") && (second == "edit" || second == "unarchive"), "income")
					close(release)
					if e := receiveCategory(t, one); e != nil {
						t.Fatal("first", e)
					}
					e := receiveCategory(t, two)
					noop := first == "archive" && archived || first == "unarchive" && !archived
					if first == "delete" {
						if !errors.Is(e, application.ErrCategoryNotFound) {
							t.Fatal("delete loser must observe missing", e)
						}
					} else if noop {
						if e != nil {
							t.Fatal("current version survives no-op", e)
						}
					} else {
						var conflict *application.ManagedCategoryConflictError
						if !errors.As(e, &conflict) || conflict.Current.Version != c.Version+1 {
							t.Fatal("stale loser", e)
						}
					}
					expected := c
					ops := []string{first}
					if noop {
						ops = append(ops, second)
					}
					deleted := false
					for _, op := range ops {
						switch op {
						case "edit":
							expected.Name = "Edited"
							expected.Color = "#2563EB"
							expected.Icon = "house"
							expected.Version++
						case "archive":
							if !expected.Archived {
								expected.Archived = true
								expected.Version++
							}
						case "unarchive":
							if expected.Archived {
								expected.Archived = false
								expected.Version++
							}
						case "delete":
							deleted = true
						}
					}
					if deleted {
						if _, e := f.lifecycle.ReadManagedCategory(ctx, f.owner, c.ID); !errors.Is(e, application.ErrCategoryNotFound) {
							t.Fatal("deleted row retained", e)
						}
					} else if got := f.read(t, c.ID); got != expected {
						t.Fatal("exact serial outcome", got, expected)
					}
					if f.read(t, untouched.ID) != untouched || before != categoryFinancialSnapshot(t, f) {
						t.Fatal("version race partial/unrelated write")
					}
					categoryNoDangling(t, f)
				})
			}
		}
	}
}

func TestCategoryLifecycleCBoundaryFaultsRollback(t *testing.T) {
	for _, tc := range []struct{ op, stage string }{{"create", "name"}, {"create", "prepared"}, {"edit", "type"}, {"edit", "name"}, {"edit", "row"}, {"archive", "row"}, {"unarchive", "type"}, {"unarchive", "name"}, {"unarchive", "row"}, {"delete", "row"}, {"delete", "reference"}} {
		t.Run(tc.op+"/"+tc.stage, func(t *testing.T) {
			f := newCategoryFixture(t)
			ctx := incomeContext(t)
			c := f.create(t, "income", "Fault target")
			if tc.op == "unarchive" {
				var e error
				c, e = f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 1)
				if e != nil {
					t.Fatal(e)
				}
			}
			before := categorySnapshot(t, f)
			s := application.NewCategoryLifecycleService(&categoryAdmissionStore{CategoryLifecycleStore: f.repo, fault: tc.stage})
			var e error
			if tc.op == "create" {
				_, e = s.CreateCategory(ctx, f.owner, "expense", "Fault create", "#16A34A", "gift")
			} else {
				e = categoryOperation(ctx, s, f.owner, c, tc.op)
			}
			if !errors.Is(e, categoryFaultError) || before != categorySnapshot(t, f) {
				t.Fatal("boundary fault leaked success/write", e)
			}
		})
	}
}

func categoryCRawExcept(t *testing.T, f categoryFixture, id string) string {
	t.Helper()
	var result string
	if e := f.migrator.Get(&result, `SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]')::text FROM categories c WHERE id::text<>$1`, id); e != nil {
		t.Fatal(e)
	}
	return result
}
func (s *categoryAdmissionStore) ReadManagedCategory(ctx context.Context, owner domain.UserID, id domain.CategoryID) (application.ManagedCategory, error) {
	if s.fault == "read" {
		return application.ManagedCategory{}, categoryFaultError
	}
	return s.CategoryLifecycleStore.ReadManagedCategory(ctx, owner, id)
}
func (s *categoryAdmissionStore) ListManagedCategories(ctx context.Context, owner domain.UserID) ([]application.ManagedCategory, error) {
	if s.fault == "list" {
		return nil, categoryFaultError
	}
	return s.CategoryLifecycleStore.ListManagedCategories(ctx, owner)
}
func TestCategoryLifecycleCDirectReadBoundaryFaults(t *testing.T) {
	for _, stage := range []string{"read", "list"} {
		t.Run(stage, func(t *testing.T) {
			f := newCategoryFixture(t)
			ctx := incomeContext(t)
			before := categorySnapshot(t, f)
			s := application.NewCategoryLifecycleService(&categoryAdmissionStore{CategoryLifecycleStore: f.repo, fault: stage})
			if stage == "read" {
				result, e := s.ReadManagedCategory(ctx, f.owner, f.input.CategoryID)
				if !errors.Is(e, categoryFaultError) || result != (application.ManagedCategory{}) {
					t.Fatal("read fault returned successful DTO", result, e)
				}
			} else {
				result, e := s.ListManagedCategories(ctx, f.owner)
				if !errors.Is(e, categoryFaultError) || result != nil {
					t.Fatal("list fault returned successful DTO", result, e)
				}
			}
			if before != categorySnapshot(t, f) {
				t.Fatal("read fault mutated rows")
			}
		})
	}
}
