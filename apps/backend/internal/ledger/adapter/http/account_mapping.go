package ledgerhttp

import (
	"net/http"
	"strconv"

	ledgerapplication "finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"
)

func accountInput(name, accountType, openingBalanceMinor, trackingStartDate string) (ledgerapplication.CreateAccountInput, error) {
	openingBalance, err := strconv.ParseInt(openingBalanceMinor, 10, 64)
	if err != nil {
		return ledgerapplication.CreateAccountInput{}, httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", map[string][]string{
			"openingBalanceMinor": {"invalid"},
		})
	}
	return ledgerapplication.CreateAccountInput{
		Name: name, AccountType: accountType,
		OpeningBalanceMinor: openingBalance, TrackingStartDate: trackingStartDate,
	}, nil
}

func accountSummary(result ledgerapplication.AccountResult) AccountSummaryResponse {
	return AccountSummaryResponse{
		HasBeenUsed: result.HasBeenUsed,
		ID:          result.ID, Name: result.Name, Type: result.AccountType,
		OpeningBalanceMinor: strconv.FormatInt(result.OpeningBalanceMinor, 10),
		BalanceMinor:        strconv.FormatInt(result.BalanceMinor, 10),
		TrackingStartDate:   result.TrackingStartDate, Version: result.Version,
	}
}
