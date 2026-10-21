package domain

import (
	"errors"
	"testing"
	"time"
)

func TestTransferCreationAndAllDirectedConversions(t *testing.T) {
	a, income := incomeReferences(t)
	b := a
	b.id = "destination"
	expense := income
	expense.id, expense.categoryType = "expense", CategoryTypeExpense
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	current, err := NewTransferTransaction("transaction", "owner", a, b, 100, TransactionNote{}, now, now)
	if err != nil || current.CategoryID() != "" || current.SourceAccountID() != a.ID() || current.DestinationAccountID() != b.ID() || current.Version() != 1 {
		t.Fatalf("transfer=%#v err=%v", current, err)
	}
	for _, target := range []TransactionReferences{IncomeReferences(b, income), ExpenseReferences(a, expense), TransferReferences(a, b), ExpenseReferences(a, expense), IncomeReferences(b, income), TransferReferences(a, b)} {
		before := current
		current, err = current.Edit(current.Version(), target, 150, TransactionNote{}, now, now)
		if err != nil || current.ID() != before.ID() || current.Version() != before.Version()+1 || current.Type() != target.kind || current.AmountMinor() != 150 {
			t.Fatalf("conversion=%s result=%#v err=%v", target.kind, current, err)
		}
		if current.SourceAccountID() != target.source.ID() || current.DestinationAccountID() != target.destination.ID() || current.CategoryID() != target.category.ID() {
			t.Fatalf("conversion retained unused references: %#v", current)
		}
	}
}

func TestTransferValidatesBothAccountsAndOccurrence(t *testing.T) {
	a, _ := incomeReferences(t)
	b := a
	b.id = "destination"
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	for _, side := range []string{"source", "destination"} {
		for _, fault := range []string{"foreign", "archived", "missing", "later tracking"} {
			t.Run(side+"/"+fault, func(t *testing.T) {
				source, destination := a, b
				bad := &source
				if side == "destination" {
					bad = &destination
				}
				want := ErrInvalidTransferReference
				switch fault {
				case "foreign":
					bad.ownerID = "foreign"
				case "archived":
					bad.archivedAt = &now
				case "missing":
					*bad = FinancialAccount{}
				case "later tracking":
					bad.trackingStartDate, _ = NewLocalDate(2026, 9, 29)
					want = ErrInvalidOccurredAt
				}
				if _, err := NewTransferTransaction("id", "owner", source, destination, 100, TransactionNote{}, now, now); !errors.Is(err, want) {
					t.Fatalf("err=%v want=%v", err, want)
				}
			})
		}
	}
	if _, err := NewTransferTransaction("id", "owner", a, a, 100, TransactionNote{}, now, now); !errors.Is(err, ErrInvalidTransferReference) {
		t.Fatalf("same account=%v", err)
	}
	if _, err := NewTransferTransaction("id", "owner", a, b, 100, TransactionNote{}, now.Add(5*time.Minute+time.Nanosecond), now); !errors.Is(err, ErrInvalidOccurredAt) {
		t.Fatalf("future=%v", err)
	}
	original, _ := NewTransferTransaction("id", "owner", a, b, 100, TransactionNote{}, now, now)
	a.archivedAt, b.archivedAt = &now, &now
	if _, err := original.Edit(1, TransferReferences(b, a), 200, TransactionNote{}, now, now); err != nil {
		t.Fatalf("archive swap=%v", err)
	}
	b.id = "new-archived"
	if _, err := original.Edit(1, TransferReferences(a, b), 200, TransactionNote{}, now, now); !errors.Is(err, ErrInvalidTransferReference) {
		t.Fatalf("new archive=%v", err)
	}
	if _, err := original.Edit(1, TransactionReferences{}, 200, TransactionNote{}, now, now); !errors.Is(err, ErrInvalidTransactionType) {
		t.Fatalf("zero target=%v", err)
	}
	if _, err := ReconstituteTransaction("id", "owner", TransactionTypeTransfer, 100, a.ID(), a.ID(), "", TransactionNote{}, now, 1); err == nil {
		t.Fatal("invalid stored transfer accepted")
	}
}
