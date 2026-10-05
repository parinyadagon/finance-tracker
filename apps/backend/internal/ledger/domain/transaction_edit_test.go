package domain

import (
	"testing"
	"time"
)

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
	updated, err := original.Edit(1, TransactionTypeExpense, a, expense, 150, note, now.Add(-time.Hour), now)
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
