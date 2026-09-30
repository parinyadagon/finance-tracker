package application

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

// categorizedInput is normalized internally; public commands retain their distinct
// JSON shapes so existing Income idempotency hashes remain stable.
type categorizedInput struct {
	AccountID, CategoryID string
	AmountMinor           int64
	Note                  string
	OccurredAt            time.Time
}

type transactionCreationResult struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type categorizedTransaction interface {
	idempotency.Store
	LockAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	NextTransactionID(context.Context) (domain.TransactionID, error)
	AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error)
}

type categorizedWrites struct {
	accountField   string
	referenceError error
	lockCategory   func(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	newTransaction func(domain.TransactionID, domain.UserID, domain.FinancialAccount, domain.Category, domain.AmountMinor, domain.TransactionNote, time.Time, time.Time) (domain.Transaction, error)
	insert         func(context.Context, domain.Transaction) error
	markUsed       func(context.Context, domain.Transaction) error
}

// Income and Expense share the exact claim/lock/validate/write/range/finalize order.
func createCategorizedTransaction(ctx context.Context, tx categorizedTransaction, request idempotency.Request, input categorizedInput, note domain.TransactionNote, now func() time.Time, writes categorizedWrites, result *transactionCreationResult) (bool, error) {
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
		if err := json.Unmarshal(record.Metadata, result); err != nil || result.ID != record.ResourceID || result.ID == "" || result.Version != 1 {
			return false, errors.New("transaction replay state is invalid")
		}
		return false, nil
	}
	account, err := tx.LockAccount(ctx, domain.UserID(request.UserID), domain.AccountID(input.AccountID))
	if err != nil {
		return false, err
	}
	category, err := writes.lockCategory(ctx, domain.UserID(request.UserID), domain.CategoryID(input.CategoryID))
	if err != nil {
		return false, err
	}
	id, err := tx.NextTransactionID(ctx)
	if err != nil {
		return false, err
	}
	transaction, err := writes.newTransaction(id, domain.UserID(request.UserID), account, category, domain.AmountMinor(input.AmountMinor), note, input.OccurredAt, now())
	if errors.Is(err, domain.ErrInvalidOccurredAt) {
		return false, &ValidationError{FieldErrors: map[string][]string{"occurredAt": {"invalid"}}}
	}
	if errors.Is(err, writes.referenceError) {
		field := "categoryId"
		if account.OwnerID() != domain.UserID(request.UserID) || !account.IsActive() || account.ID() != domain.AccountID(input.AccountID) {
			field = writes.accountField
		}
		return false, &ValidationError{FieldErrors: map[string][]string{field: {"invalid"}}}
	}
	if err != nil {
		return false, err
	}
	if err := writes.insert(ctx, transaction); err != nil {
		return false, err
	}
	withinRange, err := tx.AccountBalancesWithinRange(ctx, transaction.OwnerID(), domain.AccountID(input.AccountID))
	if err != nil {
		return false, err
	}
	if !withinRange {
		return false, &ValidationError{FieldErrors: map[string][]string{"amountMinor": {"invalid"}}}
	}
	if err := writes.markUsed(ctx, transaction); err != nil {
		return false, err
	}
	*result = transactionCreationResult{ID: string(id), Version: int32(transaction.Version())}
	metadata, _ := json.Marshal(result)
	if err := tx.Complete(ctx, request, idempotency.Record{Hash: request.Hash, ResourceID: result.ID, Metadata: metadata}); err != nil {
		return false, err
	}
	return true, nil
}

func validateCategorizedInput(rawUserID, key string, accountField string, input categorizedInput) (string, categorizedInput, domain.TransactionNote, error) {
	fields := make(map[string][]string)
	owner, ownerOK := canonicalTransactionUUID(rawUserID)
	account, accountOK := canonicalTransactionUUID(input.AccountID)
	category, categoryOK := canonicalTransactionUUID(input.CategoryID)
	note, noteErr := domain.NewTransactionNote(input.Note)
	if !ownerOK {
		fields["userId"] = []string{"invalid"}
	}
	if !accountOK {
		fields[accountField] = []string{"invalid"}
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
		return "", categorizedInput{}, domain.TransactionNote{}, &ValidationError{FieldErrors: fields}
	}
	input.AccountID = account
	input.CategoryID = category
	input.Note = note.Value()
	input.OccurredAt = occurrence
	return owner, input, note, nil
}

func canonicalTransactionUUID(raw string) (string, bool) {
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
