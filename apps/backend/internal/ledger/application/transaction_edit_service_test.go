package application

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

const editAccount = "10000000-0000-0000-0000-000000000000"
const editCategory = "20000000-0000-0000-0000-000000000000"

func editPtr(s string) *string { return &s }

type editStub struct {
	current, fresh                  TransactionDetailResult
	accounts                        map[domain.AccountID]domain.FinancialAccount
	categories                      map[domain.CategoryID]domain.Category
	calls                           []string
	saved                           domain.Transaction
	fail                            string
	withinRange, matched, committed bool
}

func (s *editStub) step(name string) error {
	s.calls = append(s.calls, name)
	if s.fail == name {
		return errors.New("test failure")
	}
	return nil
}
func (s *editStub) WithinTransactionEdit(ctx context.Context, f func(TransactionEditTransaction) error) error {
	if err := s.step("begin"); err != nil {
		return err
	}
	if err := f(s); err != nil {
		return err
	}
	if err := s.step("commit"); err != nil {
		return err
	}
	s.committed = true
	return nil
}
func (s *editStub) ReadTransaction(_ context.Context, _ domain.UserID, _ domain.TransactionID) (TransactionDetailResult, error) {
	return s.current, s.step("read")
}
func (s *editStub) ReadTransactionForUpdate(_ context.Context, _ domain.UserID, _ domain.TransactionID) (TransactionDetailResult, error) {
	return s.fresh, s.step("fresh")
}
func (s *editStub) LockEditAccount(_ context.Context, _ domain.UserID, id domain.AccountID) (domain.FinancialAccount, error) {
	if s.fail == "missing-account:"+string(id) {
		return domain.FinancialAccount{}, ErrAccountNotFound
	}
	return s.accounts[id], s.step("account:" + string(id))
}
func (s *editStub) LockEditCategory(_ context.Context, _ domain.UserID, id domain.CategoryID) (domain.Category, error) {
	if s.fail == "missing-category:"+string(id) {
		return domain.Category{}, ErrCategoryNotFound
	}
	return s.categories[id], s.step("category:" + string(id))
}
func (s *editStub) UpdateTransaction(_ context.Context, t domain.Transaction) (bool, error) {
	s.saved = t
	return s.matched, s.step("update")
}
func (s *editStub) AccountBalancesWithinRange(_ context.Context, _ domain.UserID, id domain.AccountID) (bool, error) {
	return s.withinRange, s.step("balance:" + string(id))
}
func (s *editStub) MarkEditedReferencesUsed(_ context.Context, _ domain.Transaction) error {
	return s.step("markers")
}

func newEditStub(t *testing.T) (*editStub, UpdateTransactionInput, time.Time) {
	t.Helper()
	tx, now := newIncomeStub(t)
	name, _ := domain.NewAccountName("New")
	date, _ := domain.NewLocalDate(2026, 9, 28)
	a, _ := domain.NewFinancialAccount(domain.AccountID(editAccount), incomeOwner, name, domain.AccountTypeCash, 0, date)
	cn, _ := domain.NewCategoryName("Food")
	c, _ := domain.NewCategory(domain.CategoryID(editCategory), incomeOwner, domain.CategoryTypeExpense, cn, "#737373", "circle", false)
	current := TransactionDetailResult{TransactionResult: TransactionResult{ID: incomeID, Type: "income", AmountMinor: 100, DestinationAccountID: editPtr(incomeAccount), CategoryID: editPtr(incomeCategory), OccurredAt: now, Version: 1}}
	s := &editStub{current: current, fresh: current, accounts: map[domain.AccountID]domain.FinancialAccount{domain.AccountID(incomeAccount): tx.account, domain.AccountID(editAccount): a}, categories: map[domain.CategoryID]domain.Category{domain.CategoryID(incomeCategory): tx.category, domain.CategoryID(editCategory): c}, withinRange: true, matched: true}
	return s, UpdateTransactionInput{Type: "expense", SourceAccountID: editAccount, CategoryID: editCategory, AmountMinor: 150, Note: " Cafe\u0301 ", OccurredAt: now, Version: 1}, now
}

