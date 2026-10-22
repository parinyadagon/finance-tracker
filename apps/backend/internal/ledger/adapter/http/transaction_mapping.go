package ledgerhttp

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/httpapi"

	"github.com/labstack/echo/v5"
)

func transactionSummary(t application.TransactionResult) TransactionSummaryResponse {
	return TransactionSummaryResponse{ID: t.ID, Type: t.Type, AmountMinor: strconv.FormatInt(t.AmountMinor, 10),
		SourceAccountID: t.SourceAccountID, SourceAccountName: t.SourceAccountName, DestinationAccountID: t.DestinationAccountID, DestinationAccountName: t.DestinationAccountName,
		CategoryID: t.CategoryID, CategoryName: t.CategoryName, Note: t.Note, OccurredAt: t.OccurredAt.UTC().Format(time.RFC3339Nano), Version: t.Version}
}

func transactionDetail(t application.TransactionDetailResult) TransactionDetailResponse {
	return TransactionDetailResponse{TransactionSummaryResponse: transactionSummary(t.TransactionResult), SourceAccountArchived: t.SourceAccountArchived, DestinationAccountArchived: t.DestinationAccountArchived, CategoryArchived: t.CategoryArchived}
}

func publicTransactionEditError(err error) error {
	if errors.Is(err, application.ErrTransactionNotFound) {
		return echo.ErrNotFound
	}
	var validation *application.ValidationError
	if errors.As(err, &validation) {
		fields := map[string][]string{}
		for k, v := range validation.FieldErrors {
			switch k {
			case "type", "sourceAccountId", "destinationAccountId", "categoryId", "amountMinor", "note", "occurredAt", "version":
				fields[k] = append([]string(nil), v...)
			}
		}
		return httpapi.NewPublicError(http.StatusUnprocessableEntity, "VALIDATION_ERROR", fields)
	}
	return err
}
