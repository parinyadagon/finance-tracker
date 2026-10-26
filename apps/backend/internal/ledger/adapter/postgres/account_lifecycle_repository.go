package postgres

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
	"github.com/jackc/pgx/v5/pgconn"
)

var _ application.AccountLifecycleStore = (*Repository)(nil)

func (r *Repository) WithinAccountLifecycle(ctx context.Context, operation func(application.AccountLifecycleTransaction) error) error {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelReadCommitted})
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	if err := operation(&ledgerTransaction{tx: tx}); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return diagnostics.Failure(diagnostics.LedgerTransactionCommit, err)
	}
	return nil
}

func (t *ledgerTransaction) LockLifecycleAccounts(ctx context.Context, owner domain.UserID, target domain.AccountID) error {
	var ids []string
	if err := t.tx.SelectContext(ctx, &ids, `SELECT id::text FROM accounts WHERE user_id=$1 AND (archived_at IS NULL OR id=$2) ORDER BY id`, owner, target); err != nil {
		return diagnostics.Failure(diagnostics.LedgerAccountLock, err)
	}
	for _, id := range ids {
		if _, err := t.lockAccount(ctx, owner, domain.AccountID(id), true); err != nil {
			return err
		}
	}
	return nil
}

func (t *ledgerTransaction) DecisionTime(ctx context.Context) (time.Time, error) {
	var at time.Time
	if err := t.tx.GetContext(ctx, &at, `SELECT statement_timestamp()`); err != nil {
		return time.Time{}, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	return at.UTC(), nil
}

func managedAccountQuery() string {
	return `SELECT ` + accountSnapshotFields + `, a.archived_at IS NOT NULL AS archived, ` + accountBalanceExpression("$2::timestamptz") + ` FROM accounts a WHERE a.user_id=$1`
}

type managedAccountRow struct {
	accountRow
	Archived bool `db:"archived"`
}

func (r managedAccountRow) managed() application.ManagedAccount {
	return application.ManagedAccount{AccountResult: r.result(), Archived: r.Archived}
}

func (t *ledgerTransaction) ReadManagedAccount(ctx context.Context, owner domain.UserID, id domain.AccountID, at time.Time) (application.ManagedAccountSnapshot, error) {
	var row managedAccountRow
	if err := t.tx.GetContext(ctx, &row, managedAccountQuery()+` AND a.id=$3`, owner, at, id); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return application.ManagedAccountSnapshot{}, application.ErrAccountNotFound
		}
		return application.ManagedAccountSnapshot{}, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	return application.ManagedAccountSnapshot{AsOf: at, Account: row.managed()}, nil
}

func (r *Repository) ListManagedAccounts(ctx context.Context, owner domain.UserID) (application.ManagedAccountsSnapshot, error) {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return application.ManagedAccountsSnapshot{}, diagnostics.Failure(diagnostics.LedgerTransactionBegin, err)
	}
	defer func() { _ = tx.Rollback() }()
	cutoff, err := (&ledgerTransaction{tx: tx}).DecisionTime(ctx)
	if err != nil {
		return application.ManagedAccountsSnapshot{}, err
	}
	var rows []managedAccountRow
	if err := tx.SelectContext(ctx, &rows, managedAccountQuery()+` ORDER BY a.created_at, a.id`, owner, cutoff); err != nil {
		return application.ManagedAccountsSnapshot{}, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	result := application.ManagedAccountsSnapshot{AsOf: cutoff, Accounts: make([]application.ManagedAccount, len(rows))}
	for i := range rows {
		result.Accounts[i] = rows[i].managed()
	}
	if err := tx.Commit(); err != nil {
		return application.ManagedAccountsSnapshot{}, diagnostics.Failure(diagnostics.LedgerTransactionCommit, err)
	}
	return result, nil
}

func (t *ledgerTransaction) CountActiveAccounts(ctx context.Context, owner domain.UserID) (int, error) {
	var count int
	err := t.tx.GetContext(ctx, &count, `SELECT count(*) FROM accounts WHERE user_id=$1 AND archived_at IS NULL`, owner)
	if err != nil {
		return 0, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	return count, err
}

func (t *ledgerTransaction) HasAccountReferences(ctx context.Context, owner domain.UserID, id domain.AccountID) (bool, error) {
	var used bool
	err := t.tx.GetContext(ctx, &used, `SELECT EXISTS(SELECT 1 FROM transactions WHERE user_id=$1 AND (source_account_id=$2 OR destination_account_id=$2))`, owner, id)
	if err != nil {
		return false, diagnostics.Failure(diagnostics.LedgerAccountSnapshotQuery, err)
	}
	return used, err
}

func (t *ledgerTransaction) SaveAccountLifecycle(ctx context.Context, account domain.FinancialAccount) error {
	result, err := t.tx.ExecContext(ctx, `UPDATE accounts SET name=$3, name_normalized=$4, type=$5, archived_at=$6, version=$7, updated_at=clock_timestamp() WHERE user_id=$1 AND id=$2 AND version=$8`, account.OwnerID(), account.ID(), account.Name().Value(), account.Name().ComparisonKey(), account.Type(), account.ArchivedAt(), account.Version(), account.Version()-1)
	if err != nil {
		var pg *pgconn.PgError
		if errors.As(err, &pg) && pg.ConstraintName == "accounts_active_name_key" {
			return application.ErrAccountNameConflict
		}
		return diagnostics.Failure(diagnostics.LedgerAccountUpdate, err)
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		return diagnostics.Failure(diagnostics.LedgerAccountUpdateInvariant, err)
	}
	return nil
}

func (t *ledgerTransaction) DeleteAccount(ctx context.Context, owner domain.UserID, id domain.AccountID) error {
	result, err := t.tx.ExecContext(ctx, `DELETE FROM accounts WHERE user_id=$1 AND id=$2`, owner, id)
	if err != nil {
		return diagnostics.Failure(diagnostics.LedgerAccountUpdate, err)
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		return diagnostics.Failure(diagnostics.LedgerAccountUpdateInvariant, err)
	}
	return nil
}
