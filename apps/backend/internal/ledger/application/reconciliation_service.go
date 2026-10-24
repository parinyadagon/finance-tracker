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

type ReconcileInput struct {
	AccountID          string
	ActualBalanceMinor int64
	OccurredAt         time.Time
	Reason             string
}

type ReconciliationSnapshot struct {
	AccountID              string
	OccurredAt             time.Time
	CalculatedBalanceMinor int64
	ActualBalanceMinor     int64
	DifferenceMinor        int64
}

type AdjustmentReference struct {
	ID      string
	Version int32
}

type ReconciliationResult struct {
	snapshot   ReconciliationSnapshot
	adjustment *AdjustmentReference
}

func (r ReconciliationResult) Snapshot() ReconciliationSnapshot { return r.snapshot }
func (r ReconciliationResult) Adjustment() (AdjustmentReference, bool) {
	if r.adjustment == nil {
		return AdjustmentReference{}, false
	}
	return *r.adjustment, true
}

type ReconciliationService struct{ unitOfWork ReconciliationUnitOfWork }

func NewReconciliationService(uow ReconciliationUnitOfWork) *ReconciliationService {
	return &ReconciliationService{unitOfWork: uow}
}

func (s *ReconciliationService) Reconcile(ctx context.Context, rawOwner, key string, input ReconcileInput) (ReconciliationResult, error) {
	owner, input, reason, err := validateReconciliationInput(rawOwner, key, input)
	if err != nil {
		return ReconciliationResult{}, err
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return ReconciliationResult{}, errors.New("reconciliation canonical payload failed")
	}
	request := idempotency.Request{UserID: string(owner), Operation: "reconcile_account", Key: key, Hash: sha256.Sum256(payload)}
	var result ReconciliationResult
	err = s.unitOfWork.WithinReconciliation(ctx, func(tx ReconciliationTransaction) (bool, error) {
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
			result, err = decodeReconciliationResult(record)
			return false, err
		}
		account, err := tx.LockAccount(ctx, owner, domain.AccountID(input.AccountID))
		if errors.Is(err, ErrAccountNotFound) {
			return false, transactionFieldError("accountId")
		}
		if err != nil {
			return false, err
		}
		now, err := tx.DatabaseNow(ctx)
		if err != nil {
			return false, err
		}
		if account.ID() != domain.AccountID(input.AccountID) {
			return false, transactionFieldError("accountId")
		}
		if err := domain.ValidateReconciliation(owner, account, input.OccurredAt, now); err != nil {
			if errors.Is(err, domain.ErrInvalidOccurredAt) {
				return false, transactionFieldError("occurredAt")
			}
			return false, transactionFieldError("accountId")
		}
		calculated, err := tx.BalanceAt(ctx, owner, account.ID(), input.OccurredAt)
		if err != nil {
			return false, err
		}
		difference, err := domain.CalculateReconciliationDifference(domain.BalanceMinor(input.ActualBalanceMinor), calculated)
		if err != nil {
			return false, transactionFieldError("actualBalanceMinor")
		}
		result = ReconciliationResult{snapshot: ReconciliationSnapshot{AccountID: input.AccountID, OccurredAt: input.OccurredAt, CalculatedBalanceMinor: int64(calculated), ActualBalanceMinor: input.ActualBalanceMinor, DifferenceMinor: difference.Value()}}
		if difference.Value() != 0 {
			id, err := tx.NextTransactionID(ctx)
			if err != nil {
				return false, err
			}
			transaction, err := domain.NewAdjustmentTransaction(id, owner, account, difference, reason, input.OccurredAt, now)
			if err != nil {
				return false, err
			}
			if err := tx.InsertAdjustment(ctx, transaction); err != nil {
				return false, err
			}
			within, err := tx.AccountBalancesWithinRange(ctx, owner, account.ID())
			if err != nil {
				return false, err
			}
			if !within {
				return false, transactionFieldError("actualBalanceMinor")
			}
			if err := tx.MarkAdjustmentReferencesUsed(ctx, transaction); err != nil {
				return false, err
			}
			result.adjustment = &AdjustmentReference{ID: string(id), Version: int32(transaction.Version())}
		}
		metadata, err := encodeReconciliationResult(result)
		if err != nil {
			return false, err
		}
		var resource *string
		if result.adjustment != nil {
			resource = &result.adjustment.ID
		}
		if err := tx.Complete(ctx, request, idempotency.Record{Hash: request.Hash, ResourceID: resource, Metadata: metadata}); err != nil {
			return false, err
		}
		return true, nil
	})
	if err != nil {
		return ReconciliationResult{}, err
	}
	return result, nil
}

func validateReconciliationInput(rawOwner, key string, input ReconcileInput) (domain.UserID, ReconcileInput, domain.AdjustmentReason, error) {
	owner, ownerOK := canonicalUUID(rawOwner)
	account, accountOK := canonicalUUID(input.AccountID)
	reason, reasonErr := domain.NewAdjustmentReason(input.Reason)
	fields := map[string][]string{}
	if !ownerOK {
		fields["userId"] = []string{"invalid"}
	}
	if !accountOK {
		fields["accountId"] = []string{"invalid"}
	}
	if reasonErr != nil {
		fields["reason"] = []string{"invalid"}
	}
	if !idempotency.ValidKey(key) {
		fields["idempotencyKey"] = []string{"invalid"}
	}
	if input.OccurredAt.IsZero() || input.OccurredAt.UTC().Year() < 1 || input.OccurredAt.UTC().Year() > 9999 {
		fields["occurredAt"] = []string{"invalid"}
	}
	if len(fields) != 0 {
		return "", ReconcileInput{}, domain.AdjustmentReason{}, &ValidationError{FieldErrors: fields}
	}
	// PostgreSQL persists instants at microsecond precision. The hash and cutoff
	// use that same instant so equivalent requests cannot straddle a stored row.
	input.AccountID, input.Reason, input.OccurredAt = account, reason.Value(), input.OccurredAt.UTC().Truncate(time.Microsecond)
	return domain.UserID(owner), input, reason, nil
}
