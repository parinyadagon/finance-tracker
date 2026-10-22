package application

import (
	"finance-tracker/apps/api/internal/ledger/domain"
)

func validatedOwnerID(raw string) (domain.UserID, error) {
	ownerID, err := domain.NewUserID(raw)
	if err != nil {
		return "", &ValidationError{FieldErrors: map[string][]string{"userId": {"invalid"}}}
	}
	return ownerID, nil
}

func validatedUUIDOwnerID(raw string) (domain.UserID, error) {
	owner, ok := canonicalUUID(raw)
	if !ok {
		return "", &ValidationError{FieldErrors: map[string][]string{"userId": {"invalid"}}}
	}
	return domain.UserID(owner), nil
}
