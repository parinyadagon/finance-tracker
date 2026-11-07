package domain

import (
	"errors"
	"math"
	"testing"
	"time"
)

func TestCategoryLifecycleTransitionsAndProtection(t *testing.T) {
	n, _ := NewCategoryName("Cafe\u0301")
	c, err := NewCategory("20000000-0000-0000-0000-000000000001", "10000000-0000-0000-0000-000000000001", CategoryTypeIncome, n, "legacy", "old-icon", false)
	if err != nil {
		t.Fatal(err)
	}
	m := CategoryMetadata{Name: n, Color: "#16A34A", Icon: "gift"}
	edited, err := c.EditMetadata(1, m)
	if err != nil || edited.Version() != 2 || edited.Name().Value() != "Café" {
		t.Fatal(edited, err)
	}
	a, err := edited.Archive(2, time.Now())
	if err != nil || a.IsActive() || a.Version() != 3 {
		t.Fatal(a, err)
	}
	repeat, err := a.Archive(3, time.Now())
	if err != nil || repeat.Version() != 3 {
		t.Fatal(repeat, err)
	}
	if _, err := a.Archive(2, time.Now()); !errors.Is(err, ErrCategoryVersionConflict) {
		t.Fatal(err)
	}
	u, err := a.Unarchive(3)
	if err != nil || !u.IsActive() || u.Version() != 4 {
		t.Fatal(u, err)
	}
	used := time.Now()
	c, _ = ReconstituteCategory(c.ID(), c.OwnerID(), c.Type(), n, c.Color(), c.Icon(), false, &used, nil, 1)
	if err := c.CheckDeletion(1); !errors.Is(err, ErrCategoryHasBeenUsed) {
		t.Fatal(err)
	}
	for _, kind := range []CategoryType{CategoryTypeIncome, CategoryTypeExpense} {
		other, _ := NewCategoryName("Other")
		sys, _ := NewCategory(c.ID(), c.OwnerID(), kind, other, c.Color(), c.Icon(), true)
		lower, _ := NewCategoryName("OTHER")
		if _, err := sys.EditMetadata(1, CategoryMetadata{lower, c.Color(), c.Icon()}); !errors.Is(err, ErrCategoryProtected) {
			t.Fatal("casefold renamed system", err)
		}
		if _, err := sys.EditMetadata(1, CategoryMetadata{other, "#16A34A", "gift"}); err != nil {
			t.Fatal(err)
		}
		if _, err := sys.Archive(1, time.Now()); !errors.Is(err, ErrCategoryProtected) {
			t.Fatal(err)
		}
		if err := sys.CheckDeletion(1); !errors.Is(err, ErrCategoryProtected) {
			t.Fatal(err)
		}
	}
}
func TestCategoryLifecycleVersionExhaustionAndStaleOrdering(t *testing.T) {
	n, _ := NewCategoryName("Name")
	at := time.Now()
	for _, archived := range []*time.Time{nil, &at} {
		c, _ := ReconstituteCategory("20000000-0000-0000-0000-000000000001", "10000000-0000-0000-0000-000000000001", CategoryTypeExpense, n, "legacy", "old", false, nil, archived, Version(math.MaxInt32))
		if _, err := c.EditMetadata(c.Version(), CategoryMetadata{n, c.Color(), c.Icon()}); !errors.Is(err, ErrInvalidVersion) {
			t.Fatal(err)
		}
		if archived == nil {
			if _, err := c.Archive(c.Version(), at); !errors.Is(err, ErrInvalidVersion) {
				t.Fatal(err)
			}
		} else {
			if _, err := c.Unarchive(c.Version()); !errors.Is(err, ErrInvalidVersion) {
				t.Fatal(err)
			}
		}
		if err := c.CheckDeletion(c.Version()); err != nil {
			t.Fatal(err)
		}
	}
}
