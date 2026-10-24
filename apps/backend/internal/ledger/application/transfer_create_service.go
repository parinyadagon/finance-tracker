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

type CreateTransferInput struct {
	SourceAccountID      string    `json:"sourceAccountId"`
	DestinationAccountID string    `json:"destinationAccountId"`
	AmountMinor          int64     `json:"amountMinor"`
	Note                 string    `json:"note"`
	OccurredAt           time.Time `json:"occurredAt"`
}

type TransferResult struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type TransferService struct {
	unitOfWork TransferUnitOfWork
	now        func() time.Time
}

func NewTransferService(uow TransferUnitOfWork, now func() time.Time) *TransferService {
	return &TransferService{unitOfWork: uow, now: now}
}

func (s *TransferService) CreateTransfer(ctx context.Context, rawOwner, key string, input CreateTransferInput) (TransferResult, error) {
	owner, input, note, err := validateTransferCreate(rawOwner, key, input)
	if err != nil {
		return TransferResult{}, err
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return TransferResult{}, errors.New("transfer canonical payload failed")
	}
	request := idempotency.Request{UserID: owner, Operation: "create_transfer", Key: key, Hash: sha256.Sum256(payload)}
	var result TransferResult
	err = s.unitOfWork.WithinTransferTransaction(ctx, func(tx TransferTransaction) (bool, error) {
		claimed, err := tx.Claim(ctx, request)
		if err != nil {
			return false, err
		}
		if !claimed {
			record, err := tx.Read(ctx, request)
			if err != nil {
				return false, err
			}
			if record.Hash != request.Hash {
				return false, ErrIdempotencyConflict
			}
			if err := json.Unmarshal(record.Metadata, &result); err != nil || (record.ResourceID == nil || result.ID != *record.ResourceID) || result.ID == "" || result.Version != 1 {
				return false, errors.New("transfer replay state is invalid")
			}
			return false, nil
		}
		accounts := make(map[string]domain.FinancialAccount, 2)
		for _, id := range sortedUniqueReferenceIDs(input.SourceAccountID, input.DestinationAccountID) {
			account, err := tx.LockAccount(ctx, domain.UserID(owner), domain.AccountID(id))
			field := "sourceAccountId"
			if id == input.DestinationAccountID {
				field = "destinationAccountId"
			}
			if errors.Is(err, ErrAccountNotFound) {
				return false, transactionFieldError(field)
			}
			if err != nil {
				return false, err
			}
			if account.ID() != domain.AccountID(id) || account.OwnerID() != domain.UserID(owner) || !account.IsActive() {
				return false, transactionFieldError(field)
			}
			accounts[id] = account
		}
		id, err := tx.NextTransactionID(ctx)
		if err != nil {
			return false, err
		}
		transaction, err := domain.NewTransferTransaction(id, domain.UserID(owner), accounts[input.SourceAccountID], accounts[input.DestinationAccountID], domain.AmountMinor(input.AmountMinor), note, input.OccurredAt, s.now())
		if errors.Is(err, domain.ErrInvalidOccurredAt) {
			return false, transactionFieldError("occurredAt")
		}
		if err != nil {
			return false, err
		}
		if err := tx.InsertTransfer(ctx, transaction); err != nil {
			return false, err
		}
		for _, accountID := range sortedUniqueReferenceIDs(input.SourceAccountID, input.DestinationAccountID) {
			within, err := tx.AccountBalancesWithinRange(ctx, transaction.OwnerID(), domain.AccountID(accountID))
			if err != nil {
				return false, err
			}
			if !within {
				return false, transactionFieldError("amountMinor")
			}
		}
		if err := tx.MarkTransferReferencesUsed(ctx, transaction); err != nil {
			return false, err
		}
		result = TransferResult{ID: string(id), Version: int32(transaction.Version())}
		metadata, _ := json.Marshal(result)
		if err := tx.Complete(ctx, request, idempotency.Record{Hash: request.Hash, ResourceID: &result.ID, Metadata: metadata}); err != nil {
			return false, err
		}
		return true, nil
	})
	if err != nil {
		return TransferResult{}, err
	}
	return result, nil
}

func validateTransferCreate(rawOwner, key string, input CreateTransferInput) (string, CreateTransferInput, domain.TransactionNote, error) {
	candidate, note, fields := validateTransactionFields(transactionFields{
		Type: "transfer", SourceAccountID: input.SourceAccountID,
		DestinationAccountID: input.DestinationAccountID, AmountMinor: input.AmountMinor,
		Note: input.Note, OccurredAt: input.OccurredAt,
	})
	owner, validOwner := canonicalUUID(rawOwner)
	if !validOwner {
		fields["userId"] = []string{"invalid"}
	}
	if !idempotency.ValidKey(key) {
		fields["idempotencyKey"] = []string{"invalid"}
	}
	if len(fields) != 0 {
		return "", CreateTransferInput{}, domain.TransactionNote{}, &ValidationError{FieldErrors: fields}
	}
	input.SourceAccountID, input.DestinationAccountID = candidate.SourceAccountID, candidate.DestinationAccountID
	input.Note, input.OccurredAt = candidate.Note, candidate.OccurredAt
	return owner, input, note, nil
}
