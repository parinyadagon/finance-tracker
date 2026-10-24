package postgres

import (
	"time"

	"finance-tracker/apps/api/internal/platform/diagnostics"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/jmoiron/sqlx"
)

// Open validates the driver configuration and creates a lazy connection pool.
// Availability is checked by readiness, so an outage does not kill the process.
func Open(databaseURL string) (*sqlx.DB, error) {
	cfg, err := pgx.ParseConfig(databaseURL)
	if err != nil {
		return nil, diagnostics.Failure(diagnostics.PostgreSQLParseConfig, err)
	}
	db := sqlx.NewDb(stdlib.OpenDB(*cfg), "pgx")
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(30 * time.Minute)
	db.SetConnMaxIdleTime(5 * time.Minute)
	return db, nil
}
