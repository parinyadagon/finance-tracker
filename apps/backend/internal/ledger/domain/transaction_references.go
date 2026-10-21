package domain

import "time"

type TransactionReferences struct {
	kind                TransactionType
	source, destination FinancialAccount
	category            Category
}

func IncomeReferences(destination FinancialAccount, category Category) TransactionReferences {
	return TransactionReferences{kind: TransactionTypeIncome, destination: destination, category: category}
}

func ExpenseReferences(source FinancialAccount, category Category) TransactionReferences {
	return TransactionReferences{kind: TransactionTypeExpense, source: source, category: category}
}

func TransferReferences(source, destination FinancialAccount) TransactionReferences {
	return TransactionReferences{kind: TransactionTypeTransfer, source: source, destination: destination}
}

func (r TransactionReferences) validate(owner UserID, original Transaction, occurredAt, now time.Time) error {
	refErr := ErrInvalidIncomeReference
	switch r.kind {
	case TransactionTypeIncome:
	case TransactionTypeExpense:
		refErr = ErrInvalidExpenseReference
	case TransactionTypeTransfer:
		refErr = ErrInvalidTransferReference
		if r.source.ID() == r.destination.ID() {
			return refErr
		}
	default:
		return ErrInvalidTransactionType
	}
	accounts := []FinancialAccount{r.destination}
	if r.kind == TransactionTypeExpense {
		accounts = []FinancialAccount{r.source}
	} else if r.kind == TransactionTypeTransfer {
		accounts = []FinancialAccount{r.source, r.destination}
	}
	for _, account := range accounts {
		if !validID(string(account.ID())) || account.OwnerID() != owner ||
			(!account.IsActive() && account.ID() != original.sourceAccountID && account.ID() != original.destinationAccountID) {
			return refErr
		}
	}
	if r.kind != TransactionTypeTransfer {
		categoryType := CategoryTypeIncome
		if r.kind == TransactionTypeExpense {
			categoryType = CategoryTypeExpense
		}
		if !validID(string(r.category.ID())) || r.category.OwnerID() != owner || r.category.Type() != categoryType ||
			(!r.category.IsActive() && r.category.ID() != original.categoryID) {
			return refErr
		}
	}
	for _, account := range accounts {
		if err := validateTransactionOccurrence(occurredAt, now, account.TrackingStartDate()); err != nil {
			return err
		}
	}
	return nil
}
