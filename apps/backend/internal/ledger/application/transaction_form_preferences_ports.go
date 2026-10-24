package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type FormPreferencesReader interface {
	ReadFormPreferences(context.Context, domain.UserID, domain.TransactionType) (FormPreferencesResult, error)
}
