package application

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

var ErrIdempotencyConflict = errors.New("idempotency conflict")
var ErrCategoryNotFound = errors.New("category not found")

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

type IncomeTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	LockIncomeCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	InsertIncome(context.Context, domain.Transaction) error
	// The caller holds the account lock; check every balance instant, including future entries.
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
	MarkIncomeReferencesUsed(context.Context, domain.Transaction) error
}

// The callback returns commit=true only after the mutation and replay are complete.
// Replay returns false to release the transaction by rollback without business writes.
type IncomeUnitOfWork interface {
	WithinIncomeTransaction(context.Context, func(IncomeTransaction) (bool, error)) error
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
	var result IncomeResult
	err = s.unitOfWork.WithinIncomeTransaction(ctx, func(tx IncomeTransaction) (bool, error) {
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
			if err := json.Unmarshal(record.Metadata, &result); err != nil || result.ID != record.ResourceID || result.ID == "" || result.Version != 1 {
				return false, errors.New("income replay state is invalid")
			}
			return false, nil
		}
		account, err := tx.LockAccount(ctx, domain.UserID(owner), domain.AccountID(input.DestinationAccountID))
		if err != nil {
			return false, err
		}
		category, err := tx.LockIncomeCategory(ctx, domain.UserID(owner), domain.CategoryID(input.CategoryID))
		if err != nil {
			return false, err
		}
		id, err := tx.NextTransactionID(ctx)
		if err != nil {
			return false, err
		}
		income, err := domain.NewIncomeTransaction(id, domain.UserID(owner), account, category, domain.AmountMinor(input.AmountMinor), note, input.OccurredAt, s.now())
		if errors.Is(err, domain.ErrInvalidOccurredAt) {
			return false, &ValidationError{FieldErrors: map[string][]string{"occurredAt": {"invalid"}}}
		}
		if errors.Is(err, domain.ErrInvalidIncomeReference) {
			field := "categoryId"
			if account.OwnerID() != domain.UserID(owner) || !account.IsActive() || account.ID() != domain.AccountID(input.DestinationAccountID) {
				field = "destinationAccountId"
			}
			return false, &ValidationError{FieldErrors: map[string][]string{field: {"invalid"}}}
		}
		if err != nil {
			return false, err
		}
		if err := tx.InsertIncome(ctx, income); err != nil {
			return false, err
		}
		withinRange, err := tx.AccountBalancesWithinRange(ctx, income.OwnerID(), income.DestinationAccountID())
		if err != nil {
			return false, err
		}
		if !withinRange {
			return false, &ValidationError{FieldErrors: map[string][]string{"amountMinor": {"invalid"}}}
		}
		if err := tx.MarkIncomeReferencesUsed(ctx, income); err != nil {
			return false, err
		}
		result = IncomeResult{ID: string(id), Version: int32(income.Version())}
		metadata, _ := json.Marshal(result)
		if err := tx.Complete(ctx, request, idempotency.Record{Hash: request.Hash, ResourceID: result.ID, Metadata: metadata}); err != nil {
			return false, err
		}
		return true, nil
	})
	if err != nil {
		return IncomeResult{}, err
	}
	return result, nil
}

func validateIncomeInput(rawUserID, key string, input CreateIncomeInput) (string, CreateIncomeInput, domain.TransactionNote, error) {
	fields := make(map[string][]string)
	owner, ownerOK := canonicalIncomeUUID(rawUserID)
	account, accountOK := canonicalIncomeUUID(input.DestinationAccountID)
	category, categoryOK := canonicalIncomeUUID(input.CategoryID)
	note, noteErr := domain.NewTransactionNote(input.Note)
	if !ownerOK {
		fields["userId"] = []string{"invalid"}
	}
	if !accountOK {
		fields["destinationAccountId"] = []string{"invalid"}
	}
	if !categoryOK {
		fields["categoryId"] = []string{"invalid"}
	}
	if !domain.AmountMinor(input.AmountMinor).Valid() {
		fields["amountMinor"] = []string{"invalid"}
	}
	if noteErr != nil {
		fields["note"] = []string{"invalid"}
	}
	if !idempotency.ValidKey(key) {
		fields["idempotencyKey"] = []string{"invalid"}
	}
	occurrence := input.OccurredAt.UTC()
	if occurrence.IsZero() || occurrence.Year() < 1 || occurrence.Year() > 9999 {
		fields["occurredAt"] = []string{"invalid"}
	}
	if len(fields) > 0 {
		return "", CreateIncomeInput{}, domain.TransactionNote{}, &ValidationError{FieldErrors: fields}
	}
	input.DestinationAccountID = account
	input.CategoryID = category
	input.Note = note.Value()
	input.OccurredAt = occurrence
	return owner, input, note, nil
}

func canonicalIncomeUUID(raw string) (string, bool) {
	if len(raw) != 36 || raw[8] != '-' || raw[13] != '-' || raw[18] != '-' || raw[23] != '-' {
		return "", false
	}
	compact := strings.ReplaceAll(raw, "-", "")
	if len(compact) != 32 {
		return "", false
	}
	if _, err := hex.DecodeString(compact); err != nil {
		return "", false
	}
	return strings.ToLower(raw), true
}
