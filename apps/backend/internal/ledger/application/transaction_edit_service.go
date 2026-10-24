package application

import (
	"context"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type TransactionConflictError struct{ Current TransactionDetailResult }

func (e *TransactionConflictError) Error() string { return "transaction version conflict" }

// Update replaces editable fields; no creation idempotency intent is consumed.
type UpdateTransactionInput struct {
	Type, SourceAccountID, DestinationAccountID, CategoryID string
	AmountMinor                                             int64
	Note                                                    string
	OccurredAt                                              time.Time
	Version                                                 int32
}

type TransactionEditService struct {
	unitOfWork TransactionEditUnitOfWork
	reader     TransactionDetailReader
	now        func() time.Time
}

func NewTransactionEditService(uow TransactionEditUnitOfWork, reader TransactionDetailReader, now func() time.Time) *TransactionEditService {
	return &TransactionEditService{uow, reader, now}
}

func (s *TransactionEditService) UpdateTransaction(ctx context.Context, rawOwner, rawID string, input UpdateTransactionInput) (TransactionDetailResult, error) {
	owner, err := validatedUUIDOwnerID(rawOwner)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	id, ok := canonicalUUID(rawID)
	if !ok {
		return TransactionDetailResult{}, ErrTransactionNotFound
	}
	input, note, err := validateTransactionEdit(input)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	var result TransactionDetailResult
	err = s.unitOfWork.WithinTransactionEdit(ctx, func(tx TransactionEditTransaction) error {
		planned, err := tx.ReadTransaction(ctx, owner, domain.TransactionID(id))
		if err != nil {
			return err
		}
		if planned.Type != "income" && planned.Type != "expense" && planned.Type != "transfer" {
			return transactionFieldError("type")
		}
		accounts := sortedUniqueReferenceIDs(stringValueOrEmpty(planned.SourceAccountID), stringValueOrEmpty(planned.DestinationAccountID), input.SourceAccountID, input.DestinationAccountID)
		lockedAccounts := make(map[string]domain.FinancialAccount, len(accounts))
		for _, raw := range accounts {
			a, err := tx.LockEditAccount(ctx, owner, domain.AccountID(raw))
			if errors.Is(err, ErrAccountNotFound) {
				if raw == input.SourceAccountID {
					return transactionFieldError("sourceAccountId")
				}
				if raw == input.DestinationAccountID {
					return transactionFieldError("destinationAccountId")
				}
				return errors.New("planned transaction account is unavailable")
			}
			if err != nil {
				return err
			}
			lockedAccounts[raw] = a
		}
		categories := sortedUniqueReferenceIDs(stringValueOrEmpty(planned.CategoryID), input.CategoryID)
		lockedCategories := make(map[string]domain.Category, len(categories))
		for _, raw := range categories {
			c, err := tx.LockEditCategory(ctx, owner, domain.CategoryID(raw))
			if errors.Is(err, ErrCategoryNotFound) {
				if raw == input.CategoryID {
					return transactionFieldError("categoryId")
				}
				return errors.New("planned transaction category is unavailable")
			}
			if err != nil {
				return err
			}
			lockedCategories[raw] = c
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
		original, err := domain.ReconstituteTransaction(domain.TransactionID(current.ID), owner, domain.TransactionType(current.Type), domain.AmountMinor(current.AmountMinor), domain.AccountID(stringValueOrEmpty(current.SourceAccountID)), domain.AccountID(stringValueOrEmpty(current.DestinationAccountID)), domain.CategoryID(stringValueOrEmpty(current.CategoryID)), oldNote, current.OccurredAt, domain.Version(current.Version))
		if err != nil {
			return err
		}
		for _, ref := range []struct{ id, field string }{{input.SourceAccountID, "sourceAccountId"}, {input.DestinationAccountID, "destinationAccountId"}} {
			if ref.id == "" {
				continue
			}
			a := lockedAccounts[ref.id]
			if a.ID() != domain.AccountID(ref.id) || a.OwnerID() != owner || (!a.IsActive() && ref.id != stringValueOrEmpty(current.SourceAccountID) && ref.id != stringValueOrEmpty(current.DestinationAccountID)) {
				return transactionFieldError(ref.field)
			}
		}
		var target domain.TransactionReferences
		switch input.Type {
		case "income":
			target = domain.IncomeReferences(lockedAccounts[input.DestinationAccountID], lockedCategories[input.CategoryID])
		case "expense":
			target = domain.ExpenseReferences(lockedAccounts[input.SourceAccountID], lockedCategories[input.CategoryID])
		case "transfer":
			target = domain.TransferReferences(lockedAccounts[input.SourceAccountID], lockedAccounts[input.DestinationAccountID])
		}
		updated, err := original.Edit(domain.Version(input.Version), target, domain.AmountMinor(input.AmountMinor), note, input.OccurredAt, s.now())
		if errors.Is(err, domain.ErrInvalidOccurredAt) {
			return transactionFieldError("occurredAt")
		}
		if errors.Is(err, domain.ErrInvalidVersion) {
			return transactionFieldError("version")
		}
		if errors.Is(err, domain.ErrInvalidIncomeReference) || errors.Is(err, domain.ErrInvalidExpenseReference) {
			return transactionFieldError("categoryId")
		}
		if err != nil {
			return err
		}
		matched, err := tx.UpdateTransaction(ctx, updated)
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
		for _, raw := range accounts {
			within, err := tx.AccountBalancesWithinRange(ctx, owner, domain.AccountID(raw))
			if err != nil {
				return err
			}
			if !within {
				return transactionFieldError("amountMinor")
			}
		}
		if err := tx.MarkEditedReferencesUsed(ctx, updated); err != nil {
			return err
		}
		result, err = tx.ReadTransaction(ctx, owner, domain.TransactionID(id))
		return err
	})
	if err != nil {
		return TransactionDetailResult{}, err
	}
	return result, nil
}

func validateTransactionEdit(input UpdateTransactionInput) (UpdateTransactionInput, domain.TransactionNote, error) {
	candidate, note, fields := validateTransactionFields(transactionFields{
		Type: input.Type, SourceAccountID: input.SourceAccountID,
		DestinationAccountID: input.DestinationAccountID, CategoryID: input.CategoryID,
		AmountMinor: input.AmountMinor, Note: input.Note, OccurredAt: input.OccurredAt,
	})
	if input.Version < 1 {
		fields["version"] = []string{"invalid"}
	}
	if len(fields) != 0 {
		return UpdateTransactionInput{}, domain.TransactionNote{}, &ValidationError{FieldErrors: fields}
	}
	input.SourceAccountID, input.DestinationAccountID, input.CategoryID = candidate.SourceAccountID, candidate.DestinationAccountID, candidate.CategoryID
	input.Note, input.OccurredAt = candidate.Note, candidate.OccurredAt
	return input, note, nil
}
