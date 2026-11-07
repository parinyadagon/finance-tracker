package postgres

import (
	"context"
	"sort"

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
	kinds := make(map[string]struct{})
	for _, category := range categories {
		kinds[category.Type] = struct{}{}
	}
	partitions := make([]string, 0, len(kinds))
	for kind := range kinds {
		partitions = append(partitions, kind)
	}
	sort.Strings(partitions)
	for _, kind := range partitions {
		if err := t.LockCategoryNames(ctx, ownerID, domain.CategoryType(kind)); err != nil {
			return err
		}
	}
	prepared, err := t.HasPreparedCategories(ctx, ownerID)
	if err != nil {
		return err
	}
	if prepared {
		return nil
	}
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
