package application

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

const expenseOwner = "00000000-0000-0000-0000-000000000001"
const expenseAccount = "10000000-0000-0000-0000-000000000001"
const expenseCategory = "20000000-0000-0000-0000-000000000001"
const expenseID = "30000000-0000-0000-0000-000000000001"

func TestCreateExpenseCommitsClaimMutationMarkersAndReplay(t *testing.T) {
	tx, now := newExpenseStub(t)
	uow := &expenseUOWStub{tx: tx}
	service := NewExpenseService(uow, func() time.Time { return now })
	result, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
	if err != nil {
		t.Fatal(err)
	}
	if result != (ExpenseResult{ID: expenseID, Version: 1}) || !uow.committed ||
		!reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id", "insert", "balance", "markers", "complete"}) {
		t.Fatalf("result=%#v committed=%v calls=%v", result, uow.committed, tx.calls)
	}
	if tx.saved.OwnerID() != expenseOwner || tx.saved.Note().Value() != "Café" || tx.saved.AmountMinor() != 100 ||
		tx.request.UserID != expenseOwner || tx.request.Operation != "create_expense" || tx.request.Key != "intent-0123456789" ||
		tx.request.Hash == ([32]byte{}) || (tx.replay.ResourceID == nil || *tx.replay.ResourceID != expenseID) || string(tx.replay.Metadata) != "{\"id\":\""+expenseID+"\",\"version\":1}" {
		t.Fatalf("saved=%#v request=%#v replay=%#v", tx.saved, tx.request, tx.replay)
	}
}

func validExpenseInput(now time.Time) CreateExpenseInput {
	return CreateExpenseInput{SourceAccountID: expenseAccount, CategoryID: expenseCategory, AmountMinor: 100, Note: " Cafe\u0301 ", OccurredAt: now}
}

func TestCreateExpenseReplaysCanonicalPayloadWithoutLocks(t *testing.T) {
	tx, now := newExpenseStub(t)
	uow := &expenseUOWStub{tx: tx}
	service := NewExpenseService(uow, func() time.Time { return now })
	first, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
	if err != nil {
		t.Fatal(err)
	}
	tx.claimed = false
	tx.calls = nil
	uow.committed = false
	input := validExpenseInput(now.In(time.FixedZone("Bangkok", 7*3600)))
	input.Note = "Café"
	again, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", input)
	if err != nil || again != first || uow.committed || !reflect.DeepEqual(tx.calls, []string{"claim", "read"}) {
		t.Fatalf("replay=%#v err=%v committed=%v calls=%v", again, err, uow.committed, tx.calls)
	}
}

func TestCreateExpenseRejectsInvalidInputBeforeOpeningTransaction(t *testing.T) {
	for _, test := range []struct {
		name, field string
		change      func(*CreateExpenseInput, *string, *string)
	}{
		{"owner", "userId", func(_ *CreateExpenseInput, user, _ *string) { *user = "invalid" }},
		{"account", "sourceAccountId", func(i *CreateExpenseInput, _, _ *string) { i.SourceAccountID = "invalid" }},
		{"extra UUID separators", "sourceAccountId", func(i *CreateExpenseInput, _, _ *string) {
			i.SourceAccountID = "10000000-0000-0000-0000-0000000000--"
		}},
		{"category", "categoryId", func(i *CreateExpenseInput, _, _ *string) { i.CategoryID = "invalid" }},
		{"zero amount", "amountMinor", func(i *CreateExpenseInput, _, _ *string) { i.AmountMinor = 0 }},
		{"negative amount", "amountMinor", func(i *CreateExpenseInput, _, _ *string) { i.AmountMinor = -1 }},
		{"large amount", "amountMinor", func(i *CreateExpenseInput, _, _ *string) { i.AmountMinor = 100000000000000 }},
		{"note", "note", func(i *CreateExpenseInput, _, _ *string) { i.Note = strings.Repeat("ก", 501) }},
		{"empty time", "occurredAt", func(i *CreateExpenseInput, _, _ *string) { i.OccurredAt = time.Time{} }},
		{"unrepresentable time", "occurredAt", func(i *CreateExpenseInput, _, _ *string) { i.OccurredAt = time.Date(10000, 1, 1, 0, 0, 0, 0, time.UTC) }},
		{"short key", "idempotencyKey", func(_ *CreateExpenseInput, _, key *string) { *key = "short" }},
		{"long key", "idempotencyKey", func(_ *CreateExpenseInput, _, key *string) { *key = strings.Repeat("a", 129) }},
		{"nonascii key", "idempotencyKey", func(_ *CreateExpenseInput, _, key *string) { *key = strings.Repeat("ก", 16) }},
		{"space key", "idempotencyKey", func(_ *CreateExpenseInput, _, key *string) { *key = "intent-012345678 " }},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newExpenseStub(t)
			input := validExpenseInput(now)
			user, key := expenseOwner, "intent-0123456789"
			test.change(&input, &user, &key)
			_, err := NewExpenseService(&expenseUOWStub{tx: tx}, func() time.Time { return now }).CreateExpense(context.Background(), user, key, input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[test.field]) == 0 || len(tx.calls) > 0 {
				t.Fatalf("err=%v calls=%v", err, tx.calls)
			}
		})
	}
}

