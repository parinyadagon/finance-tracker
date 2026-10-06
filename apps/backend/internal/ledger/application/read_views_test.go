package application

import (
	"context"
	"errors"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestAccountListPreservesLedgerDerivedBalance(t *testing.T) {
	reader := &accountReaderStub{accounts: []AccountResult{{ID: "account-1", OpeningBalanceMinor: 100000, BalanceMinor: 150000}}}
	accounts, err := NewAccountService(nil, reader).ListActiveAccounts(context.Background(), "owner-1")
	if err != nil || len(accounts) != 1 || accounts[0].BalanceMinor != 150000 {
		t.Fatalf("accounts=%#v err=%v", accounts, err)
	}
}

type transactionReaderStub struct {
	owner domain.UserID
	limit int
	err   error
}

func (s *transactionReaderStub) ListActiveIncomeCategories(_ context.Context, owner domain.UserID) ([]CategoryResult, error) {
	s.owner = owner
	return []CategoryResult{{ID: "category-1", Name: "เงินเดือน"}}, s.err
}
func (s *transactionReaderStub) ListActiveExpenseCategories(_ context.Context, owner domain.UserID) ([]CategoryResult, error) {
	s.owner = owner
	return []CategoryResult{{ID: "category-1", Name: "อาหาร"}}, s.err
}
func (s *transactionReaderStub) ListRecentTransactions(_ context.Context, owner domain.UserID, limit int) ([]TransactionResult, error) {
	s.owner = owner
	s.limit = limit
	return []TransactionResult{{ID: "income-1", AmountMinor: 50000}}, s.err
}

func TestReadViewsScopeOwnerAndBoundRecentResults(t *testing.T) {
	reader := &transactionReaderStub{}
	service := NewReadService(reader)
	categories, err := service.ListActiveIncomeCategories(context.Background(), "owner-1")
	if err != nil || len(categories) != 1 || reader.owner != "owner-1" {
		t.Fatalf("categories=%v err=%v", categories, err)
	}
	transactions, err := service.ListRecentTransactions(context.Background(), "owner-2")
	if err != nil || len(transactions) != 1 || reader.owner != "owner-2" || reader.limit != 20 {
		t.Fatalf("transactions=%v reader=%#v err=%v", transactions, reader, err)
	}
	reader.owner = ""
	_, err = service.ListRecentTransactions(context.Background(), "")
	if err == nil || reader.owner != "" {
		t.Fatalf("invalid owner reached query: %#v err=%v", reader, err)
	}
	reader.err = errors.New("query unavailable")
	_, err = service.ListActiveIncomeCategories(context.Background(), "owner-1")
	if !errors.Is(err, reader.err) {
		t.Fatalf("query error=%v", err)
	}
}

func TestUsedAccountUpdateAndConflictKeepDerivedBalance(t *testing.T) {
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, time.September, 21)
	used := time.Date(2026, 9, 22, 0, 0, 0, 0, time.UTC)
	account, _ := domain.ReconstituteFinancialAccount("account-1", "owner-1", name, domain.AccountTypeCash, 100000, date, &used, nil, 1)
	tx := &transactionStub{lockedAccount: account, readResult: AccountResult{ID: "account-1", Name: "Cash", AccountType: "cash", OpeningBalanceMinor: 100000, BalanceMinor: 150000, TrackingStartDate: "2026-09-21", Version: 1, HasBeenUsed: true}}
	service := NewAccountService(&unitOfWorkStub{tx: tx}, nil)
	input := UpdateAccountInput{CreateAccountInput: CreateAccountInput{Name: "Savings", AccountType: "bank", OpeningBalanceMinor: 100000, TrackingStartDate: "2026-09-21"}, Version: 1}
	result, err := service.UpdateAccount(context.Background(), "owner-1", "account-1", input)
	if err != nil || result.BalanceMinor != 150000 || !result.HasBeenUsed {
		t.Fatalf("result=%#v err=%v", result, err)
	}
	input.Version = 2
	_, err = service.UpdateAccount(context.Background(), "owner-1", "account-1", input)
	var conflict *AccountConflictError
	if !errors.As(err, &conflict) || conflict.Current.BalanceMinor != 150000 || !conflict.Current.HasBeenUsed {
		t.Fatalf("conflict=%#v err=%v", conflict, err)
	}
}
