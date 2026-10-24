package domain

import (
	"errors"
	"math"
	"math/big"
	"time"
)

type BalanceMinor int64

type AdjustmentReason struct{ note TransactionNote }

func NewAdjustmentReason(raw string) (AdjustmentReason, error) {
	note, err := NewTransactionNote(raw)
	if err != nil || note.IsEmpty() {
		return AdjustmentReason{}, ErrInvalidTransactionNote
	}
	return AdjustmentReason{note}, nil
}

func (r AdjustmentReason) Value() string { return r.note.Value() }

var ErrInvalidReconciliationDifference = errors.New("invalid reconciliation difference")

type ReconciliationDifference struct{ value int64 }

func CalculateReconciliationDifference(actual, calculated BalanceMinor) (ReconciliationDifference, error) {
	delta := new(big.Int).Sub(big.NewInt(int64(actual)), big.NewInt(int64(calculated)))
	if new(big.Int).Abs(new(big.Int).Set(delta)).Cmp(big.NewInt(int64(MaxAmountMinor))) > 0 {
		return ReconciliationDifference{}, ErrInvalidReconciliationDifference
	}
	return ReconciliationDifference{delta.Int64()}, nil
}

func (d ReconciliationDifference) Value() int64 { return d.value }

func ValidateReconciliation(owner UserID, account FinancialAccount, occurredAt, now time.Time) error {
	if !validID(string(owner)) || !validID(string(account.ID())) || account.OwnerID() != owner || !account.IsActive() {
		return ErrInvalidReconciliationReference
	}
	return validateTransactionOccurrence(occurredAt, now, account.TrackingStartDate())
}

var ErrInvalidReconciliationReference = errors.New("invalid reconciliation reference")

func NewAdjustmentTransaction(id TransactionID, owner UserID, account FinancialAccount, difference ReconciliationDifference, reason AdjustmentReason, occurredAt, now time.Time) (Transaction, error) {
	if !validID(string(id)) {
		return Transaction{}, ErrInvalidID
	}
	if err := ValidateReconciliation(owner, account, occurredAt, now); err != nil {
		return Transaction{}, err
	}
	if difference.value == 0 || difference.value < -int64(MaxAmountMinor) || difference.value > int64(MaxAmountMinor) {
		return Transaction{}, ErrInvalidReconciliationDifference
	}
	if !reason.note.Valid() || reason.note.IsEmpty() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	t := Transaction{id: id, ownerID: owner, transactionType: TransactionTypeAdjustment, note: reason.note, occurredAt: occurredAt.UTC(), version: InitialVersion}
	if difference.value < 0 {
		t.sourceAccountID, t.amountMinor = account.ID(), AmountMinor(-difference.value)
	} else {
		t.destinationAccountID, t.amountMinor = account.ID(), AmountMinor(difference.value)
	}
	return t, nil
}

func (t Transaction) EditAdjustmentReason(expected Version, reason AdjustmentReason) (Transaction, error) {
	if expected != t.version || !expected.Valid() {
		return Transaction{}, ErrTransactionVersionConflict
	}
	if t.transactionType != TransactionTypeAdjustment {
		return Transaction{}, ErrInvalidTransactionType
	}
	if t.version == math.MaxInt32 {
		return Transaction{}, ErrInvalidVersion
	}
	if !reason.note.Valid() || reason.note.IsEmpty() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	t.note, t.version = reason.note, t.version+1
	return t, nil
}
