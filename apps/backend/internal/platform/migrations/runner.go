package migrations

import (
	"context"
	"database/sql"
	"fmt"

	"finance-tracker/apps/api/internal/platform/diagnostics"
	embedded "finance-tracker/apps/api/migrations"

	"github.com/jackc/pgx/v5"
	"github.com/pressly/goose/v3"
	"github.com/pressly/goose/v3/lock"
)

type Status struct {
	Version int64
	State   string
}

type Runner struct {
	db          *sql.DB
	runtimeRole string
}

func New(db *sql.DB, runtimeRole string) *Runner {
	return &Runner{db: db, runtimeRole: runtimeRole}
}

func (r *Runner) Up(ctx context.Context) (int, error) {
	locker, err := lock.NewPostgresSessionLocker()
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationInitializeMigrationLock, err)
	}
	conn, err := r.db.Conn(ctx)
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationAcquireMigrationConnection, err)
	}
	defer conn.Close()
	if err := locker.SessionLock(ctx, conn); err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationAcquireMigrationLock, err)
	}
	count, runErr := r.upLocked(ctx)
	unlockErr := locker.SessionUnlock(ctx, conn)
	if runErr != nil {
		return 0, runErr
	}
	if unlockErr != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationReleaseMigrationLock, unlockErr)
	}
	return count, nil
}

func (r *Runner) upLocked(ctx context.Context) (int, error) {
	if err := r.preparePrivileges(ctx); err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationPrepareMigrationPrivileges, err)
	}
	provider, err := r.provider()
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationInitializeMigrationProvider, err)
	}
	results, err := provider.Up(ctx)
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationDatabaseMigration, err)
	}
	if err := r.applyRuntimeGrants(ctx); err != nil {
		return 0, diagnostics.Failure(diagnostics.MigrationApplyRuntimeDatabaseGrants, err)
	}
	return len(results), nil
}

func (r *Runner) Status(ctx context.Context) ([]Status, error) {
	provider, err := r.provider()
	if err != nil {
		return nil, diagnostics.Failure(diagnostics.MigrationInitializeMigrationProvider, err)
	}
	items, err := provider.Status(ctx)
	if err != nil {
		return nil, diagnostics.Failure(diagnostics.MigrationReadMigrationStatus, err)
	}
	statuses := make([]Status, 0, len(items))
	for _, item := range items {
		statuses = append(statuses, Status{Version: item.Source.Version, State: string(item.State)})
	}
	return statuses, nil
}

func (r *Runner) provider() (*goose.Provider, error) {
	return goose.NewProvider(goose.DialectPostgres, r.db, embedded.Files)
}

func (r *Runner) preparePrivileges(ctx context.Context) error {
	schema, role, err := r.quotedNames(ctx)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, fmt.Sprintf(
		`GRANT USAGE ON SCHEMA %s TO %s`, schema, role))
	return err
}

func (r *Runner) applyRuntimeGrants(ctx context.Context) error {
	schema, role, err := r.quotedNames(ctx)
	if err != nil {
		return err
	}
	_, err = r.db.ExecContext(ctx, fmt.Sprintf(
		`REVOKE ALL PRIVILEGES ON TABLE %s.users, %s.sessions, %s.security_events,
		     %s.auth_rate_limit_attempts, %s.accounts, %s.categories,
		     %s.transactions, %s.idempotency_records, %s.goose_db_version FROM %s;
		 GRANT SELECT, INSERT, UPDATE ON TABLE %s.users TO %s;
		 GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s.sessions TO %s;
		 GRANT SELECT, INSERT ON TABLE %s.security_events TO %s;
		 GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s.auth_rate_limit_attempts TO %s;
		 GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s.accounts TO %s;
		 GRANT SELECT, INSERT, DELETE ON TABLE %s.categories TO %s;
		 GRANT UPDATE (name, name_normalized, color, icon, archived_at, version, updated_at, first_used_at) ON TABLE %s.categories TO %s;
		 GRANT SELECT, INSERT, DELETE ON TABLE %s.transactions TO %s;
		 GRANT UPDATE (type, amount_minor, source_account_id, destination_account_id,
		     category_id, note, occurred_at, version, updated_at,
		     deleted_at, undo_expires_at, undo_token_hash) ON TABLE %s.transactions TO %s;
		 GRANT SELECT, INSERT, UPDATE ON TABLE %s.idempotency_records TO %s;
		 GRANT SELECT ON TABLE %s.goose_db_version TO %s`,
		schema, schema, schema, schema, schema, schema, schema, schema, schema, role,
		schema, role, schema, role, schema, role, schema, role,
		schema, role, schema, role, schema, role, schema, role, schema, role, schema, role, schema, role))
	return err
}

func (r *Runner) quotedNames(ctx context.Context) (string, string, error) {
	var schema string
	if err := r.db.QueryRowContext(ctx, `SELECT current_schema()`).Scan(&schema); err != nil {
		return "", "", diagnostics.Failure(diagnostics.MigrationCurrentSchemaQuery, err)
	}
	if schema == "" {
		return "", "", diagnostics.Failure(diagnostics.MigrationCurrentSchemaMissing, nil)
	}
	return pgx.Identifier{schema}.Sanitize(), pgx.Identifier{r.runtimeRole}.Sanitize(), nil
}
