package application

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type CreateExpenseInput struct {
	SourceAccountID string    `json:"sourceAccountId"`
	CategoryID      string    `json:"categoryId"`
	AmountMinor     int64     `json:"amountMinor"`
	Note            string    `json:"note"`
	OccurredAt      time.Time `json:"occurredAt"`
}

type ExpenseResult struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type ExpenseTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	LockExpenseCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertExpense(context.Context, domain.Transaction) error
	// The caller holds the account lock; check every balance instant, including future entries.
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkExpenseReferencesUsed(context.Context, domain.Transaction) error
}

// The callback returns commit=true only after the mutation and replay are complete.
// Replay returns false to release the transaction by rollback without business writes.
type ExpenseUnitOfWork interface {
	WithinExpenseTransaction(context.Context, func(ExpenseTransaction) (bool, error)) error
}

type ExpenseService struct {
	unitOfWork ExpenseUnitOfWork
	now        func() time.Time
}

func NewExpenseService(unitOfWork ExpenseUnitOfWork, now func() time.Time) *ExpenseService {
	return &ExpenseService{unitOfWork: unitOfWork, now: now}
}

func (s *ExpenseService) CreateExpense(ctx context.Context, rawUserID, key string, input CreateExpenseInput) (ExpenseResult, error) {
	owner, canonical, note, err := validateExpenseInput(rawUserID, key, input)
	if err != nil {
		return ExpenseResult{}, err
	}
	input = canonical
	payload, err := json.Marshal(input)
	if err != nil {
		return ExpenseResult{}, errors.New("expense canonical payload failed")
	}
	request := idempotency.Request{UserID: owner, Operation: "create_expense", Key: key, Hash: sha256.Sum256(payload)}
	var result transactionCreationResult
	err = s.unitOfWork.WithinExpenseTransaction(ctx, func(tx ExpenseTransaction) (bool, error) {
		return createCategorizedTransaction(ctx, tx, request,
			categorizedInput{AccountID: input.SourceAccountID, CategoryID: input.CategoryID, AmountMinor: input.AmountMinor, Note: input.Note, OccurredAt: input.OccurredAt},
			note, s.now, categorizedWrites{accountField: "sourceAccountId", referenceError: domain.ErrInvalidExpenseReference,
				lockCategory: tx.LockExpenseCategory, newTransaction: domain.NewExpenseTransaction,
				insert: tx.InsertExpense, markUsed: tx.MarkExpenseReferencesUsed}, &result)
	})
	if err != nil {
		return ExpenseResult{}, err
	}
	return ExpenseResult(result), nil
}

func validateExpenseInput(rawUserID, key string, input CreateExpenseInput) (string, CreateExpenseInput, domain.TransactionNote, error) {
	owner, canonical, note, err := validateCategorizedInput(rawUserID, key, "sourceAccountId",
		categorizedInput{AccountID: input.SourceAccountID, CategoryID: input.CategoryID, AmountMinor: input.AmountMinor, Note: input.Note, OccurredAt: input.OccurredAt})
	if err != nil {
		return "", CreateExpenseInput{}, domain.TransactionNote{}, err
	}
	input.SourceAccountID, input.CategoryID = canonical.AccountID, canonical.CategoryID
	input.Note, input.OccurredAt = canonical.Note, canonical.OccurredAt
	return owner, input, note, nil
}
