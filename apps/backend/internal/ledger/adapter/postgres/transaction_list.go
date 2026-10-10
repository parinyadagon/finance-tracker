package postgres

import (
	"context"
	"database/sql"
	"errors"
	"strconv"
	"strings"

	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/diagnostics"
)

var _ application.TransactionListReader = (*Repository)(nil)

// SQL ordering is chosen only from this whitelist; user input never becomes SQL.
var transactionListOrders = map[string]string{
	"newest":      "t.occurred_at DESC,t.id DESC",
	"oldest":      "t.occurred_at ASC,t.id ASC",
	"amount-desc": "t.amount_minor DESC,t.occurred_at DESC,t.id DESC",
	"amount-asc":  "t.amount_minor ASC,t.occurred_at ASC,t.id ASC",
}

func (r *Repository) ListTransactions(ctx context.Context, owner domain.UserID, q application.TransactionListQuery) (application.TransactionPageResult, error) {
	order, ok := transactionListOrders[q.Sort]
	if !ok || q.Page < 1 || int64(q.Page) > 2147483647 || q.PageSize < 1 || q.PageSize > application.MaxTransactionPageSize {
		return application.TransactionPageResult{}, errors.New("invalid transaction list query")
	}
	args := []any{owner}
	conditions := []string{"t.user_id=$1", "t.deleted_at IS NULL"}
	parameter := func(value any) string { args = append(args, value); return "$" + strconv.Itoa(len(args)) }
	if q.Search != "" {
		conditions = append(conditions, "strpos(lower(COALESCE(t.note,'')),lower("+parameter(q.Search)+"))>0")
	}
	if q.From != nil {
		conditions = append(conditions, "t.occurred_at>="+parameter(*q.From))
	}
	if q.Until != nil {
		conditions = append(conditions, "t.occurred_at<"+parameter(*q.Until))
	}
	if q.Type != "" {
		conditions = append(conditions, "t.type="+parameter(q.Type))
	}
	if q.AccountID != "" {
		p := parameter(q.AccountID)
		conditions = append(conditions, "(t.source_account_id="+p+" OR t.destination_account_id="+p+")")
	}
	if q.CategoryID != "" {
		conditions = append(conditions, "t.category_id="+parameter(q.CategoryID))
	}
	where := strings.Join(conditions, " AND ")
	// Count and page share a repeatable-read snapshot without locking ledger rows.
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return application.TransactionPageResult{}, diagnostics.Failure(diagnostics.LedgerTransactionListBegin, err)
	}
	defer tx.Rollback()
	page := application.TransactionPageResult{Page: q.Page, PageSize: q.PageSize}
	if err := tx.GetContext(ctx, &page.Total, "SELECT count(*) FROM transactions t WHERE "+where, args...); err != nil {
		return application.TransactionPageResult{}, diagnostics.Failure(diagnostics.LedgerTransactionListCount, err)
	}
	limit := parameter(q.PageSize)
	offset := parameter((int64(q.Page) - 1) * int64(q.PageSize))
	rows := make([]transactionRow, 0)
	if err := tx.SelectContext(ctx, &rows, `SELECT t.id::text,t.type,t.amount_minor,t.source_account_id::text,
 s.name AS source_account_name,t.destination_account_id::text,d.name AS destination_account_name,
 t.category_id::text,c.name AS category_name,t.note,t.occurred_at,t.version
 FROM transactions t
 LEFT JOIN accounts s ON s.user_id=t.user_id AND s.id=t.source_account_id
 LEFT JOIN accounts d ON d.user_id=t.user_id AND d.id=t.destination_account_id
 LEFT JOIN categories c ON c.user_id=t.user_id AND c.id=t.category_id
 WHERE `+where+" ORDER BY "+order+" LIMIT "+limit+" OFFSET "+offset, args...); err != nil {
		return application.TransactionPageResult{}, diagnostics.Failure(diagnostics.LedgerTransactionListPage, err)
	}
	page.Items = make([]application.TransactionResult, len(rows))
	for i, row := range rows {
		page.Items[i] = row.result()
	}
	if err := tx.Commit(); err != nil {
		return application.TransactionPageResult{}, diagnostics.Failure(diagnostics.LedgerTransactionListCommit, err)
	}
	return page, nil
}

func (r *Repository) ReadFilterOptions(ctx context.Context, owner domain.UserID) (application.TransactionFilterOptionsResult, error) {
	tx, err := r.db.BeginTxx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return application.TransactionFilterOptionsResult{}, diagnostics.Failure(diagnostics.LedgerTransactionFilterBegin, err)
	}
	defer tx.Rollback()
	type optionRow struct {
		ID       string `db:"id"`
		Name     string `db:"name"`
		Type     string `db:"type"`
		Archived bool   `db:"archived"`
	}
	read := func(table string) ([]application.TransactionFilterOption, error) {
		// table is a caller-owned constant, never a query parameter.
		var rows []optionRow
		if err := tx.SelectContext(ctx, &rows, "SELECT id::text,name,type,archived_at IS NOT NULL AS archived FROM "+table+" WHERE user_id=$1 ORDER BY name_normalized,id", owner); err != nil {
			return nil, diagnostics.Failure(diagnostics.LedgerTransactionFilterQuery, err)
		}
		result := make([]application.TransactionFilterOption, len(rows))
		for i, o := range rows {
			result[i] = application.TransactionFilterOption{ID: o.ID, Name: o.Name, Type: o.Type, Archived: o.Archived}
		}
		return result, nil
	}
	accounts, err := read("accounts")
	if err != nil {
		return application.TransactionFilterOptionsResult{}, err
	}
	categories, err := read("categories")
	if err != nil {
		return application.TransactionFilterOptionsResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return application.TransactionFilterOptionsResult{}, diagnostics.Failure(diagnostics.LedgerTransactionFilterCommit, err)
	}
	return application.TransactionFilterOptionsResult{Accounts: accounts, Categories: categories}, nil
}
