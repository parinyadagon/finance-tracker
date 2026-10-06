package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func validFirstAccountInput() CreateFirstAccountInput {
	return CreateFirstAccountInput{
		Name:                "Cash",
		AccountType:         "cash",
		OpeningBalanceMinor: 0,
		TrackingStartDate:   "2026-09-22",
	}
}

type unitOfWorkStub struct {
	tx  *transactionStub
	err error
}

func (s *unitOfWorkStub) WithinTransaction(ctx context.Context, operation func(AccountTransaction) error) error {
	if s.err != nil {
		return s.err
	}
	return operation(s.tx)
}

type transactionStub struct {
	readResult     AccountResult
	calls          []string
	ownerID        domain.UserID
	categories     []CategorySeed
	account        AccountDraft
	exists         bool
	inserted       AccountResult
	lockedAccount  domain.FinancialAccount
	lockAccountErr error
	updatedAccount domain.FinancialAccount
}

func (s *transactionStub) ReadAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (AccountResult, error) {
	s.calls = append(s.calls, "read account")
	if s.readResult.ID != "" {
		return s.readResult, nil
	}
	account := s.lockedAccount
	if s.updatedAccount.ID() != "" {
		account = s.updatedAccount
	}
	return AccountResult{
		ID: string(account.ID()), Name: account.Name().Value(), AccountType: string(account.Type()),
		OpeningBalanceMinor: int64(account.OpeningBalanceMinor()), BalanceMinor: int64(account.OpeningBalanceMinor()),
		TrackingStartDate: account.TrackingStartDate().String(), Version: int32(account.Version()), HasBeenUsed: account.HasBeenUsed(),
	}, nil
}

func (s *transactionStub) LockOwner(_ context.Context, ownerID domain.UserID) error {
	s.calls = append(s.calls, "lock")
	s.ownerID = ownerID
	return nil
}

func (s *transactionStub) HasAnyAccount(_ context.Context, ownerID domain.UserID) (bool, error) {
	s.calls = append(s.calls, "exists")
	s.ownerID = ownerID
	return s.exists, nil
}

func (s *transactionStub) EnsureCategories(_ context.Context, ownerID domain.UserID, categories []CategorySeed) error {
	s.calls = append(s.calls, "ensure")
	s.ownerID = ownerID
	s.categories = append([]CategorySeed(nil), categories...)
	return nil
}

func (s *transactionStub) InsertAccount(_ context.Context, account AccountDraft) (AccountResult, error) {
	s.calls = append(s.calls, "insert")
	s.account = account
	return s.inserted, nil
}

func (s *transactionStub) LockAccount(_ context.Context, _ domain.UserID, _ domain.AccountID) (domain.FinancialAccount, error) {
	s.calls = append(s.calls, "lock account")
	return s.lockedAccount, s.lockAccountErr
}

func (s *transactionStub) UpdateAccount(_ context.Context, account domain.FinancialAccount) error {
	s.calls = append(s.calls, "update account")
	s.updatedAccount = account
	return nil
}

type accountReaderStub struct {
	ownerID  domain.UserID
	accounts []AccountResult
	err      error
}

func (s *accountReaderStub) ListActiveAccounts(_ context.Context, ownerID domain.UserID) ([]AccountResult, error) {
	s.ownerID = ownerID
	return s.accounts, s.err
}