func TestCreateExpenseRejectsOccurrenceAgainstLockedAccountAndCurrentClock(t *testing.T) {
	for _, test := range []struct {
		name string
		at   func(time.Time) time.Time
	}{
		{"before tracking", func(_ time.Time) time.Time { return time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC) }},
		{"too far ahead", func(now time.Time) time.Time { return now.Add(5*time.Minute + time.Nanosecond) }},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newExpenseStub(t)
			uow := &expenseUOWStub{tx: tx}
			input := validExpenseInput(now)
			input.OccurredAt = test.at(now)
			_, err := NewExpenseService(uow, func() time.Time { return now }).CreateExpense(context.Background(), expenseOwner, "intent-0123456789", input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors["occurredAt"]) == 0 || uow.committed || tx.saved.ID() != "" {
				t.Fatalf("err=%v committed=%v saved=%#v", err, uow.committed, tx.saved)
			}
		})
	}
}

func TestCreateExpenseConflictAndReplayFailuresDoNotMutate(t *testing.T) {
	for _, test := range []struct {
		name   string
		change func(*expenseTxStub)
		want   error
	}{
		{"different hash", func(tx *expenseTxStub) { tx.replay.Hash[0] ^= 0xff }, ErrIdempotencyConflict},
		{"bad metadata", func(tx *expenseTxStub) { tx.replay.Metadata = []byte(`{`) }, nil},
		{"wrong resource", func(tx *expenseTxStub) { wrong := "another"; tx.replay.ResourceID = &wrong }, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newExpenseStub(t)
			uow := &expenseUOWStub{tx: tx}
			service := NewExpenseService(uow, func() time.Time { return now })
			if _, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now)); err != nil {
				t.Fatal(err)
			}
			tx.calls = nil
			tx.claimed = false
			uow.committed = false
			test.change(tx)
			result, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
			if err == nil || (test.want != nil && !errors.Is(err, test.want)) || result != (ExpenseResult{}) || uow.committed || !reflect.DeepEqual(tx.calls, []string{"claim", "read"}) {
				t.Fatalf("result=%#v err=%v calls=%v", result, err, tx.calls)
			}
		})
	}
}

func TestCreateExpenseReturnsNoSuccessWhenAnyStageOrCommitFails(t *testing.T) {
	for _, stage := range []string{"claim", "account", "category", "id", "insert", "balance", "markers", "complete", "commit"} {
		t.Run(stage, func(t *testing.T) {
			tx, now := newExpenseStub(t)
			uow := &expenseUOWStub{tx: tx}
			fault := errors.New("injected failure")
			if stage == "commit" {
				uow.commitErr = fault
			} else {
				tx.failAt = stage
				tx.failErr = fault
			}
			result, err := NewExpenseService(uow, func() time.Time { return now }).CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
			if !errors.Is(err, fault) || result != (ExpenseResult{}) || uow.committed {
				t.Fatalf("result=%#v err=%v committed=%v", result, err, uow.committed)
			}
			if stage != "commit" && tx.calls[len(tx.calls)-1] != stage {
				t.Fatalf("continued past failure: %v", tx.calls)
			}
		})
	}
}

func TestCreateExpenseRejectsOutOfRangeBalanceBeforeMarkersAndCompletion(t *testing.T) {
	tx, now := newExpenseStub(t)
	tx.outOfRange = true
	uow := &expenseUOWStub{tx: tx}
	result, err := NewExpenseService(uow, func() time.Time { return now }).CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
	var validation *ValidationError
	if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, map[string][]string{"amountMinor": {"invalid"}}) || result != (ExpenseResult{}) || uow.committed {
		t.Fatalf("result=%#v error=%v committed=%v", result, err, uow.committed)
	}
	if !reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id", "insert", "balance"}) {
		t.Fatalf("calls=%v", tx.calls)
	}
}

