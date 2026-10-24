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

// Historical rows retain archived references and their original occurrence.
func ReconstituteTransaction(id TransactionID, owner UserID, kind TransactionType, amount AmountMinor,
	source, destination AccountID, category CategoryID, note TransactionNote, occurredAt time.Time, version Version) (Transaction, error) {
	if kind != TransactionTypeIncome && kind != TransactionTypeExpense && kind != TransactionTypeTransfer && kind != TransactionTypeAdjustment {
		return Transaction{}, ErrInvalidTransactionType
	}
	if !validID(string(id)) || !validID(string(owner)) || !version.Valid() ||
		!amount.Valid() || !note.Valid() || occurredAt.IsZero() || occurredAt.Year() < 1 || occurredAt.Year() > 9999 ||
		(kind == TransactionTypeIncome && (source != "" || !validID(string(destination)) || !validID(string(category)))) ||
		(kind == TransactionTypeExpense && (destination != "" || !validID(string(source)) || !validID(string(category)))) ||
		(kind == TransactionTypeTransfer && (category != "" || !validID(string(source)) || !validID(string(destination)) || source == destination)) ||
		(kind == TransactionTypeAdjustment && (category != "" || note.IsEmpty() || !((source == "" && validID(string(destination))) || (destination == "" && validID(string(source)))))) {
		return Transaction{}, errors.New("invalid transaction state")
	}
	return Transaction{id: id, ownerID: owner, transactionType: kind, amountMinor: amount, sourceAccountID: source, destinationAccountID: destination, categoryID: category, note: note, occurredAt: occurredAt.UTC(), version: version}, nil
}

// Edit replaces the effect while preserving identity. References are locked by
// the caller; archives may only be retained from this transaction's old state.
func (t Transaction) Edit(expected Version, target TransactionReferences,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time) (Transaction, error) {
	if !expected.Valid() || expected != t.version {
		return Transaction{}, ErrTransactionVersionConflict
	}
	if t.version == math.MaxInt32 {
		return Transaction{}, ErrInvalidVersion
	}
	if t.transactionType != TransactionTypeIncome && t.transactionType != TransactionTypeExpense && t.transactionType != TransactionTypeTransfer {
		return Transaction{}, ErrInvalidTransactionType
	}
	if !amount.Valid() {
		return Transaction{}, ErrInvalidAmount
	}
	if !note.Valid() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	if err := target.validate(t.ownerID, t, occurredAt, serverNow); err != nil {
		return Transaction{}, err
	}
	t.transactionType, t.amountMinor, t.categoryID, t.note, t.occurredAt = target.kind, amount, target.category.ID(), note, occurredAt.UTC()
	t.sourceAccountID, t.destinationAccountID = target.source.ID(), target.destination.ID()
	t.version++
	return t, nil
}
