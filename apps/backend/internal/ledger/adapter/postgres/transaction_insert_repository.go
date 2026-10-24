package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

func (t *ledgerTransaction) NextTransactionID(ctx context.Context) (domain.TransactionID, error) {
	var id string
	if err := t.tx.GetContext(ctx, &id, `SELECT gen_random_uuid()::text`); err != nil {
		return "", diagnostics.Failure(diagnostics.LedgerTransactionIDAllocation, err)
	}
	return domain.NewTransactionID(id)
}

func (t *ledgerTransaction) insertTransaction(ctx context.Context, transaction domain.Transaction) error {
	var note, source, destination, category any
	if transaction.CategoryID() != "" {
		category = transaction.CategoryID()
	}
	if !transaction.Note().IsEmpty() {
		note = transaction.Note().Value()
	}
	if transaction.SourceAccountID() != "" {
		source = transaction.SourceAccountID()
	}
	if transaction.DestinationAccountID() != "" {
		destination = transaction.DestinationAccountID()
	}
	_, err := t.tx.ExecContext(ctx, `INSERT INTO transactions
 (id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at,version)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, transaction.ID(), transaction.OwnerID(), transaction.Type(), int64(transaction.AmountMinor()), source, destination, category, note, transaction.OccurredAt(), int32(transaction.Version()))
	if err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeInsert
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseInsert
		case domain.TransactionTypeTransfer:
			operation = diagnostics.LedgerTransferInsert
		case domain.TransactionTypeAdjustment:
			operation = diagnostics.LedgerAdjustmentInsert
		}
		return diagnostics.Failure(operation, err)
	}
	return nil
}
