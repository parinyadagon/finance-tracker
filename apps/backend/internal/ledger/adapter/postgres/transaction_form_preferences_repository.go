package postgres

import (
	"context"
	"encoding/json"
	"errors"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.FormPreferencesReader = (*Repository)(nil)

func (r *Repository) ReadFormPreferences(ctx context.Context, owner domain.UserID, kind domain.TransactionType) (application.FormPreferencesResult, error) {
	var row struct {
		LastAccountID *string `db:"last_account_id"`
		CategoryIDs   string  `db:"category_ids"`
	}
	// One statement snapshot, no persisted preference or client cache. All reads
	// are owner-scoped; deleted transactions and inactive references are excluded.
	err := r.db.GetContext(ctx, &row, `SELECT
 (SELECT a.id::text FROM transactions t JOIN accounts a
   ON a.user_id=t.user_id AND a.id=COALESCE(t.source_account_id,t.destination_account_id)
   WHERE t.user_id=$1 AND t.type=$2 AND t.deleted_at IS NULL AND a.archived_at IS NULL
   ORDER BY t.created_at DESC,t.id DESC LIMIT 1) AS last_account_id,
 COALESCE((SELECT json_agg(c.id::text ORDER BY
   (SELECT count(*) FROM transactions t WHERE t.user_id=$1 AND t.type=$2 AND t.category_id=c.id AND t.deleted_at IS NULL) DESC,
   c.name_normalized,c.id)
   FROM categories c WHERE c.user_id=$1 AND c.type=$2 AND c.archived_at IS NULL),'[]')::text AS category_ids`, owner, kind)
	if err != nil {
		return application.FormPreferencesResult{}, diagnostics.Failure(diagnostics.LedgerFormPreferenceQuery, err)
	}
	ids := make([]string, 0)
	if err := json.Unmarshal([]byte(row.CategoryIDs), &ids); err != nil {
		return application.FormPreferencesResult{}, errors.New("form preference decoding failed")
	}
	return application.FormPreferencesResult{LastAccountID: row.LastAccountID, CategoryIDs: ids}, nil
}
