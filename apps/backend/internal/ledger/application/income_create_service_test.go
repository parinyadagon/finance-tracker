package application

import (
	"context"
	"crypto/sha256"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

const incomeOwner = "00000000-0000-0000-0000-000000000001"
const incomeAccount = "10000000-0000-0000-0000-000000000001"
const incomeCategory = "20000000-0000-0000-0000-000000000001"
const incomeID = "30000000-0000-0000-0000-000000000001"

func TestIncomeCanonicalPayloadHashRemainsStable(t *testing.T) {
	tx, now := newIncomeStub(t)
	_, err := NewIncomeService(&incomeUOWStub{tx: tx}, func() time.Time { return now }).CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
	if err != nil {
		t.Fatal(err)
	}
	// Existing committed Income records must replay after sharing creation logic.
	payload := []byte(`{"destinationAccountId":"10000000-0000-0000-0000-000000000001","categoryId":"20000000-0000-0000-0000-000000000001","amountMinor":100,"note":"Café","occurredAt":"2026-09-28T12:00:00Z"}`)
	if tx.request.Hash != sha256.Sum256(payload) {
		t.Fatalf("Income canonical hash changed: %x", tx.request.Hash)
	}
}

func TestCreateIncomeCommitsClaimMutationMarkersAndReplay(t *testing.T) {
	tx, now := newIncomeStub(t)
	uow := &incomeUOWStub{tx: tx}
	service := NewIncomeService(uow, func() time.Time { return now })
	result, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
	if err != nil {
		t.Fatal(err)
	}
	if result != (IncomeResult{ID: incomeID, Version: 1}) || !uow.committed ||
		!reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id", "insert", "balance", "markers", "complete"}) {
		t.Fatalf("result=%#v committed=%v calls=%v", result, uow.committed, tx.calls)
	}
	if tx.saved.OwnerID() != incomeOwner || tx.saved.Note().Value() != "Café" || tx.saved.AmountMinor() != 100 ||
		tx.request.UserID != incomeOwner || tx.request.Operation != "create_income" || tx.request.Key != "intent-0123456789" ||
		tx.request.Hash == ([32]byte{}) || (tx.replay.ResourceID == nil || *tx.replay.ResourceID != incomeID) || string(tx.replay.Metadata) != "{\"id\":\""+incomeID+"\",\"version\":1}" {
		t.Fatalf("saved=%#v request=%#v replay=%#v", tx.saved, tx.request, tx.replay)
	}
}

func validIncomeInput(now time.Time) CreateIncomeInput {
	return CreateIncomeInput{DestinationAccountID: incomeAccount, CategoryID: incomeCategory, AmountMinor: 100, Note: " Cafe\u0301 ", OccurredAt: now}
}

func TestCreateIncomeReplaysCanonicalPayloadWithoutLocks(t *testing.T) {
	tx, now := newIncomeStub(t)
	uow := &incomeUOWStub{tx: tx}
	service := NewIncomeService(uow, func() time.Time { return now })
	first, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
	if err != nil {
		t.Fatal(err)
	}
	tx.claimed = false
	tx.calls = nil
	uow.committed = false
	input := validIncomeInput(now.In(time.FixedZone("Bangkok", 7*3600)))
	input.Note = "Café"
	again, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", input)
	if err != nil || again != first || uow.committed || !reflect.DeepEqual(tx.calls, []string{"claim", "read"}) {
		t.Fatalf("replay=%#v err=%v committed=%v calls=%v", again, err, uow.committed, tx.calls)
	}
}

func TestCreateIncomeRejectsInvalidInputBeforeOpeningTransaction(t *testing.T) {
	for _, test := range []struct {
		name, field string
		change      func(*CreateIncomeInput, *string, *string)
	}{
		{"owner", "userId", func(_ *CreateIncomeInput, user, _ *string) { *user = "invalid" }},
		{"account", "destinationAccountId", func(i *CreateIncomeInput, _, _ *string) { i.DestinationAccountID = "invalid" }},
		{"extra UUID separators", "destinationAccountId", func(i *CreateIncomeInput, _, _ *string) {
			i.DestinationAccountID = "10000000-0000-0000-0000-0000000000--"
		}},
		{"category", "categoryId", func(i *CreateIncomeInput, _, _ *string) { i.CategoryID = "invalid" }},
		{"zero amount", "amountMinor", func(i *CreateIncomeInput, _, _ *string) { i.AmountMinor = 0 }},
		{"negative amount", "amountMinor", func(i *CreateIncomeInput, _, _ *string) { i.AmountMinor = -1 }},
		{"large amount", "amountMinor", func(i *CreateIncomeInput, _, _ *string) { i.AmountMinor = 100000000000000 }},
		{"note", "note", func(i *CreateIncomeInput, _, _ *string) { i.Note = strings.Repeat("ก", 501) }},
		{"empty time", "occurredAt", func(i *CreateIncomeInput, _, _ *string) { i.OccurredAt = time.Time{} }},
		{"unrepresentable time", "occurredAt", func(i *CreateIncomeInput, _, _ *string) { i.OccurredAt = time.Date(10000, 1, 1, 0, 0, 0, 0, time.UTC) }},
		{"short key", "idempotencyKey", func(_ *CreateIncomeInput, _, key *string) { *key = "short" }},
		{"long key", "idempotencyKey", func(_ *CreateIncomeInput, _, key *string) { *key = strings.Repeat("a", 129) }},
		{"nonascii key", "idempotencyKey", func(_ *CreateIncomeInput, _, key *string) { *key = strings.Repeat("ก", 16) }},
		{"space key", "idempotencyKey", func(_ *CreateIncomeInput, _, key *string) { *key = "intent-012345678 " }},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newIncomeStub(t)
			input := validIncomeInput(now)
			user, key := incomeOwner, "intent-0123456789"
			test.change(&input, &user, &key)
			_, err := NewIncomeService(&incomeUOWStub{tx: tx}, func() time.Time { return now }).CreateIncome(context.Background(), user, key, input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[test.field]) == 0 || len(tx.calls) > 0 {
				t.Fatalf("err=%v calls=%v", err, tx.calls)
			}
		})
	}
}

