package domain

import "errors"

var (
	ErrAccountHasBeenUsed       = errors.New("account has been used")
	ErrInvalidAmount            = errors.New("invalid transaction amount")
	ErrInvalidTransactionNote   = errors.New("invalid transaction note")
	ErrInvalidIncomeReference   = errors.New("invalid Income account or category reference")
	ErrInvalidExpenseReference  = errors.New("invalid Expense account or category reference")
	ErrInvalidOccurredAt        = errors.New("invalid transaction occurrence time")
	ErrInvalidID                = errors.New("invalid identifier")
	ErrInvalidVersion           = errors.New("invalid version")
	ErrInvalidAccountName       = errors.New("invalid account name")
	ErrInvalidCategoryName      = errors.New("invalid category name")
	ErrInvalidAccountType       = errors.New("invalid account type")
	ErrInvalidCategoryType      = errors.New("invalid category type")
	ErrInvalidCategoryColor     = errors.New("invalid category color")
	ErrInvalidCategoryIcon      = errors.New("invalid category icon")
	ErrInvalidTrackingStartDate = errors.New("invalid tracking start date")
	ErrInvalidFinancialAccount  = errors.New("invalid financial account")
	ErrAccountVersionConflict   = errors.New("account version conflict")
	ErrOpeningBalanceLocked     = errors.New("opening balance and tracking date are locked")
	ErrInvalidCategory          = errors.New("invalid category")
)
