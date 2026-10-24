package application

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func withLockedOwner(
	ctx context.Context,
	unitOfWork AccountUnitOfWork,
	ownerID domain.UserID,
	operation func(AccountTransaction) error,
) error {
	return unitOfWork.WithinTransaction(ctx, func(tx AccountTransaction) error {
		if err := tx.LockOwner(ctx, ownerID); err != nil {
			return err
		}
		return operation(tx)
	})
}
