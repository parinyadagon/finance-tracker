package application

import (
	"errors"
)

var (
	ErrOnboardingAlreadyCompleted = errors.New("onboarding already completed")
	ErrOnboardingRequired         = errors.New("onboarding required")
	ErrAccountNameConflict        = errors.New("account name conflict")
	ErrAccountNotFound            = errors.New("account not found")
)

type AccountConflictError struct {
	Current AccountResult
}

func (e *AccountConflictError) Error() string { return "account version conflict" }

type ValidationError struct {
	FieldErrors map[string][]string
}

func (e *ValidationError) Error() string { return "ledger validation failed" }

var ErrIdempotencyConflict = errors.New("idempotency conflict")
var ErrCategoryNotFound = errors.New("category not found")
