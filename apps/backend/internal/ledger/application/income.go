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

type CreateIncomeInput struct {
	DestinationAccountID string    `json:"destinationAccountId"`
	CategoryID           string    `json:"categoryId"`
	AmountMinor          int64     `json:"amountMinor"`
	Note                 string    `json:"note"`
	OccurredAt           time.Time `json:"occurredAt"`
}

type IncomeResult struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type IncomeService struct {
	unitOfWork IncomeUnitOfWork
	now        func() time.Time
}

func NewIncomeService(unitOfWork IncomeUnitOfWork, now func() time.Time) *IncomeService {
	return &IncomeService{unitOfWork: unitOfWork, now: now}
}

func (s *IncomeService) CreateIncome(ctx context.Context, rawUserID, key string, input CreateIncomeInput) (IncomeResult, error) {
	owner, canonical, note, err := validateIncomeInput(rawUserID, key, input)
	if err != nil {
		return IncomeResult{}, err
	}
	input = canonical
	payload, err := json.Marshal(input)
	if err != nil {
		return IncomeResult{}, errors.New("income canonical payload failed")
	}
	request := idempotency.Request{UserID: owner, Operation: "create_income", Key: key, Hash: sha256.Sum256(payload)}
	var result transactionCreationResult
	err = s.unitOfWork.WithinIncomeTransaction(ctx, func(tx IncomeTransaction) (bool, error) {
		return createCategorizedTransaction(ctx, tx, request,
			categorizedInput{AccountID: input.DestinationAccountID, CategoryID: input.CategoryID, AmountMinor: input.AmountMinor, Note: input.Note, OccurredAt: input.OccurredAt},
			note, s.now, categorizedWrites{accountField: "destinationAccountId", referenceError: domain.ErrInvalidIncomeReference,
				lockCategory: tx.LockIncomeCategory, newTransaction: domain.NewIncomeTransaction,
				insert: tx.InsertIncome, markUsed: tx.MarkIncomeReferencesUsed}, &result)
	})
	if err != nil {
		return IncomeResult{}, err
	}
	return IncomeResult(result), nil
}

func validateIncomeInput(rawUserID, key string, input CreateIncomeInput) (string, CreateIncomeInput, domain.TransactionNote, error) {
	owner, canonical, note, err := validateCategorizedInput(rawUserID, key, "destinationAccountId",
		categorizedInput{AccountID: input.DestinationAccountID, CategoryID: input.CategoryID, AmountMinor: input.AmountMinor, Note: input.Note, OccurredAt: input.OccurredAt})
	if err != nil {
		return "", CreateIncomeInput{}, domain.TransactionNote{}, err
	}
	input.DestinationAccountID, input.CategoryID = canonical.AccountID, canonical.CategoryID
	input.Note, input.OccurredAt = canonical.Note, canonical.OccurredAt
	return owner, input, note, nil
}