func TestTransactionEditServiceLocksUnionBeforeFreshReadAndCommit(t *testing.T) {
	s, input, now := newEditStub(t)
	result, err := NewTransactionEditService(s, s, func() time.Time { return now }).UpdateTransaction(context.Background(), incomeOwner, incomeID, input)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"begin", "read", "account:" + editAccount, "account:" + incomeAccount, "category:" + editCategory, "category:" + incomeCategory, "fresh", "update", "balance:" + editAccount, "balance:" + incomeAccount, "markers", "read", "commit"}
	if !s.committed || !reflect.DeepEqual(s.calls, want) || s.saved.ID() != incomeID || s.saved.Version() != 2 || s.saved.Note().Value() != "Café" || result.ID != incomeID {
		t.Fatalf("calls=%v saved=%#v result=%#v", s.calls, s.saved, result)
	}
}

func TestTransactionEditServicePreservesAtomicityOnFailure(t *testing.T) {
	for _, tc := range []struct {
		name     string
		change   func(*editStub, *UpdateTransactionInput)
		field    string
		conflict bool
	}{
		{"version", func(s *editStub, _ *UpdateTransactionInput) { s.fresh.Version = 2 }, "", true},
		{"moved while waiting", func(s *editStub, _ *UpdateTransactionInput) { s.fresh.DestinationAccountID = editPtr(editAccount) }, "", true},
		{"conditional write lost", func(s *editStub, _ *UpdateTransactionInput) { s.matched = false }, "", true},
		{"type", func(_ *editStub, i *UpdateTransactionInput) { i.Type = "adjustment" }, "type", false},
		{"old adjustment", func(s *editStub, _ *UpdateTransactionInput) { s.current.Type = "adjustment" }, "type", false},
		{"amount", func(_ *editStub, i *UpdateTransactionInput) { i.AmountMinor = 0 }, "amountMinor", false},
		{"wrong shape", func(_ *editStub, i *UpdateTransactionInput) { i.DestinationAccountID = incomeAccount }, "destinationAccountId", false},
		{"bad UUID", func(_ *editStub, i *UpdateTransactionInput) { i.CategoryID = "bad" }, "categoryId", false},
		{"bad version", func(_ *editStub, i *UpdateTransactionInput) { i.Version = 0 }, "version", false},
		{"future", func(_ *editStub, i *UpdateTransactionInput) { i.OccurredAt = i.OccurredAt.Add(6 * time.Minute) }, "occurredAt", false},
		{"range", func(s *editStub, _ *UpdateTransactionInput) { s.withinRange = false }, "amountMinor", false},
		{"write failure", func(s *editStub, _ *UpdateTransactionInput) { s.fail = "update" }, "", false},
		{"read failure", func(s *editStub, _ *UpdateTransactionInput) { s.fail = "read" }, "", false},
		{"balance failure", func(s *editStub, _ *UpdateTransactionInput) { s.fail = "balance:" + incomeAccount }, "", false},
		{"markers failure", func(s *editStub, _ *UpdateTransactionInput) { s.fail = "markers" }, "", false},
		{"commit failure", func(s *editStub, _ *UpdateTransactionInput) { s.fail = "commit" }, "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, i, now := newEditStub(t)
			tc.change(s, &i)
			result, err := NewTransactionEditService(s, s, func() time.Time { return now }).UpdateTransaction(context.Background(), incomeOwner, incomeID, i)
			if err == nil || s.committed || result.ID != "" {
				t.Fatalf("result=%#v err=%v committed=%v", result, err, s.committed)
			}
			if tc.field != "" {
				var v *ValidationError
				if !errors.As(err, &v) || len(v.FieldErrors[tc.field]) == 0 {
					t.Fatalf("validation=%v", err)
				}
			}
			if tc.conflict {
				var c *TransactionConflictError
				if !errors.As(err, &c) || c.Current.ID != incomeID {
					t.Fatalf("conflict=%v", err)
				}
			}
		})
	}
}

func (s *editStub) UpdateAdjustmentReason(ctx context.Context, transaction domain.Transaction) (bool, error) {
	return s.UpdateTransaction(ctx, transaction)
}