func TestCreateExpenseValidatesLockedReferences(t *testing.T) {
	for _, test := range []struct {
		name, field                         string
		account, foreign, archived, expense bool
	}{
		{name: "foreign account", field: "sourceAccountId", account: true, foreign: true},
		{name: "archived account", field: "sourceAccountId", account: true, archived: true},
		{name: "foreign category", field: "categoryId", foreign: true},
		{name: "archived category", field: "categoryId", archived: true},
		{name: "income category", field: "categoryId", expense: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newExpenseStub(t)
			owner := domain.UserID(expenseOwner)
			var archived *time.Time
			if test.foreign {
				owner = "other"
			}
			if test.archived {
				archived = &now
			}
			if test.account {
				a := tx.account
				tx.account, _ = domain.ReconstituteFinancialAccount(a.ID(), owner, a.Name(), a.Type(), a.OpeningBalanceMinor(), a.TrackingStartDate(), nil, archived, 1)
			} else {
				c := tx.category
				categoryType := c.Type()
				if test.expense {
					categoryType = domain.CategoryTypeIncome
				}
				tx.category, _ = domain.ReconstituteCategory(c.ID(), owner, categoryType, c.Name(), c.Color(), c.Icon(), c.IsSystemDefault(), nil, archived, 1)
			}
			uow := &expenseUOWStub{tx: tx}
			_, err := NewExpenseService(uow, func() time.Time { return now }).CreateExpense(context.Background(), expenseOwner, "intent-0123456789", validExpenseInput(now))
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[test.field]) == 0 || uow.committed || tx.saved.ID() != "" {
				t.Fatalf("err=%v calls=%v", err, tx.calls)
			}
		})
	}
}

func TestCreateExpenseSamplesClockAfterReferenceLocks(t *testing.T) {
	tx, now := newExpenseStub(t)
	input := validExpenseInput(now.Add(6 * time.Minute))
	clockCalls := 0
	service := NewExpenseService(&expenseUOWStub{tx: tx}, func() time.Time {
		clockCalls++
		if !reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id"}) {
			t.Fatalf("clock read before reference locks: %v", tx.calls)
		}
		return now.Add(2 * time.Minute)
	})
	if _, err := service.CreateExpense(context.Background(), expenseOwner, "intent-0123456789", input); err != nil || clockCalls != 1 {
		t.Fatalf("err=%v clock calls=%d", err, clockCalls)
	}
}

func newExpenseStub(t *testing.T) (*expenseTxStub, time.Time) {
	t.Helper()
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, 9, 28)
	account, err := domain.NewFinancialAccount(expenseAccount, expenseOwner, name, domain.AccountTypeCash, -1000, date)
	if err != nil {
		t.Fatal(err)
	}
	categoryName, _ := domain.NewCategoryName("Salary")
	category, err := domain.NewCategory(expenseCategory, expenseOwner, domain.CategoryTypeExpense, categoryName, "#737373", "circle", true)
	if err != nil {
		t.Fatal(err)
	}
	return &expenseTxStub{account: account, category: category, claimed: true}, now
}

type expenseUOWStub struct {
	tx        *expenseTxStub
	committed bool
	commitErr error
}

func (u *expenseUOWStub) WithinExpenseTransaction(ctx context.Context, fn func(ExpenseTransaction) (bool, error)) error {
	commit, err := fn(u.tx)
	if err != nil {
		return err
	}
	if commit {
		if u.commitErr != nil {
			return u.commitErr
		}
		u.committed = true
	}
	return nil
}

type expenseTxStub struct {
	calls      []string
	account    domain.FinancialAccount
	category   domain.Category
	saved      domain.Transaction
	claimed    bool
	request    idempotency.Request
	replay     idempotency.Record
	failAt     string
	failErr    error
	outOfRange bool
}

func (t *expenseTxStub) call(name string) error {
	t.calls = append(t.calls, name)
	if t.failAt == name {
		return t.failErr
	}
	return nil
}
func (t *expenseTxStub) Claim(_ context.Context, r idempotency.Request) (bool, error) {
	t.request = r
	err := t.call("claim")
	return t.claimed, err
}
func (t *expenseTxStub) Read(_ context.Context, _ idempotency.Request) (idempotency.Record, error) {
	return t.replay, t.call("read")
}
func (t *expenseTxStub) Complete(_ context.Context, _ idempotency.Request, r idempotency.Record) error {
	t.replay = r
	return t.call("complete")
}
func (t *expenseTxStub) LockAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (domain.FinancialAccount, error) {
	return t.account, t.call("account")
}
func (t *expenseTxStub) LockExpenseCategory(_ context.Context, _ domain.UserID, _ domain.CategoryID) (domain.Category, error) {
	return t.category, t.call("category")
}
func (t *expenseTxStub) NextTransactionID(context.Context) (domain.TransactionID, error) {
	return expenseID, t.call("id")
}
func (t *expenseTxStub) InsertExpense(_ context.Context, v domain.Transaction) error {
	t.saved = v
	return t.call("insert")
}
func (t *expenseTxStub) MarkExpenseReferencesUsed(_ context.Context, _ domain.Transaction) error {
	return t.call("markers")
}

func (t *expenseTxStub) AccountBalancesWithinRange(_ context.Context, owner domain.UserID, account domain.AccountID) (bool, error) {
	if owner != t.saved.OwnerID() || account != t.saved.SourceAccountID() {
		return false, errors.New("balance checked outside saved expense scope")
	}
	return !t.outOfRange, t.call("balance")
}
