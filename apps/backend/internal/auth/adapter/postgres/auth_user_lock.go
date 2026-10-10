package postgres

import (
	"context"
	"database/sql"
	"errors"

	"github.com/jmoiron/sqlx"
)

func lockAuthUser(ctx context.Context, tx *sqlx.Tx, userID string) (string, error) {
	var passwordHash string
	err := tx.GetContext(ctx, &passwordHash, `SELECT password_hash FROM users WHERE id = $1 FOR NO KEY UPDATE`, userID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", errors.New("auth user lock failed")
	}
	return passwordHash, err
}
