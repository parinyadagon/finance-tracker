package postgres

import (
	"context"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

func (t *ledgerTransaction) LockOwner(ctx context.Context, ownerID domain.UserID) error {
	if _, err := t.tx.ExecContext(ctx,
		`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
		"ledger:onboarding:"+string(ownerID)); err != nil {
		return diagnostics.Failure(diagnostics.LedgerOnboardingOwnerLock, err)
	}
	return nil
}

func (t *ledgerTransaction) EnsureCategories(
	ctx context.Context,
	ownerID domain.UserID,
	categories []application.CategorySeed,
) error {
	for _, category := range categories {
		if _, err := t.tx.ExecContext(ctx, `INSERT INTO categories
			(id, user_id, type, name, name_normalized, color, icon, is_system_default)
			VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (user_id, type, name_normalized) WHERE archived_at IS NULL
			DO NOTHING`,
			ownerID,
			category.Type,
			category.Name,
			category.ComparisonKey,
			category.Color,
			category.Icon,
			category.SystemDefault,
		); err != nil {
			return diagnostics.Failure(diagnostics.LedgerDefaultCategoryPreparation, err)
		}
	}
	return nil
}
