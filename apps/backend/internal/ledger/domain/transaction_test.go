package domain

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestAmountMinorAcceptsPositiveMinorUnits(t *testing.T) {
	for _, value := range []int64{1, 50000, 99999999999999} {
		amount, err := NewAmountMinor(value)
		if err != nil || int64(amount) != value || !amount.Valid() {
			t.Fatalf("valid amount %d = %v, %v", value, amount, err)
		}
	}
}

func incomeReferences(t *testing.T) (FinancialAccount, Category) {
	t.Helper()
	date, err := NewLocalDate(2026, time.September, 28)
	if err != nil {
		t.Fatal(err)
	}
	name, err := NewAccountName("เงินสด")
	if err != nil {
		t.Fatal(err)
	}
	account, err := NewFinancialAccount("account", "owner", name, AccountTypeCash, -1000, date)
	if err != nil {
		t.Fatal(err)
	}
	categoryName, err := NewCategoryName("เงินเดือน")
	if err != nil {
		t.Fatal(err)
	}
	category, err := NewCategory("category", "owner", CategoryTypeIncome, categoryName, "#737373", "circle", true)
	if err != nil {
		t.Fatal(err)
	}
	return account, category
}

func TestIncomeTransactionCreatesReferencesAndUTCInstant(t *testing.T) {
	account, category := incomeReferences(t)
	id, err := NewTransactionID("transaction")
	if err != nil {
		t.Fatal(err)
	}
	occurred := time.Date(2026, 9, 28, 0, 0, 0, 0, time.FixedZone("+07", 7*60*60))
	note, err := NewTransactionNote(" เงินเดือน ")
	if err != nil {
		t.Fatal(err)
	}
	transaction, err := NewIncomeTransaction(id, "owner", account, category, 50000, note, occurred, occurred)
	if err != nil {
		t.Fatal(err)
	}
	if transaction.ID() != id || transaction.OwnerID() != "owner" || transaction.Type() != TransactionTypeIncome ||
		transaction.DestinationAccountID() != account.ID() || transaction.CategoryID() != category.ID() ||
		transaction.AmountMinor() != 50000 || transaction.Note().Value() != "เงินเดือน" ||
		transaction.Version() != InitialVersion || !transaction.OccurredAt().Equal(occurred) || transaction.OccurredAt().Location() != time.UTC {
		t.Fatalf("unexpected Income: %#v", transaction)
	}
	if account.HasBeenUsed() || category.HasBeenUsed() {
		t.Fatal("factory mutated reference usage markers before persistence")
	}
}

func TestIncomeTransactionRejectsInvalidReferencesAndValues(t *testing.T) {
	account, category := incomeReferences(t)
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
		{"account owner", func(i *input) { i.account.ownerID = "other" }, ErrInvalidIncomeReference},
		{"category owner", func(i *input) { i.category.ownerID = "other" }, ErrInvalidIncomeReference},
		{"archived account", func(i *input) { i.account.archivedAt = &now }, ErrInvalidIncomeReference},
		{"archived category", func(i *input) { i.category.archivedAt = &now }, ErrInvalidIncomeReference},
		{"expense category", func(i *input) { i.category.categoryType = CategoryTypeExpense }, ErrInvalidIncomeReference},
		{"missing account", func(i *input) { i.account = FinancialAccount{} }, ErrInvalidIncomeReference},
		{"missing category", func(i *input) { i.category = Category{} }, ErrInvalidIncomeReference},
		{"zero amount", func(i *input) { i.amount = 0 }, ErrInvalidAmount},
		{"large amount", func(i *input) { i.amount = 100000000000000 }, ErrInvalidAmount},
		{"invalid note", func(i *input) { i.note.value = strings.Repeat("ก", 501) }, ErrInvalidTransactionNote},
	} {
		t.Run(test.name, func(t *testing.T) {
			i := input{id: "transaction", owner: "owner", account: account, category: category, amount: 100}
			test.change(&i)
			if _, err := NewIncomeTransaction(i.id, i.owner, i.account, i.category, i.amount, i.note, now, now); !errors.Is(err, test.want) {
				t.Fatalf("error = %v; want %v", err, test.want)
			}
		})
	}
}
func TestIncomeTransactionEnforcesBangkokTrackingAndServerClock(t *testing.T) {
	account, category := incomeReferences(t)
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
			_, err := NewIncomeTransaction("transaction", "owner", account, category, 100, TransactionNote{}, test.occurred, test.now)
			if (err == nil) != test.valid {
				t.Fatalf("error = %v; valid = %v", err, test.valid)
			}
		})
	}
}

func TestTransactionNoteNormalizesOptionalText(t *testing.T) {
	note, err := NewTransactionNote("  รายรับ Cafe\u0301  ")
	if err != nil || note.Value() != "รายรับ Café" || note.IsEmpty() || !note.Valid() {
		t.Fatalf("normalized note = %v, %v", note, err)
	}
	blank, err := NewTransactionNote(" \t\n")
	if err != nil || !blank.IsEmpty() || !blank.Valid() {
		t.Fatalf("blank note = %v, %v", blank, err)
	}
	if _, err := NewTransactionNote(strings.Repeat("ก", 500)); err != nil {
		t.Fatalf("500 code points: %v", err)
	}
}

func TestAmountMinorRejectsOutsideRange(t *testing.T) {
	for _, value := range []int64{0, -1, 100000000000000} {
		if amount, err := NewAmountMinor(value); err == nil || amount.Valid() {
			t.Fatalf("out-of-range amount %d = %v, %v", value, amount, err)
		}
	}
}

func TestTransactionNoteRejectsInvalidText(t *testing.T) {
	for _, raw := range []string{strings.Repeat("ก", 501), "รายรับ\x00", string([]byte{0xff}), "\x00"} {
		if _, err := NewTransactionNote(raw); err == nil {
			t.Fatalf("invalid note accepted: %q", raw)
		}
	}
}
