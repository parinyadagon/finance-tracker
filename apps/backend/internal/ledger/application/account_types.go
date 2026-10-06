package application

import (
	"finance-tracker/apps/api/internal/ledger/domain"
)

type CreateFirstAccountInput struct {
	Name                string
	AccountType         string
	OpeningBalanceMinor int64
	TrackingStartDate   string
}

type CreateAccountInput = CreateFirstAccountInput

type UpdateAccountInput struct {
	CreateAccountInput
	Version int32
}

type AccountDraft struct {
	OwnerID             domain.UserID
	Name                domain.AccountName
	AccountType         domain.AccountType
	OpeningBalanceMinor domain.OpeningBalanceMinor
	TrackingStartDate   domain.LocalDate
}

type AccountResult struct {
	HasBeenUsed         bool
	ID                  string
	Name                string
	AccountType         string
	OpeningBalanceMinor int64
	BalanceMinor        int64
	TrackingStartDate   string
	Version             int32
}
