package application

import (
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type transactionFields struct {
	Type, SourceAccountID, DestinationAccountID, CategoryID string
	AmountMinor                                             int64
	Note                                                    string
	OccurredAt                                              time.Time
}

func validateTransactionFields(input transactionFields) (transactionFields, domain.TransactionNote, map[string][]string) {
	fields := map[string][]string{}
	if input.Type != "income" && input.Type != "expense" && input.Type != "transfer" {
		fields["type"] = []string{"invalid"}
	}
	account, field := input.DestinationAccountID, "destinationAccountId"
	if input.Type == "expense" {
		account, field = input.SourceAccountID, "sourceAccountId"
	}
	if id, ok := canonicalUUID(account); !ok {
		fields[field] = []string{"invalid"}
	} else if input.Type == "expense" {
		input.SourceAccountID = id
	} else {
		input.DestinationAccountID = id
	}
	if input.Type == "transfer" {
		if id, ok := canonicalUUID(input.SourceAccountID); !ok {
			fields["sourceAccountId"] = []string{"invalid"}
		} else {
			input.SourceAccountID = id
		}
		if input.SourceAccountID == input.DestinationAccountID {
			fields["destinationAccountId"] = []string{"invalid"}
		}
	}
	if input.Type == "income" && input.SourceAccountID != "" {
		fields["sourceAccountId"] = []string{"invalid"}
	}
	if input.Type == "expense" && input.DestinationAccountID != "" {
		fields["destinationAccountId"] = []string{"invalid"}
	}
	if input.Type == "transfer" {
		if input.CategoryID != "" {
			fields["categoryId"] = []string{"invalid"}
		}
	} else if id, ok := canonicalUUID(input.CategoryID); !ok {
		fields["categoryId"] = []string{"invalid"}
	} else {
		input.CategoryID = id
	}
	if !domain.AmountMinor(input.AmountMinor).Valid() {
		fields["amountMinor"] = []string{"invalid"}
	}
	note, err := domain.NewTransactionNote(input.Note)
	if err != nil {
		fields["note"] = []string{"invalid"}
	}
	input.OccurredAt = input.OccurredAt.UTC()
	if input.OccurredAt.IsZero() || input.OccurredAt.Year() < 1 || input.OccurredAt.Year() > 9999 {
		fields["occurredAt"] = []string{"invalid"}
	}
	if len(fields) > 0 {
		return transactionFields{}, domain.TransactionNote{}, fields
	}
	input.Note = note.Value()
	return input, note, fields
}

func transactionFieldError(field string) error {
	return &ValidationError{FieldErrors: map[string][]string{field: {"invalid"}}}
}
