package postgres_test

import (
	"context"
	"errors"
	"math"
	"strings"
	"testing"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"

	"github.com/jackc/pgx/v5/pgconn"
)

type categoryFixture struct {
	incomeFixture
	repo      *ledgerpostgres.Repository
	lifecycle *application.CategoryLifecycleService
}

func newCategoryFixture(t *testing.T) categoryFixture {
	t.Helper()
	f := newIncomeFixture(t)
	r := ledgerpostgres.NewRepository(f.runtime)
	return categoryFixture{f, r, application.NewCategoryLifecycleService(r)}
}
func (f categoryFixture) create(t *testing.T, kind, name string) application.ManagedCategory {
	t.Helper()
	c, e := f.lifecycle.CreateCategory(incomeContext(t), f.owner, kind, name, "#16A34A", "gift")
	if e != nil {
		t.Fatal(e)
	}
	return c
}
func (f categoryFixture) read(t *testing.T, id string) application.ManagedCategory {
	t.Helper()
	c, e := f.lifecycle.ReadManagedCategory(incomeContext(t), f.owner, id)
	if e != nil {
		t.Fatal(e)
	}
	return c
}
func TestCategoryLifecycleMetadataNormalizationProtectionAndLists(t *testing.T) {
	f := newCategoryFixture(t)
	ctx := incomeContext(t)
	for _, kind := range []string{"income", "expense"} {
		c := f.create(t, kind, " Cafe\u0301 ")
		if c.Name != "Café" || c.Version != 1 || c.Archived || c.SystemDefault || c.HasBeenUsed {
			t.Fatal(c)
		}
		_, e := f.lifecycle.CreateCategory(ctx, f.owner, kind, " CAFÉ ", c.Color, c.Icon)
		if !errors.Is(e, application.ErrCategoryNameConflict) {
			t.Fatal(e)
		}
		edited, e := f.lifecycle.EditCategory(ctx, f.owner, c.ID, 1, c.Name, c.Color, c.Icon)
		if e != nil || edited.Version != 2 {
			t.Fatal(edited, e)
		}
		a, e := f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 2)
		if e != nil || !a.Archived || a.Version != 3 {
			t.Fatal(a, e)
		}
		repeated, e := f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 3)
		if e != nil || repeated != a {
			t.Fatal(repeated, e)
		}
		f.create(t, kind, "CAFÉ")
		_, e = f.lifecycle.UnarchiveCategory(ctx, f.owner, c.ID, 3)
		if !errors.Is(e, application.ErrCategoryNameConflict) || f.read(t, c.ID) != a {
			t.Fatal("collision rollback", e)
		}
		renamed, e := f.lifecycle.EditCategory(ctx, f.owner, c.ID, 3, "Archived renamed", c.Color, c.Icon)
		if e != nil || renamed.Version != 4 || !renamed.Archived {
			t.Fatal(renamed, e)
		}
		active, e := f.lifecycle.UnarchiveCategory(ctx, f.owner, c.ID, 4)
		if e != nil || active.Archived || active.Version != 5 {
			t.Fatal(active, e)
		}
		for _, call := range []func() error{func() error {
			_, e := f.lifecycle.EditCategory(ctx, f.owner, c.ID, 4, "Stale", c.Color, c.Icon)
			return e
		}, func() error { _, e := f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 4); return e }, func() error { _, e := f.lifecycle.UnarchiveCategory(ctx, f.owner, c.ID, 4); return e }, func() error { return f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, 4) }} {
			var conflict *application.ManagedCategoryConflictError
			if e := call(); !errors.As(e, &conflict) || conflict.Current != active {
				t.Fatal("stale", e)
			}
		}
		if e := f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, 5); e != nil {
			t.Fatal(e)
		}
		if e := f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, 5); !errors.Is(e, application.ErrCategoryNotFound) {
			t.Fatal(e)
		}
		var id string
		if e := f.migrator.Get(&id, `SELECT id::text FROM categories WHERE user_id=$1 AND type=$2 AND is_system_default`, f.owner, kind); e != nil {
			t.Fatal(e)
		}
		sys := f.read(t, id)
		_, e = f.lifecycle.EditCategory(ctx, f.owner, id, 1, sys.Name, "#2563EB", "house")
		if e != nil {
			t.Fatal(e)
		}
		_, e = f.lifecycle.EditCategory(ctx, f.owner, id, 2, "Other", sys.Color, sys.Icon)
		assertLifecycleField(t, e, "categoryId", "protected")
		for _, call := range []func() error{
			func() error { _, err := f.lifecycle.ArchiveCategory(ctx, f.owner, id, 1); return err },
			func() error { _, err := f.lifecycle.UnarchiveCategory(ctx, f.owner, id, 1); return err },
			func() error {
				_, err := f.lifecycle.EditCategory(ctx, f.owner, id, 1, "Other", sys.Color, sys.Icon)
				return err
			},
			func() error { return f.lifecycle.DeleteCategory(ctx, f.owner, id, 1) },
		} {
			var conflict *application.ManagedCategoryConflictError
			if err := call(); !errors.As(err, &conflict) || conflict.Current.Version != 2 {
				t.Fatal("stale must precede system protection", err)
			}
		}
		_, e = f.lifecycle.ArchiveCategory(ctx, f.owner, id, 2)
		assertLifecycleField(t, e, "categoryId", "protected")
		assertLifecycleField(t, f.lifecycle.DeleteCategory(ctx, f.owner, id, 2), "categoryId", "protected")
		if e := application.NewOnboardingService(f.repo).PrepareDefaultCategories(ctx, f.owner); e != nil {
			t.Fatal(e)
		}
		if f.read(t, id).Color != "#2563EB" {
			t.Fatal("reset customization")
		}
	}
	foreign := insertLedgerUser(t, f.migrator, "category_foreign")
	list, e := f.lifecycle.ListManagedCategories(ctx, foreign)
	if e != nil || len(list) != 0 {
		t.Fatal(list, e)
	}
	if _, e := f.lifecycle.ReadManagedCategory(ctx, foreign, f.input.CategoryID); !errors.Is(e, application.ErrCategoryNotFound) {
		t.Fatal(e)
	}
	for _, bad := range []struct{ name, color, icon, field string }{{" ", "#16A34A", "gift", "name"}, {strings.Repeat("ก", 51), "#16A34A", "gift", "name"}, {"valid", "#ffffff", "gift", "color"}, {"valid", "#16A34A", "unknown", "icon"}} {
		_, e := f.lifecycle.CreateCategory(ctx, f.owner, "income", bad.name, bad.color, bad.icon)
		assertLifecycleField(t, e, bad.field, "invalid")
	}
	legacy := f.create(t, "income", "Legacy")
	if _, e := f.migrator.Exec(`UPDATE categories SET color='legacy-color',icon='legacy-icon' WHERE id=$1`, legacy.ID); e != nil {
		t.Fatal(e)
	}
	if f.read(t, legacy.ID).Color != "legacy-color" {
		t.Fatal("legacy read")
	}
	if _, e := f.lifecycle.ArchiveCategory(ctx, f.owner, legacy.ID, 1); e != nil {
		t.Fatal("legacy reconstitution", e)
	}
}
func TestCategoryLifecycleExhaustion(t *testing.T) {
	f := newCategoryFixture(t)
	ctx := incomeContext(t)
	c := f.create(t, "income", "Overflow")
	if _, e := f.migrator.Exec(`UPDATE categories SET version=$2 WHERE id=$1`, c.ID, math.MaxInt32); e != nil {
		t.Fatal(e)
	}
	_, e := f.lifecycle.EditCategory(ctx, f.owner, c.ID, math.MaxInt32, c.Name, c.Color, c.Icon)
	assertLifecycleField(t, e, "version", "invalid")
	_, e = f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, math.MaxInt32)
	assertLifecycleField(t, e, "version", "invalid")
	if _, e := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, c.ID); e != nil {
		t.Fatal(e)
	}
	_, e = f.lifecycle.UnarchiveCategory(ctx, f.owner, c.ID, math.MaxInt32)
	assertLifecycleField(t, e, "version", "invalid")
	if e := f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, math.MaxInt32); e != nil {
		t.Fatal(e)
	}
}

