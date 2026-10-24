package domain

import (
	"errors"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

type TransactionType string

const (
	TransactionTypeIncome     TransactionType = "income"
	TransactionTypeExpense    TransactionType = "expense"
	TransactionTypeTransfer   TransactionType = "transfer"
	TransactionTypeAdjustment TransactionType = "adjustment"
)

var ErrInvalidTransferReference = errors.New("invalid transfer reference")

type Transaction struct {
	id                   TransactionID
	ownerID              UserID
	transactionType      TransactionType
	amountMinor          AmountMinor
	sourceAccountID      AccountID
	destinationAccountID AccountID
	categoryID           CategoryID
	note                 TransactionNote
	occurredAt           time.Time
	version              Version
}

func NewTransferTransaction(id TransactionID, owner UserID, source, destination FinancialAccount,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time) (Transaction, error) {
	if !validID(string(id)) || !validID(string(owner)) {
		return Transaction{}, ErrInvalidID
	}
	if !amount.Valid() {
		return Transaction{}, ErrInvalidAmount
	}
	if !note.Valid() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	references := TransferReferences(source, destination)
	if err := references.validate(owner, Transaction{}, occurredAt, serverNow); err != nil {
		return Transaction{}, err
	}
	return Transaction{id: id, ownerID: owner, transactionType: TransactionTypeTransfer,
		sourceAccountID: source.ID(), destinationAccountID: destination.ID(), amountMinor: amount,
		note: note, occurredAt: occurredAt.UTC(), version: InitialVersion}, nil
}

// NewIncomeTransaction receives the latest locked reference state from the application.
// The caller owns persistence, usage markers and the database transaction boundary.
func NewIncomeTransaction(id TransactionID, ownerID UserID, account FinancialAccount, category Category,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time) (Transaction, error) {
	return newCategorizedTransaction(id, ownerID, account, category, amount, note, occurredAt, serverNow, TransactionTypeIncome)
}

// NewExpenseTransaction uses the latest locked source account and expense category.
func NewExpenseTransaction(id TransactionID, ownerID UserID, account FinancialAccount, category Category,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time) (Transaction, error) {
	return newCategorizedTransaction(id, ownerID, account, category, amount, note, occurredAt, serverNow, TransactionTypeExpense)
}

func newCategorizedTransaction(id TransactionID, ownerID UserID, account FinancialAccount, category Category,
	amount AmountMinor, note TransactionNote, occurredAt, serverNow time.Time, kind TransactionType) (Transaction, error) {
	if !validID(string(id)) || !validID(string(ownerID)) {
		return Transaction{}, ErrInvalidID
	}
	if !amount.Valid() {
		return Transaction{}, ErrInvalidAmount
	}
	if !note.Valid() {
		return Transaction{}, ErrInvalidTransactionNote
	}
	categoryType, referenceError := CategoryTypeIncome, ErrInvalidIncomeReference
	if kind == TransactionTypeExpense {
		categoryType, referenceError = CategoryTypeExpense, ErrInvalidExpenseReference
	}
	if !validID(string(account.ID())) || account.OwnerID() != ownerID || !account.IsActive() ||
		!validID(string(category.ID())) || category.OwnerID() != ownerID || !category.IsActive() || category.Type() != categoryType {
		return Transaction{}, referenceError
	}
	if err := validateTransactionOccurrence(occurredAt, serverNow, account.TrackingStartDate()); err != nil {
		return Transaction{}, err
	}
	transaction := Transaction{id: id, ownerID: ownerID, transactionType: kind,
		amountMinor: amount, categoryID: category.ID(), note: note, occurredAt: occurredAt.UTC(), version: InitialVersion}
	if kind == TransactionTypeExpense {
		transaction.sourceAccountID = account.ID()
	} else {
		transaction.destinationAccountID = account.ID()
	}
	return transaction, nil
}

func validateTransactionOccurrence(occurredAt, serverNow time.Time, trackingStart LocalDate) error {
	if occurredAt.IsZero() || serverNow.IsZero() || !trackingStart.Valid() ||
		occurredAt.Year() < 1 || occurredAt.Year() > 9999 || occurredAt.After(serverNow.Add(5*time.Minute)) {
		return ErrInvalidOccurredAt
	}
	location, err := time.LoadLocation("Asia/Bangkok")
	if err != nil {
		return ErrInvalidOccurredAt
	}
	start := time.Date(trackingStart.Year(), trackingStart.Month(), trackingStart.Day(), 0, 0, 0, 0, location)
	if occurredAt.Before(start) {
		return ErrInvalidOccurredAt
	}
	return nil
}

func (t Transaction) ID() TransactionID               { return t.id }
func (t Transaction) OwnerID() UserID                 { return t.ownerID }
func (t Transaction) Type() TransactionType           { return t.transactionType }
func (t Transaction) AmountMinor() AmountMinor        { return t.amountMinor }
func (t Transaction) SourceAccountID() AccountID      { return t.sourceAccountID }
func (t Transaction) DestinationAccountID() AccountID { return t.destinationAccountID }
func (t Transaction) CategoryID() CategoryID          { return t.categoryID }
func (t Transaction) Note() TransactionNote           { return t.note }
func (t Transaction) OccurredAt() time.Time           { return t.occurredAt }
func (t Transaction) Version() Version                { return t.version }

type TransactionNote struct{ value string }

func NewTransactionNote(raw string) (TransactionNote, error) {
	if !utf8.ValidString(raw) || strings.IndexByte(raw, 0) >= 0 {
		return TransactionNote{}, ErrInvalidTransactionNote
	}
	note := TransactionNote{value: norm.NFC.String(strings.TrimSpace(raw))}
	if !note.Valid() {
		return TransactionNote{}, ErrInvalidTransactionNote
	}
	return note, nil
}

func (n TransactionNote) Value() string { return n.value }
func (n TransactionNote) IsEmpty() bool { return n.value == "" }
func (n TransactionNote) Valid() bool {
	return utf8.ValidString(n.value) && strings.IndexByte(n.value, 0) < 0 &&
		utf8.RuneCountInString(n.value) <= 500 && strings.TrimSpace(n.value) == n.value && norm.NFC.IsNormalString(n.value)
}

type AmountMinor int64

const MaxAmountMinor AmountMinor = 99999999999999

func NewAmountMinor(value int64) (AmountMinor, error) {
	amount := AmountMinor(value)
	if !amount.Valid() {
		return 0, ErrInvalidAmount
	}
	return amount, nil
}

func (a AmountMinor) Valid() bool { return a >= 1 && a <= MaxAmountMinor }