func TestCreateIncomeRejectsOccurrenceAgainstLockedAccountAndCurrentClock(t *testing.T) {
	for _, test := range []struct {
		name string
		at   func(time.Time) time.Time
	}{
		{"before tracking", func(_ time.Time) time.Time { return time.Date(2026, 9, 27, 16, 59, 59, 0, time.UTC) }},
		{"too far ahead", func(now time.Time) time.Time { return now.Add(5*time.Minute + time.Nanosecond) }},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newIncomeStub(t)
			uow := &incomeUOWStub{tx: tx}
			input := validIncomeInput(now)
			input.OccurredAt = test.at(now)
			_, err := NewIncomeService(uow, func() time.Time { return now }).CreateIncome(context.Background(), incomeOwner, "intent-0123456789", input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors["occurredAt"]) == 0 || uow.committed || tx.saved.ID() != "" {
				t.Fatalf("err=%v committed=%v saved=%#v", err, uow.committed, tx.saved)
			}
		})
	}
}

func TestCreateIncomeConflictAndReplayFailuresDoNotMutate(t *testing.T) {
	for _, test := range []struct {
		name   string
		change func(*incomeTxStub)
		want   error
	}{
		{"different hash", func(tx *incomeTxStub) { tx.replay.Hash[0] ^= 0xff }, ErrIdempotencyConflict},
		{"bad metadata", func(tx *incomeTxStub) { tx.replay.Metadata = []byte(`{`) }, nil},
		{"wrong resource", func(tx *incomeTxStub) { wrong := "another"; tx.replay.ResourceID = &wrong }, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newIncomeStub(t)
			uow := &incomeUOWStub{tx: tx}
			service := NewIncomeService(uow, func() time.Time { return now })
			if _, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now)); err != nil {
				t.Fatal(err)
			}
			tx.calls = nil
			tx.claimed = false
			uow.committed = false
			test.change(tx)
			result, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
			if err == nil || (test.want != nil && !errors.Is(err, test.want)) || result != (IncomeResult{}) || uow.committed || !reflect.DeepEqual(tx.calls, []string{"claim", "read"}) {
				t.Fatalf("result=%#v err=%v calls=%v", result, err, tx.calls)
			}
		})
	}
}

func TestCreateIncomeReturnsNoSuccessWhenAnyStageOrCommitFails(t *testing.T) {
	for _, stage := range []string{"claim", "account", "category", "id", "insert", "balance", "markers", "complete", "commit"} {
		t.Run(stage, func(t *testing.T) {
			tx, now := newIncomeStub(t)
			uow := &incomeUOWStub{tx: tx}
			fault := errors.New("injected failure")
			if stage == "commit" {
				uow.commitErr = fault
			} else {
				tx.failAt = stage
				tx.failErr = fault
			}
			result, err := NewIncomeService(uow, func() time.Time { return now }).CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
			if !errors.Is(err, fault) || result != (IncomeResult{}) || uow.committed {
				t.Fatalf("result=%#v err=%v committed=%v", result, err, uow.committed)
			}
			if stage != "commit" && tx.calls[len(tx.calls)-1] != stage {
				t.Fatalf("continued past failure: %v", tx.calls)
			}
		})
	}
}

func TestCreateIncomeRejectsOutOfRangeBalanceBeforeMarkersAndCompletion(t *testing.T) {
	tx, now := newIncomeStub(t)
	tx.outOfRange = true
	uow := &incomeUOWStub{tx: tx}
	result, err := NewIncomeService(uow, func() time.Time { return now }).CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
	var validation *ValidationError
	if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, map[string][]string{"amountMinor": {"invalid"}}) || result != (IncomeResult{}) || uow.committed {
		t.Fatalf("result=%#v error=%v committed=%v", result, err, uow.committed)
	}
	if !reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id", "insert", "balance"}) {
		t.Fatalf("calls=%v", tx.calls)
	}
}

