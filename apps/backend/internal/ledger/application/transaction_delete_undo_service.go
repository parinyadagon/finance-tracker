package application

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"finance-tracker/apps/api/internal/ledger/domain"
	"time"
)

type DeleteTransactionResult struct {
	UndoToken     string
	UndoExpiresAt time.Time
	ServerTime    time.Time
}
type TransactionLifecycleService struct {
	uow     TransactionLifecycleUnitOfWork
	tokens  UndoTokenGenerator
	elapsed func(time.Time) time.Duration
}

func NewTransactionLifecycleService(uow TransactionLifecycleUnitOfWork, tokens UndoTokenGenerator) *TransactionLifecycleService {
	return &TransactionLifecycleService{uow: uow, tokens: tokens, elapsed: time.Since}
}

func UndoTokenHash(raw string) ([32]byte, error) {
	decoded, err := base64.RawURLEncoding.Strict().DecodeString(raw)
	if err != nil || len(decoded) != 32 || base64.RawURLEncoding.EncodeToString(decoded) != raw {
		return [32]byte{}, &ValidationError{FieldErrors: map[string][]string{"undoToken": {"invalid"}}}
	}
	return sha256.Sum256([]byte(raw)), nil
}

func (s *TransactionLifecycleService) DeleteTransaction(ctx context.Context, rawOwner, rawID string, version int32) (DeleteTransactionResult, error) {
	owner, err := validatedUUIDOwnerID(rawOwner)
	if err != nil {
		return DeleteTransactionResult{}, err
	}
	id, ok := canonicalUUID(rawID)
	if !ok {
		return DeleteTransactionResult{}, ErrTransactionNotFound
	}
	if version < 1 {
		return DeleteTransactionResult{}, transactionFieldError("version")
	}
	var result DeleteTransactionResult
	var sampledAt time.Time
	err = s.uow.WithinTransactionLifecycle(ctx, func(tx TransactionLifecycleTransaction) error {
		planned, err := tx.ReadLifecycle(ctx, owner, domain.TransactionID(id), false)
		if err != nil {
			return err
		}
		if !planned.Lifecycle.DeletedAt().IsZero() {
			return ErrTransactionNotFound
		}
		accounts := lifecycleAccounts(planned.Detail)
		if err := lockLifecycleAccounts(ctx, tx, owner, accounts); err != nil {
			return err
		}
		current, err := tx.ReadLifecycle(ctx, owner, domain.TransactionID(id), true)
		if err != nil {
			return err
		}
		if !current.Lifecycle.DeletedAt().IsZero() {
			return ErrTransactionNotFound
		}
		if current.Detail.Version != version || !sameTransactionReferenceSnapshot(planned.Detail, current.Detail) {
			return &TransactionConflictError{Current: current.Detail}
		}
		raw, err := s.tokens.NewUndoToken()
		if err != nil {
			return errors.New("undo token generation failed")
		}
		hash, err := UndoTokenHash(raw)
		if err != nil {
			return errors.New("undo token generation failed")
		}
		now, err := tx.DatabaseNow(ctx)
		if err != nil {
			return err
		}
		next, err := current.Lifecycle.Delete(domain.Version(version), now, hash)
		if errors.Is(err, domain.ErrInvalidVersion) {
			return transactionFieldError("version")
		}
		if err != nil {
			return err
		}
		matched, err := tx.DeleteTransaction(ctx, owner, domain.TransactionID(id), domain.Version(version), next)
		if err != nil {
			return err
		}
		if !matched {
			return &TransactionConflictError{Current: current.Detail}
		}
		if err := lifecycleBalances(ctx, tx, owner, accounts); err != nil {
			return err
		}
		// Keep every database read inside the transaction. Advance this database
		// reference by monotonic elapsed time after commit, independent of API UTC.
		sampledAt = time.Now()
		serverTime, err := tx.DatabaseNow(ctx)
		if err != nil {
			return err
		}
		if serverTime.IsZero() {
			return errors.New("invalid database time")
		}
		result = DeleteTransactionResult{UndoToken: raw, UndoExpiresAt: next.ExpiresAt(), ServerTime: serverTime}
		return nil
	})
	if err != nil {
		return DeleteTransactionResult{}, err
	}
	result.ServerTime = result.ServerTime.Add(s.elapsed(sampledAt))
	return result, nil
}

func (s *TransactionLifecycleService) UndoTransaction(ctx context.Context, rawOwner, raw string) (TransactionDetailResult, error) {
	owner, err := validatedUUIDOwnerID(rawOwner)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	hash, err := UndoTokenHash(raw)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	var result TransactionDetailResult
	err = s.uow.WithinTransactionLifecycle(ctx, func(tx TransactionLifecycleTransaction) error {
		planned, err := tx.FindUndo(ctx, owner, hash)
		if errors.Is(err, ErrTransactionNotFound) {
			return domain.ErrUndoExpired
		}
		if err != nil {
			return err
		}
		accounts := lifecycleAccounts(planned.Detail)
		if err := lockLifecycleAccounts(ctx, tx, owner, accounts); err != nil {
			return err
		}
		current, err := tx.ReadLifecycle(ctx, owner, domain.TransactionID(planned.Detail.ID), true)
		if errors.Is(err, ErrTransactionNotFound) {
			return domain.ErrUndoExpired
		}
		if err != nil {
			return err
		}
		if !sameTransactionReferenceSnapshot(planned.Detail, current.Detail) {
			return domain.ErrUndoExpired
		}
		now, err := tx.DatabaseNow(ctx)
		if err != nil {
			return err
		}
		next, err := current.Lifecycle.Restore(hash, now)
		if err != nil {
			return err
		}
		matched, err := tx.RestoreTransaction(ctx, owner, domain.TransactionID(current.Detail.ID), current.Lifecycle.Version(), hash, next)
		if err != nil {
			return err
		}
		if !matched {
			return domain.ErrUndoExpired
		}
		if err := lifecycleBalances(ctx, tx, owner, accounts); err != nil {
			return err
		}
		result, err = tx.ReadTransaction(ctx, owner, domain.TransactionID(current.Detail.ID))
		return err
	})
	if err != nil {
		return TransactionDetailResult{}, err
	}
	return result, nil
}

func lifecycleAccounts(detail TransactionDetailResult) []string {
	return sortedUniqueReferenceIDs(stringValueOrEmpty(detail.SourceAccountID), stringValueOrEmpty(detail.DestinationAccountID))
}
func lockLifecycleAccounts(ctx context.Context, tx TransactionLifecycleTransaction, owner domain.UserID, accounts []string) error {
	for _, id := range accounts {
		if _, err := tx.LockEditAccount(ctx, owner, domain.AccountID(id)); err != nil {
			return err
		}
	}
	return nil
}
func lifecycleBalances(ctx context.Context, tx TransactionLifecycleTransaction, owner domain.UserID, accounts []string) error {
	for _, id := range accounts {
		within, err := tx.AccountBalancesWithinRange(ctx, owner, domain.AccountID(id))
		if err != nil {
			return err
		}
		if !within {
			return transactionFieldError("amountMinor")
		}
	}
	return nil
}