var categoryFaultError = errors.New("controlled category fault")

type categoryInterceptStore struct {
	*ledgerpostgres.Repository
	locked       func(domain.Category) error
	postWrite    bool
	beforeCommit bool
}
type categoryInterceptTx struct {
	application.CategoryLifecycleTransaction
	store *categoryInterceptStore
}

func (s *categoryInterceptStore) WithinCategoryLifecycle(ctx context.Context, fn func(application.CategoryLifecycleTransaction) error) error {
	return s.Repository.WithinCategoryLifecycle(ctx, func(tx application.CategoryLifecycleTransaction) error {
		if e := fn(&categoryInterceptTx{tx, s}); e != nil {
			return e
		}
		if s.beforeCommit {
			return categoryFaultError
		}
		return nil
	})
}
func (t *categoryInterceptTx) LockEditCategory(ctx context.Context, o domain.UserID, id domain.CategoryID) (domain.Category, error) {
	c, e := t.CategoryLifecycleTransaction.LockEditCategory(ctx, o, id)
	if e == nil && t.store.locked != nil {
		e = t.store.locked(c)
	}
	return c, e
}
func (t *categoryInterceptTx) SaveCategoryLifecycle(ctx context.Context, c domain.Category, v domain.Version) error {
	if e := t.CategoryLifecycleTransaction.SaveCategoryLifecycle(ctx, c, v); e != nil {
		return e
	}
	if t.store.postWrite {
		return categoryFaultError
	}
	return nil
}
func (t *categoryInterceptTx) InsertCategory(ctx context.Context, o domain.UserID, k domain.CategoryType, m domain.CategoryMetadata) (domain.Category, error) {
	c, e := t.CategoryLifecycleTransaction.InsertCategory(ctx, o, k, m)
	if e == nil && t.store.postWrite {
		return domain.Category{}, categoryFaultError
	}
	return c, e
}
func (t *categoryInterceptTx) DeleteCategory(ctx context.Context, o domain.UserID, id domain.CategoryID, v domain.Version) error {
	if e := t.CategoryLifecycleTransaction.DeleteCategory(ctx, o, id, v); e != nil {
		return e
	}
	if t.store.postWrite {
		return categoryFaultError
	}
	return nil
}
func categorySnapshot(t *testing.T, f categoryFixture) string {
	t.Helper()
	var s string
	if e := f.migrator.Get(&s, `SELECT jsonb_build_object('categories',(SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM categories c),'transactions',(SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM transactions t),'accounts',(SELECT jsonb_agg(to_jsonb(a) ORDER BY id) FROM accounts a))::text`); e != nil {
		t.Fatal(e)
	}
	return s
}
func TestCategoryLifecycleRollbackAtWriteResponseAndActualCommit(t *testing.T) {
	for _, operation := range []string{"create", "edit", "archive", "unarchive", "delete"} {
		for _, stage := range []string{"post-write", "pre-response", "deferred-commit"} {
			t.Run(operation+"/"+stage, func(t *testing.T) {
				f := newCategoryFixture(t)
				ctx := incomeContext(t)
				c := f.create(t, "income", "Rollback")
				if operation == "unarchive" {
					var e error
					c, e = f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 1)
					if e != nil {
						t.Fatal(e)
					}
				}
				before := categorySnapshot(t, f)
				if stage == "deferred-commit" {
					event := "UPDATE"
					if operation == "create" {
						event = "INSERT"
					}
					if operation == "delete" {
						event = "DELETE"
					}
					if _, e := f.migrator.Exec(`CREATE FUNCTION category_reject_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'controlled category deferred failure'; END $$; CREATE CONSTRAINT TRIGGER category_reject_commit AFTER ` + event + ` ON categories DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION category_reject_commit()`); e != nil {
						t.Fatal(e)
					}
				}
				s := application.NewCategoryLifecycleService(&categoryInterceptStore{Repository: f.repo, postWrite: stage == "post-write", beforeCommit: stage == "pre-response"})
				var e error
				switch operation {
				case "create":
					_, e = s.CreateCategory(ctx, f.owner, "expense", "New", "#16A34A", "gift")
				case "edit":
					_, e = s.EditCategory(ctx, f.owner, c.ID, c.Version, "Changed", c.Color, c.Icon)
				case "archive":
					_, e = s.ArchiveCategory(ctx, f.owner, c.ID, c.Version)
				case "unarchive":
					_, e = s.UnarchiveCategory(ctx, f.owner, c.ID, c.Version)
				case "delete":
					e = s.DeleteCategory(ctx, f.owner, c.ID, c.Version)
				}
				if stage == "deferred-commit" {
					var pg *pgconn.PgError
					if !errors.As(e, &pg) || pg.Code != "P0001" {
						t.Fatalf("did not reach actual deferred COMMIT fault: %v", e)
					}
				} else if !errors.Is(e, categoryFaultError) {
					t.Fatalf("did not reach requested post-operation fault: %v", e)
				}
				if e == nil || before != categorySnapshot(t, f) {
					t.Fatalf("rollback failed: %v", e)
				}
			})
		}
	}
}