func TestCreateIncomeValidatesLockedReferences(t *testing.T) {
	for _, test := range []struct {
		name, field                         string
		account, foreign, archived, expense bool
	}{
		{name: "foreign account", field: "destinationAccountId", account: true, foreign: true},
		{name: "archived account", field: "destinationAccountId", account: true, archived: true},
		{name: "foreign category", field: "categoryId", foreign: true},
		{name: "archived category", field: "categoryId", archived: true},
		{name: "expense category", field: "categoryId", expense: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			tx, now := newIncomeStub(t)
			owner := domain.UserID(incomeOwner)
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
					categoryType = domain.CategoryTypeExpense
				}
				tx.category, _ = domain.ReconstituteCategory(c.ID(), owner, categoryType, c.Name(), c.Color(), c.Icon(), c.IsSystemDefault(), nil, archived, 1)
			}
			uow := &incomeUOWStub{tx: tx}
			_, err := NewIncomeService(uow, func() time.Time { return now }).CreateIncome(context.Background(), incomeOwner, "intent-0123456789", validIncomeInput(now))
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[test.field]) == 0 || uow.committed || tx.saved.ID() != "" {
				t.Fatalf("err=%v calls=%v", err, tx.calls)
			}
		})
	}
}

func TestCreateIncomeSamplesClockAfterReferenceLocks(t *testing.T) {
	tx, now := newIncomeStub(t)
	input := validIncomeInput(now.Add(6 * time.Minute))
	clockCalls := 0
	service := NewIncomeService(&incomeUOWStub{tx: tx}, func() time.Time {
		clockCalls++
		if !reflect.DeepEqual(tx.calls, []string{"claim", "account", "category", "id"}) {
			t.Fatalf("clock read before reference locks: %v", tx.calls)
		}
		return now.Add(2 * time.Minute)
	})
	if _, err := service.CreateIncome(context.Background(), incomeOwner, "intent-0123456789", input); err != nil || clockCalls != 1 {
		t.Fatalf("err=%v clock calls=%d", err, clockCalls)
	}
}

func newIncomeStub(t *testing.T) (*incomeTxStub, time.Time) {
	t.Helper()
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, 9, 28)
	account, err := domain.NewFinancialAccount(incomeAccount, incomeOwner, name, domain.AccountTypeCash, -1000, date)
	if err != nil {
		t.Fatal(err)
	}
	categoryName, _ := domain.NewCategoryName("Salary")
	category, err := domain.NewCategory(incomeCategory, incomeOwner, domain.CategoryTypeIncome, categoryName, "#737373", "circle", true)
	if err != nil {
		t.Fatal(err)
	}
	return &incomeTxStub{account: account, category: category, claimed: true}, now
}

type incomeUOWStub struct {
	tx        *incomeTxStub
	committed bool
	commitErr error
}

func (u *incomeUOWStub) WithinIncomeTransaction(ctx context.Context, fn func(IncomeTransaction) (bool, error)) error {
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

type incomeTxStub struct {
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

func (t *incomeTxStub) call(name string) error {
	t.calls = append(t.calls, name)
	if t.failAt == name {
		return t.failErr
	}
	return nil
}
func (t *incomeTxStub) Claim(_ context.Context, r idempotency.Request) (bool, error) {
	t.request = r
	err := t.call("claim")
	return t.claimed, err
}
func (t *incomeTxStub) Read(_ context.Context, _ idempotency.Request) (idempotency.Record, error) {
	return t.replay, t.call("read")
}
func (t *incomeTxStub) Complete(_ context.Context, _ idempotency.Request, r idempotency.Record) error {
	t.replay = r
	return t.call("complete")
}
func (t *incomeTxStub) LockAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (domain.FinancialAccount, error) {
	return t.account, t.call("account")
}
func (t *incomeTxStub) LockIncomeCategory(_ context.Context, _ domain.UserID, _ domain.CategoryID) (domain.Category, error) {
	return t.category, t.call("category")
}
func (t *incomeTxStub) NextTransactionID(context.Context) (domain.TransactionID, error) {
	return incomeID, t.call("id")
}
func (t *incomeTxStub) InsertIncome(_ context.Context, v domain.Transaction) error {
	t.saved = v
	return t.call("insert")
}
func (t *incomeTxStub) MarkIncomeReferencesUsed(_ context.Context, _ domain.Transaction) error {
	return t.call("markers")
}

func (t *incomeTxStub) AccountBalancesWithinRange(_ context.Context, owner domain.UserID, account domain.AccountID) (bool, error) {
	if owner != t.saved.OwnerID() || account != t.saved.DestinationAccountID() {
		return false, errors.New("balance checked outside saved income scope")
	}
	return !t.outOfRange, t.call("balance")
}
