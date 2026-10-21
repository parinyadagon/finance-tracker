package application

import (
	"context"
	"errors"
	"sort"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

var ErrTransactionNotFound = errors.New("transaction not found")

type TransactionDetailResult struct {
	TransactionResult
	SourceAccountArchived, DestinationAccountArchived, CategoryArchived bool
}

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
func (s *TransactionEditService) ReadTransaction(ctx context.Context, rawOwner, rawID string) (TransactionDetailResult, error) {
	owner, err := validatedEditOwner(rawOwner)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	id, ok := canonicalUUID(rawID)
	if !ok {
		return TransactionDetailResult{}, ErrTransactionNotFound
	}
	return s.reader.ReadTransaction(ctx, owner, domain.TransactionID(id))
}
func validatedEditOwner(raw string) (domain.UserID, error) {
	owner, ok := canonicalUUID(raw)
	if !ok {
		return "", &ValidationError{FieldErrors: map[string][]string{"userId": {"invalid"}}}
	}
	return domain.UserID(owner), nil
}

func (s *TransactionEditService) UpdateTransaction(ctx context.Context, rawOwner, rawID string, input UpdateTransactionInput) (TransactionDetailResult, error) {
	owner, err := validatedEditOwner(rawOwner)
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
			return editValidation("type")
		}
		accounts := sortedEditIDs(pointerValue(planned.SourceAccountID), pointerValue(planned.DestinationAccountID), input.SourceAccountID, input.DestinationAccountID)
		lockedAccounts := make(map[string]domain.FinancialAccount, len(accounts))
		for _, raw := range accounts {
			a, err := tx.LockEditAccount(ctx, owner, domain.AccountID(raw))
			if errors.Is(err, ErrAccountNotFound) {
				if raw == input.SourceAccountID {
					return editValidation("sourceAccountId")
				}
				if raw == input.DestinationAccountID {
					return editValidation("destinationAccountId")
				}
				return errors.New("planned transaction account is unavailable")
			}
			if err != nil {
				return err
			}
			lockedAccounts[raw] = a
		}
		categories := sortedEditIDs(pointerValue(planned.CategoryID), input.CategoryID)
		lockedCategories := make(map[string]domain.Category, len(categories))
		for _, raw := range categories {
			c, err := tx.LockEditCategory(ctx, owner, domain.CategoryID(raw))
			if errors.Is(err, ErrCategoryNotFound) {
				if raw == input.CategoryID {
					return editValidation("categoryId")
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
		if current.Version != input.Version || !sameEditReferences(planned, current) {
			return &TransactionConflictError{Current: current}
		}
		oldNote, err := domain.NewTransactionNote(pointerValue(current.Note))
		if err != nil {
			return errors.New("transaction note state is invalid")
		}
		original, err := domain.ReconstituteTransaction(domain.TransactionID(current.ID), owner, domain.TransactionType(current.Type), domain.AmountMinor(current.AmountMinor), domain.AccountID(pointerValue(current.SourceAccountID)), domain.AccountID(pointerValue(current.DestinationAccountID)), domain.CategoryID(pointerValue(current.CategoryID)), oldNote, current.OccurredAt, domain.Version(current.Version))
		if err != nil {
			return err
		}
		for _, ref := range []struct{ id, field string }{{input.SourceAccountID, "sourceAccountId"}, {input.DestinationAccountID, "destinationAccountId"}} {
			if ref.id == "" {
				continue
			}
			a := lockedAccounts[ref.id]
			if a.ID() != domain.AccountID(ref.id) || a.OwnerID() != owner || (!a.IsActive() && ref.id != pointerValue(current.SourceAccountID) && ref.id != pointerValue(current.DestinationAccountID)) {
				return editValidation(ref.field)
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
			return editValidation("occurredAt")
		}
		if errors.Is(err, domain.ErrInvalidVersion) {
			return editValidation("version")
		}
		if errors.Is(err, domain.ErrInvalidIncomeReference) || errors.Is(err, domain.ErrInvalidExpenseReference) {
			return editValidation("categoryId")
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
				return editValidation("amountMinor")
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
	fields := map[string][]string{}
	if input.Type != "income" && input.Type != "expense" && input.Type != "transfer" {
		fields["type"] = []string{"invalid"}
	}
	account, field := editAccountReference(input)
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
	if input.Version < 1 {
		fields["version"] = []string{"invalid"}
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
		return UpdateTransactionInput{}, domain.TransactionNote{}, &ValidationError{FieldErrors: fields}
	}
	input.Note = note.Value()
	return input, note, nil
}
func editAccountReference(input UpdateTransactionInput) (string, string) {
	if input.Type == "expense" {
		return input.SourceAccountID, "sourceAccountId"
	}
	return input.DestinationAccountID, "destinationAccountId"
}
func pointerValue(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
func sameEditReferences(a, b TransactionDetailResult) bool {
	return a.Type == b.Type && a.Version == b.Version && pointerValue(a.SourceAccountID) == pointerValue(b.SourceAccountID) && pointerValue(a.DestinationAccountID) == pointerValue(b.DestinationAccountID) && pointerValue(a.CategoryID) == pointerValue(b.CategoryID)
}
func sortedEditIDs(values ...string) []string {
	set := map[string]bool{}
	for _, id := range values {
		if id != "" {
			set[id] = true
		}
	}
	out := make([]string, 0, len(set))
	for id := range set {
		out = append(out, id)
	}
	sort.Strings(out)
	return out
}
func editValidation(field string) error {
	return &ValidationError{FieldErrors: map[string][]string{field: {"invalid"}}}
}
