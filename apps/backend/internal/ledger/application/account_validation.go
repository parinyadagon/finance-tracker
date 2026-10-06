package application

import (
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func newAccountDraft(rawUserID string, input CreateAccountInput) (AccountDraft, error) {
	ownerID, ownerErr := validatedOwnerID(rawUserID)
	name, nameErr := domain.NewAccountName(input.Name)
	accountType, typeErr := domain.ParseAccountType(input.AccountType)
	trackingStartDate, dateErr := parseLocalDate(input.TrackingStartDate)
	fieldErrors := make(map[string][]string)
	if ownerErr != nil {
		fieldErrors["userId"] = []string{"invalid"}
	}
	if nameErr != nil {
		fieldErrors["name"] = []string{"invalid"}
	}
	if typeErr != nil {
		fieldErrors["accountType"] = []string{"invalid"}
	}
	if dateErr != nil {
		fieldErrors["trackingStartDate"] = []string{"invalid"}
	}
	if len(fieldErrors) > 0 {
		return AccountDraft{}, &ValidationError{FieldErrors: fieldErrors}
	}
	return AccountDraft{
		OwnerID: ownerID, Name: name, AccountType: accountType,
		OpeningBalanceMinor: domain.NewOpeningBalanceMinor(input.OpeningBalanceMinor),
		TrackingStartDate:   trackingStartDate,
	}, nil
}

func parseLocalDate(raw string) (domain.LocalDate, error) {
	parsed, err := time.Parse("2006-01-02", raw)
	if err != nil || parsed.Format("2006-01-02") != raw {
		return domain.LocalDate{}, domain.ErrInvalidTrackingStartDate
	}
	return domain.NewLocalDate(parsed.Year(), parsed.Month(), parsed.Day())
}
