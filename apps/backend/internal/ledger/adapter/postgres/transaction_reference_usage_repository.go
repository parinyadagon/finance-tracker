package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

func (t *ledgerTransaction) MarkEditedReferencesUsed(ctx context.Context, transaction domain.Transaction) error {
	return t.markTransactionReferenceUsage(ctx, transaction)
}

func (t *ledgerTransaction) markTransactionReferenceUsage(ctx context.Context, transaction domain.Transaction) error {
	if transaction.Type() == domain.TransactionTypeTransfer {
		ids := []domain.AccountID{transaction.SourceAccountID(), transaction.DestinationAccountID()}
		if ids[0] > ids[1] {
			ids[0], ids[1] = ids[1], ids[0]
		}
		for _, id := range ids {
			if err := t.markTransactionReferencesUsed(ctx, transaction, id); err != nil {
				return err
			}
		}
		return nil
	}
	account := transaction.DestinationAccountID()
	if transaction.SourceAccountID() != "" {
		account = transaction.SourceAccountID()
	}
	return t.markTransactionReferencesUsed(ctx, transaction, account)
}

func (t *ledgerTransaction) markTransactionReferencesUsed(ctx context.Context, transaction domain.Transaction, account domain.AccountID) error {
	if _, err := t.tx.ExecContext(ctx, `UPDATE accounts SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, transaction.OwnerID(), account); err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeAccountUsageMarker
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseAccountUsageMarker
		case domain.TransactionTypeTransfer:
			operation = diagnostics.LedgerTransferAccountUsageMarker
		case domain.TransactionTypeAdjustment:
			operation = diagnostics.LedgerAdjustmentAccountUsageMarker
		}
		return diagnostics.Failure(operation, err)
	}
	if transaction.CategoryID() == "" {
		return nil
	}
	if _, err := t.tx.ExecContext(ctx, `UPDATE categories SET first_used_at=clock_timestamp()
  WHERE user_id=$1 AND id=$2 AND first_used_at IS NULL`, transaction.OwnerID(), transaction.CategoryID()); err != nil {
		operation := diagnostics.Unknown
		switch transaction.Type() {
		case domain.TransactionTypeIncome:
			operation = diagnostics.LedgerIncomeCategoryUsageMarker
		case domain.TransactionTypeExpense:
			operation = diagnostics.LedgerExpenseCategoryUsageMarker
		}
		return diagnostics.Failure(operation, err)
	}
	return nil
}
