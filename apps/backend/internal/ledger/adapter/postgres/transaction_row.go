package postgres

import (
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
)

type transactionRow struct {
	ID                     string    `db:"id"`
	Type                   string    `db:"type"`
	AmountMinor            int64     `db:"amount_minor"`
	SourceAccountID        *string   `db:"source_account_id"`
	SourceAccountName      *string   `db:"source_account_name"`
	DestinationAccountID   *string   `db:"destination_account_id"`
	DestinationAccountName *string   `db:"destination_account_name"`
	CategoryID             *string   `db:"category_id"`
	CategoryName           *string   `db:"category_name"`
	Note                   *string   `db:"note"`
	OccurredAt             time.Time `db:"occurred_at"`
	Version                int32     `db:"version"`
}

func (row transactionRow) result() application.TransactionResult {
	return application.TransactionResult{ID: row.ID, Type: row.Type, AmountMinor: row.AmountMinor,
		SourceAccountID: row.SourceAccountID, SourceAccountName: row.SourceAccountName,
		DestinationAccountID: row.DestinationAccountID, DestinationAccountName: row.DestinationAccountName,
		CategoryID: row.CategoryID, CategoryName: row.CategoryName, Note: row.Note, OccurredAt: row.OccurredAt.UTC(), Version: row.Version}
}