func TestCategoryLifecycleFreshOwnerCannotHijackSystemOtherBeforePreparation(t *testing.T) {
	f := newCategoryFixture(t)
	ctx := incomeContext(t)
	owner := insertLedgerUser(t, f.migrator, "fresh_category_owner")
	for _, kind := range []string{"income", "expense"} {
		_, err := f.lifecycle.CreateCategory(ctx, owner, kind, "อื่น ๆ", "#16A34A", "gift")
		if !errors.Is(err, application.ErrOnboardingRequired) {
			t.Fatal("unprepared Create admitted", err)
		}
	}
	var count int
	if err := f.migrator.Get(&count, `SELECT count(*) FROM categories WHERE user_id=$1`, owner); err != nil || count != 0 {
		t.Fatal("unprepared write", count, err)
	}
	if err := application.NewOnboardingService(f.repo).PrepareDefaultCategories(ctx, owner); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.CreateCategory(ctx, owner, "income", "Custom before first account", "#16A34A", "gift"); err != nil {
		t.Fatal("preparation must allow editing before first account", err)
	}
	if err := f.migrator.Get(&count, `SELECT count(*) FROM accounts WHERE user_id=$1`, owner); err != nil || count != 0 {
		t.Fatal(count, err)
	}
	var ordinary string
	if err := f.migrator.Get(&ordinary, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' AND name='เงินเดือน' AND NOT is_system_default`, owner); err != nil {
		t.Fatal(err)
	}
	if err := f.lifecycle.DeleteCategory(ctx, owner, ordinary, 1); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.CreateCategory(ctx, owner, "expense", "Another custom", "#16A34A", "gift"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.ReadManagedCategory(ctx, owner, ordinary); !errors.Is(err, application.ErrCategoryNotFound) {
		t.Fatal("lifecycle resurrected deleted seed", err)
	}
	for _, kind := range []string{"income", "expense"} {
		_, err := f.lifecycle.CreateCategory(ctx, owner, kind, "อื่น ๆ", "#16A34A", "gift")
		if !errors.Is(err, application.ErrCategoryNameConflict) {
			t.Fatal(err)
		}
		var id string
		if err := f.migrator.Get(&id, `SELECT id::text FROM categories WHERE user_id=$1 AND type=$2 AND is_system_default AND archived_at IS NULL`, owner, kind); err != nil {
			t.Fatal(err)
		}
		_, err = f.lifecycle.ArchiveCategory(ctx, owner, id, 1)
		assertLifecycleField(t, err, "categoryId", "protected")
	}
}

func TestCategoryLifecycleUnusedArchivedDelete(t *testing.T) {
	f := newCategoryFixture(t)
	ctx := incomeContext(t)
	c := f.create(t, "income", "Unused archived")
	other := f.create(t, "expense", "Unchanged")
	if _, err := f.lifecycle.ArchiveCategory(ctx, f.owner, c.ID, 1); err != nil {
		t.Fatal(err)
	}
	before := categoryFinancialSnapshot(t, f)
	if err := f.lifecycle.DeleteCategory(ctx, f.owner, c.ID, 2); err != nil {
		t.Fatal(err)
	}
	if _, err := f.lifecycle.ReadManagedCategory(ctx, f.owner, c.ID); !errors.Is(err, application.ErrCategoryNotFound) {
		t.Fatal(err)
	}
	if f.read(t, other.ID) != other || categoryFinancialSnapshot(t, f) != before {
		t.Fatal("eligible Delete changed unrelated rows")
	}
	if _, err := f.lifecycle.CreateCategory(ctx, f.owner, "expense", strings.Repeat("ก", 50), "#16A34A", "gift"); err != nil {
		t.Fatal("50-codepoint boundary", err)
	}
}

func TestCategoryLifecyclePreparationRetryPreservesCustomizationBeforeFirstAccount(t *testing.T) {
	f := newCategoryFixture(t)
	ctx := incomeContext(t)
	owner := insertLedgerUser(t, f.migrator, "retry_category_owner")
	onboarding := application.NewOnboardingService(f.repo)
	if err := onboarding.PrepareDefaultCategories(ctx, owner); err != nil {
		t.Fatal(err)
	}
	var salary, food string
	if err := f.migrator.Get(&salary, `SELECT id::text FROM categories WHERE user_id=$1 AND type='income' AND name='เงินเดือน'`, owner); err != nil {
		t.Fatal(err)
	}
	if err := f.migrator.Get(&food, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' AND name='อาหาร'`, owner); err != nil {
		t.Fatal(err)
	}
	if err := f.lifecycle.DeleteCategory(ctx, owner, salary, 1); err != nil {
		t.Fatal(err)
	}
	edited, err := f.lifecycle.EditCategory(ctx, owner, food, 1, "Custom dining", "#2563EB", "house")
	if err != nil {
		t.Fatal(err)
	}
	assertPreserved := func(stage string) {
		var count int
		if err := f.migrator.Get(&count, `SELECT count(*) FROM categories WHERE user_id=$1 AND ((type='income' AND name='เงินเดือน') OR (type='expense' AND name='อาหาร'))`, owner); err != nil || count != 0 {
			t.Errorf("%s resurrected deleted/renamed seed: count=%d err=%v", stage, count, err)
		}
		current, err := f.lifecycle.ReadManagedCategory(ctx, owner, food)
		if err != nil || current != edited {
			t.Errorf("%s reset metadata/version: %#v %v", stage, current, err)
		}
		if err := f.migrator.Get(&count, `SELECT count(*) FROM categories WHERE user_id=$1`, owner); err != nil || count != 17 {
			t.Errorf("%s count=%d want 17 err=%v", stage, count, err)
		}
	}
	if err := onboarding.PrepareDefaultCategories(ctx, owner); err != nil {
		t.Fatal(err)
	}
	assertPreserved("prepare retry")
	account, err := onboarding.CreateFirstAccount(ctx, owner, application.CreateFirstAccountInput{Name: "First cash", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil || account.ID == "" {
		t.Fatal(account, err)
	}
	assertPreserved("first account completion")
	if err := onboarding.PrepareDefaultCategories(ctx, owner); err != nil {
		t.Fatal(err)
	}
	assertPreserved("post-completion retry")
}
