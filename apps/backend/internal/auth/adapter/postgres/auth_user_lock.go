package postgres

import (
	"context"
	"database/sql"
	"errors"

	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jmoiron/sqlx"
)

func lockAuthUser(ctx context.Context, tx *sqlx.Tx, userID string) (string, error) {
	var passwordHash string
	err := tx.GetContext(ctx, &passwordHash, `SELECT password_hash FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", diagnostics.Failure(diagnostics.AuthUserLock, err)
	}
	return passwordHash, err
}
