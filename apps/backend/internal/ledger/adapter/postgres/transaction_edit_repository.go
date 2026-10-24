package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionEditTransaction = (*ledgerTransaction)(nil)

func (t *ledgerTransaction) UpdateAdjustmentReason(ctx context.Context, transaction domain.Transaction) (bool, error) {
	result, err := t.tx.ExecContext(ctx, `UPDATE transactions SET note=$3,version=version+1,updated_at=clock_timestamp()
 WHERE user_id=$1 AND id=$2 AND type='adjustment' AND deleted_at IS NULL AND version=$4`,
		transaction.OwnerID(), transaction.ID(), transaction.Note().Value(), int32(transaction.Version())-1)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerAdjustmentReasonWrite, err)
	}
	n, err := result.RowsAffected()
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerAdjustmentReasonRowsAffected, err)
	}
	return n == 1, nil
}

func (t *ledgerTransaction) UpdateTransaction(ctx context.Context, transaction domain.Transaction) (bool, error) {
	var source, destination, note, category any
	if transaction.CategoryID() != "" {
		category = transaction.CategoryID()
	}
	if transaction.SourceAccountID() != "" {
		source = transaction.SourceAccountID()
	}
	if transaction.DestinationAccountID() != "" {
		destination = transaction.DestinationAccountID()
	}
	if !transaction.Note().IsEmpty() {
		note = transaction.Note().Value()
	}
	result, err := t.tx.ExecContext(ctx, `UPDATE transactions SET type=$3,amount_minor=$4,source_account_id=$5,destination_account_id=$6,
 category_id=$7,note=$8,occurred_at=$9,version=version+1,updated_at=clock_timestamp()
 WHERE user_id=$1 AND id=$2 AND version=$10 AND deleted_at IS NULL`, transaction.OwnerID(), transaction.ID(), transaction.Type(), int64(transaction.AmountMinor()), source, destination, category, note, transaction.OccurredAt(), int32(transaction.Version())-1)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionEditWrite, err)
	}
	n, err := result.RowsAffected()
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerTransactionEditRowsAffected, err)
	}
	return n == 1, nil
}
