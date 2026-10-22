package application

import (
	"context"
	"errors"

	"finance-tracker/apps/api/internal/ledger/domain"
)

var ErrTransactionNotFound = errors.New("transaction not found")

type TransactionDetailResult struct {
	TransactionResult
	SourceAccountArchived, DestinationAccountArchived, CategoryArchived bool
}

func (s *TransactionEditService) ReadTransaction(ctx context.Context, rawOwner, rawID string) (TransactionDetailResult, error) {
	owner, err := validatedUUIDOwnerID(rawOwner)
	if err != nil {
		return TransactionDetailResult{}, err
	}
	id, ok := canonicalUUID(rawID)
	if !ok {
		return TransactionDetailResult{}, ErrTransactionNotFound
	}
	return s.reader.ReadTransaction(ctx, owner, domain.TransactionID(id))
}
