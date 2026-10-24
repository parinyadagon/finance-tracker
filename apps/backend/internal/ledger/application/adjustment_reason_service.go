package application

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type UpdateAdjustmentReasonInput struct {
	Reason  string
	Version int32
}

func (s *TransactionEditService) UpdateAdjustmentReason(ctx context.Context, rawOwner, rawID string, input UpdateAdjustmentReasonInput) (TransactionDetailResult, error) {
	owner, err := validatedUUIDOwnerID(rawOwner)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	id, ok := canonicalUUID(rawID)
	if !ok {
		return TransactionDetailResult{}, ErrTransactionNotFound
	}
	reason, reasonErr := domain.NewAdjustmentReason(input.Reason)
	fields := map[string][]string{}
	if reasonErr != nil {
		fields["reason"] = []string{"invalid"}
	}
	if input.Version < 1 {
		fields["version"] = []string{"invalid"}
	}
	if len(fields) != 0 {
		return TransactionDetailResult{}, &ValidationError{FieldErrors: fields}
	}
	var result TransactionDetailResult
	err = s.unitOfWork.WithinTransactionEdit(ctx, func(tx TransactionEditTransaction) error {
		planned, err := tx.ReadTransaction(ctx, owner, domain.TransactionID(id))
		if err != nil {
			return err
		}
		if planned.Type != "adjustment" {
			return transactionFieldError("reason")
		}
		for _, account := range sortedUniqueReferenceIDs(stringValueOrEmpty(planned.SourceAccountID), stringValueOrEmpty(planned.DestinationAccountID)) {
			if _, err := tx.LockEditAccount(ctx, owner, domain.AccountID(account)); err != nil {
				return err
			}
		}
		current, err := tx.ReadTransactionForUpdate(ctx, owner, domain.TransactionID(id))
		if err != nil {
			return err
		}
		if current.Version != input.Version || !sameTransactionReferenceSnapshot(planned, current) {
			return &TransactionConflictError{Current: current}
		}
		oldNote, err := domain.NewTransactionNote(stringValueOrEmpty(current.Note))
		if err != nil {
			return errors.New("transaction note state is invalid")
		}
		original, err := domain.ReconstituteTransaction(domain.TransactionID(id), owner, domain.TransactionType(current.Type), domain.AmountMinor(current.AmountMinor), domain.AccountID(stringValueOrEmpty(current.SourceAccountID)), domain.AccountID(stringValueOrEmpty(current.DestinationAccountID)), domain.CategoryID(stringValueOrEmpty(current.CategoryID)), oldNote, current.OccurredAt, domain.Version(current.Version))
		if err != nil {
			return err
		}
		updated, err := original.EditAdjustmentReason(domain.Version(input.Version), reason)
		if errors.Is(err, domain.ErrInvalidVersion) {
			return transactionFieldError("version")
		}
		if err != nil {
			return err
		}
		matched, err := tx.UpdateAdjustmentReason(ctx, updated)
		if err != nil {
			return err
		}
		if !matched {
			latest, err := tx.ReadTransactionForUpdate(ctx, owner, domain.TransactionID(id))
			if err != nil {
				return err
			}
			return &TransactionConflictError{Current: latest}
		}
		result, err = tx.ReadTransaction(ctx, owner, domain.TransactionID(id))
		return err
	})
	if err != nil {
		return TransactionDetailResult{}, err
	}
	return result, nil
}
