package domain

import (
	"errors"
	"math"
	"time"
)

var (
	ErrTransactionVersionConflict = errors.New("transaction version conflict")
	ErrInvalidTransactionType     = errors.New("invalid transaction type")
)

// Edit replaces the effect while preserving identity. References are locked by
// the caller; archives may only be retained from this transaction's old state.
func (t Transaction) Edit(expected Version, kind TransactionType, account FinancialAccount, category Category,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time) (Transaction, error) {
	if !expected.Valid() || expected != t.version {
		return Transaction{}, ErrTransactionVersionConflict
	}
	if t.version == math.MaxInt32 {
		return Transaction{}, ErrInvalidVersion
	}
	if (kind != TransactionTypeIncome && kind != TransactionTypeExpense) ||
		(t.transactionType != TransactionTypeIncome && t.transactionType != TransactionTypeExpense) {
		return Transaction{}, ErrInvalidTransactionType
	}
	categoryType, refErr := CategoryTypeIncome, ErrInvalidIncomeReference
	if kind == TransactionTypeExpense {
		categoryType, refErr = CategoryTypeExpense, ErrInvalidExpenseReference
	}
	if !validID(string(account.ID())) || account.OwnerID() != t.ownerID ||
		(!account.IsActive() && account.ID() != t.sourceAccountID && account.ID() != t.destinationAccountID) ||
		!validID(string(category.ID())) || category.OwnerID() != t.ownerID || category.Type() != categoryType ||
		(!category.IsActive() && category.ID() != t.categoryID) {
		return Transaction{}, refErr
	}
	if !amount.Valid() {
		return Transaction{}, ErrInvalidAmount
	}
	if !note.Valid() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	if err := validateTransactionOccurrence(occurredAt, serverNow, account.TrackingStartDate()); err != nil {
		return Transaction{}, err
	}
	t.transactionType, t.amountMinor, t.categoryID, t.note, t.occurredAt = kind, amount, category.ID(), note, occurredAt.UTC()
	t.sourceAccountID, t.destinationAccountID = "", ""
	if kind == TransactionTypeExpense {
		t.sourceAccountID = account.ID()
	} else {
		t.destinationAccountID = account.ID()
	}
	t.version++
	return t, nil
}
