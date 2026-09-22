package domain

import "errors"

var (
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
	ErrInvalidCategory          = errors.New("invalid category")
)
