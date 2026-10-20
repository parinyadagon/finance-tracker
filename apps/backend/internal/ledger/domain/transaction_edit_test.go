package domain

import (
	"errors"
	"math"
	"testing"
	"time"
)

func TestReconstituteTransactionValidatesPersistedShape(t *testing.T) {
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	stored, err := ReconstituteTransaction("id", "owner", TransactionTypeIncome, 100, "", "account", "category", TransactionNote{}, now, 7)
	if err != nil || stored.Version() != 7 || stored.DestinationAccountID() != "account" {
		t.Fatalf("stored=%#v err=%v", stored, err)
	}
	if _, err = ReconstituteTransaction("id", "owner", TransactionTypeIncome, 100, "account", "account", "category", TransactionNote{}, now, 7); err == nil {
		t.Fatal("invalid shape accepted")
	}
	if _, err = ReconstituteTransaction("id", "owner", TransactionType("adjustment"), 100, "", "account", "category", TransactionNote{}, now, 7); err == nil {
		t.Fatal("unsupported shape accepted")
	}
}

func TestTransactionEditRejectsStaleAndInvalidState(t *testing.T) {
	a, c := incomeReferences(t)
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	original, _ := NewIncomeTransaction("id", "owner", a, c, 100, TransactionNote{}, now, now)
	for _, tc := range []struct {
		name   string
		change func(*Transaction, *Version, *TransactionType, *FinancialAccount, *Category, *AmountMinor, *time.Time)
		want   error
	}{
		{"stale", func(_ *Transaction, v *Version, _ *TransactionType, _ *FinancialAccount, _ *Category, _ *AmountMinor, _ *time.Time) {
			*v = 2
		}, ErrTransactionVersionConflict},
		{"version exhausted", func(t *Transaction, v *Version, _ *TransactionType, _ *FinancialAccount, _ *Category, _ *AmountMinor, _ *time.Time) {
			t.version = math.MaxInt32
			*v = t.version
		}, ErrInvalidVersion},
		{"unsupported type", func(_ *Transaction, _ *Version, k *TransactionType, _ *FinancialAccount, _ *Category, _ *AmountMinor, _ *time.Time) {
			*k = "adjustment"
		}, ErrInvalidTransactionType},
		{"zero amount", func(_ *Transaction, _ *Version, _ *TransactionType, _ *FinancialAccount, _ *Category, m *AmountMinor, _ *time.Time) {
			*m = 0
		}, ErrInvalidAmount},
		{"foreign account", func(_ *Transaction, _ *Version, _ *TransactionType, a *FinancialAccount, _ *Category, _ *AmountMinor, _ *time.Time) {
			a.ownerID = "other"
		}, ErrInvalidIncomeReference},
		{"foreign category", func(_ *Transaction, _ *Version, _ *TransactionType, _ *FinancialAccount, c *Category, _ *AmountMinor, _ *time.Time) {
			c.ownerID = "other"
		}, ErrInvalidIncomeReference},
		{"wrong category type", func(_ *Transaction, _ *Version, _ *TransactionType, _ *FinancialAccount, c *Category, _ *AmountMinor, _ *time.Time) {
			c.categoryType = CategoryTypeExpense
		}, ErrInvalidIncomeReference},
		{"future", func(_ *Transaction, _ *Version, _ *TransactionType, _ *FinancialAccount, _ *Category, _ *AmountMinor, at *time.Time) {
			*at = now.Add(5*time.Minute + time.Nanosecond)
		}, ErrInvalidOccurredAt},
		{"before tracking", func(_ *Transaction, _ *Version, _ *TransactionType, _ *FinancialAccount, _ *Category, _ *AmountMinor, at *time.Time) {
			*at = now.Add(-24 * time.Hour)
		}, ErrInvalidOccurredAt},
	} {
		t.Run(tc.name, func(t *testing.T) {
			current, v, k, account, category, amount, at := original, Version(1), TransactionTypeIncome, a, c, AmountMinor(100), now
			tc.change(&current, &v, &k, &account, &category, &amount, &at)
			if _, err := current.Edit(v, TransactionReferences{kind: k, destination: account, category: category}, amount, TransactionNote{}, at, now); !errors.Is(err, tc.want) {
				t.Fatalf("err=%v want=%v", err, tc.want)
			}
		})
	}
	archivedA, archivedC := a, c
	archivedA.archivedAt = &now
	archivedC.archivedAt = &now
	if _, err := original.Edit(1, IncomeReferences(archivedA, archivedC), 150, TransactionNote{}, now, now); err != nil {
		t.Fatal(err)
	}
	archivedA.id = "other"
	if _, err := original.Edit(1, IncomeReferences(archivedA, c), 150, TransactionNote{}, now, now); !errors.Is(err, ErrInvalidIncomeReference) {
		t.Fatalf("new archive=%v", err)
	}
	archivedC.id = "other"
	if _, err := original.Edit(1, IncomeReferences(a, archivedC), 150, TransactionNote{}, now, now); !errors.Is(err, ErrInvalidIncomeReference) {
		t.Fatalf("new category archive=%v", err)
	}
}

func TestTransactionEditPreservesIdentityAndReplacesEffect(t *testing.T) {
	a, c := incomeReferences(t)
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	original, err := NewIncomeTransaction("transaction", "owner", a, c, 100, TransactionNote{}, now, now)
	if err != nil {
		t.Fatal(err)
	}
	n, _ := NewCategoryName("อาหาร")
	expense, _ := NewCategory("expense", "owner", CategoryTypeExpense, n, "#737373", "circle", false)
	note, _ := NewTransactionNote("แก้ไข")
	updated, err := original.Edit(1, ExpenseReferences(a, expense), 150, note, now.Add(-time.Hour), now)
	if err != nil {
		t.Fatal(err)
	}
	if updated.ID() != original.ID() || updated.OwnerID() != original.OwnerID() || updated.Version() != 2 ||
		updated.Type() != TransactionTypeExpense || updated.SourceAccountID() != a.ID() || updated.DestinationAccountID() != "" ||
		updated.AmountMinor() != 150 || updated.CategoryID() != expense.ID() || updated.Note() != note || !updated.OccurredAt().Equal(now.Add(-time.Hour)) {
		t.Fatalf("updated=%#v", updated)
	}
	if original.Version() != 1 || original.Type() != TransactionTypeIncome {
		t.Fatal("edit mutated original")
	}
}
