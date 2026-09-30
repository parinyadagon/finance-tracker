package domain

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestExpenseTransactionCreatesSourceReferenceAndUTCInstant(t *testing.T) {
	account, category := incomeReferences(t)
	category.categoryType = CategoryTypeExpense
	at := time.Date(2026, 9, 28, 0, 0, 0, 0, time.FixedZone("Bangkok", 7*3600))
	note, _ := NewTransactionNote(" ค่าอาหาร ")
	expense, err := NewExpenseTransaction("expense", "owner", account, category, 25025, note, at, at)
	if err != nil {
		t.Fatal(err)
	}
	if expense.Type() != TransactionTypeExpense || expense.SourceAccountID() != account.ID() ||
		expense.DestinationAccountID() != "" || expense.CategoryID() != category.ID() ||
		expense.AmountMinor() != 25025 || expense.Note().Value() != "ค่าอาหาร" ||
		expense.ID() != "expense" || expense.OwnerID() != "owner" || expense.Version() != InitialVersion ||
		!expense.OccurredAt().Equal(at) || expense.OccurredAt().Location() != time.UTC {
		t.Fatalf("unexpected Expense: %#v", expense)
	}
	if account.HasBeenUsed() || category.HasBeenUsed() {
		t.Fatal("factory changed usage markers")
	}
}

func expenseReferences(t *testing.T) (FinancialAccount, Category) {
	account, category := incomeReferences(t)
	category.categoryType = CategoryTypeExpense
	return account, category
}
func TestExpenseTransactionRejectsInvalidReferencesAndValues(t *testing.T) {
	account, category := expenseReferences(t)
	now := time.Date(2026, 9, 28, 1, 0, 0, 0, time.UTC)
	type input struct {
		id       TransactionID
		owner    UserID
		account  FinancialAccount
		category Category
		amount   AmountMinor
		note     TransactionNote
	}
	for _, test := range []struct {
		name   string
		change func(*input)
		want   error
	}{
		{"transaction ID", func(i *input) { i.id = "" }, ErrInvalidID},
		{"owner ID", func(i *input) { i.owner = "" }, ErrInvalidID},
		{"account owner", func(i *input) { i.account.ownerID = "other" }, ErrInvalidExpenseReference},
		{"category owner", func(i *input) { i.category.ownerID = "other" }, ErrInvalidExpenseReference},
		{"archived account", func(i *input) { i.account.archivedAt = &now }, ErrInvalidExpenseReference},
		{"archived category", func(i *input) { i.category.archivedAt = &now }, ErrInvalidExpenseReference},
		{"income category", func(i *input) { i.category.categoryType = CategoryTypeIncome }, ErrInvalidExpenseReference},
		{"missing account", func(i *input) { i.account = FinancialAccount{} }, ErrInvalidExpenseReference},
		{"missing category", func(i *input) { i.category = Category{} }, ErrInvalidExpenseReference},
		{"zero amount", func(i *input) { i.amount = 0 }, ErrInvalidAmount},
		{"large amount", func(i *input) { i.amount = 100000000000000 }, ErrInvalidAmount},
		{"invalid note", func(i *input) { i.note.value = strings.Repeat("ก", 501) }, ErrInvalidTransactionNote},
	} {
		t.Run(test.name, func(t *testing.T) {
			i := input{id: "transaction", owner: "owner", account: account, category: category, amount: 100}
			test.change(&i)
			if _, err := NewExpenseTransaction(i.id, i.owner, i.account, i.category, i.amount, i.note, now, now); !errors.Is(err, test.want) {
				t.Fatalf("error = %v; want %v", err, test.want)
			}
		})
	}
}
func TestExpenseTransactionEnforcesBangkokTrackingAndServerClock(t *testing.T) {
	account, category := expenseReferences(t)
	start := time.Date(2026, 9, 27, 17, 0, 0, 0, time.UTC) // Midnight 28 September in Bangkok.
	for _, test := range []struct {
		name          string
		occurred, now time.Time
		valid         bool
	}{
		{"tracking boundary", start, start, true},
		{"before tracking boundary", start.Add(-time.Nanosecond), start, false},
		{"five minute tolerance", start.Add(5 * time.Minute), start, true},
		{"after tolerance", start.Add(5*time.Minute + time.Nanosecond), start, false},
		{"missing occurrence", time.Time{}, start, false},
		{"missing clock", start, time.Time{}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			_, err := NewExpenseTransaction("transaction", "owner", account, category, 100, TransactionNote{}, test.occurred, test.now)
			if (err == nil) != test.valid {
				t.Fatalf("error = %v; valid = %v", err, test.valid)
			}
		})
	}
}
