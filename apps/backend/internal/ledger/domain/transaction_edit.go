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

// ReconstituteTransaction validates stored Income/Expense shape without applying
// creation-time active-reference or clock rules to historical data.
func ReconstituteTransaction(id TransactionID, owner UserID, kind TransactionType, amount AmountMinor,
	source, destination AccountID, category CategoryID, note TransactionNote, occurredAt time.Time, version Version) (Transaction, error) {
	if kind != TransactionTypeIncome && kind != TransactionTypeExpense {
		return Transaction{}, ErrInvalidTransactionType
	}
	if !validID(string(id)) || !validID(string(owner)) || !validID(string(category)) || !version.Valid() ||
		!amount.Valid() || !note.Valid() || occurredAt.IsZero() || occurredAt.Year() < 1 || occurredAt.Year() > 9999 ||
		(kind == TransactionTypeIncome && (source != "" || !validID(string(destination)))) ||
		(kind == TransactionTypeExpense && (destination != "" || !validID(string(source)))) {
		return Transaction{}, errors.New("invalid transaction state")
	}
	return Transaction{id: id, ownerID: owner, transactionType: kind, amountMinor: amount, sourceAccountID: source, destinationAccountID: destination, categoryID: category, note: note, occurredAt: occurredAt.UTC(), version: version}, nil
}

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
