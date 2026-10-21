package postgres_test

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	ledgerpostgres "finance-tracker/apps/api/internal/ledger/adapter/postgres"
	"finance-tracker/apps/api/internal/ledger/application"
	"github.com/jackc/pgx/v5"
)

func TestTransactionListRepositoryFiltersAndPages(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := context.Background()
	service := application.NewTransactionListService(ledgerpostgres.NewRepository(f.runtime))
	var ids []string
	for i := 0; i < 3; i++ {
		input := f.input
		input.Note = "Café literal%_\\"
		input.AmountMinor = int64(100 + i)
		input.OccurredAt = f.now.Add(-time.Duration(i) * time.Second)
		result, err := f.service.CreateIncome(ctx, f.owner, "list-filter-0123456789"+time.Duration(i).String(), input)
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, result.ID)
	}
	input := application.TransactionListInput{Search: "cafe\u0301 LITERAL%_\\", From: "2026-09-28", To: "2026-09-28", Type: "income", AccountID: f.input.DestinationAccountID, CategoryID: f.input.CategoryID, PageSize: 2}
	page, err := service.ListTransactions(ctx, f.owner, input)
	if err != nil || page.Total != 3 || page.Page != 1 || page.PageSize != 2 || len(page.Items) != 2 || page.Items[0].ID != ids[0] || page.Items[1].ID != ids[1] {
		t.Fatalf("page=%#v err=%v", page, err)
	}
	input.Page = 2
	page, err = service.ListTransactions(ctx, f.owner, input)
	if err != nil || page.Total != 3 || len(page.Items) != 1 || page.Items[0].ID != ids[2] {
		t.Fatalf("page=%#v err=%v", page, err)
	}
	input.Page = 3
	page, err = service.ListTransactions(ctx, f.owner, input)
	if err != nil || page.Total != 3 || page.Items == nil || len(page.Items) != 0 {
		t.Fatalf("page=%#v err=%v", page, err)
	}
}

func TestTransactionListBangkokInclusiveCalendarBoundaries(t *testing.T) {
	f := newIncomeFixture(t)
	for _, instant := range []string{"2026-09-27T16:59:59.999999Z", "2026-09-27T17:00:00Z", "2026-09-28T16:59:59.999999Z", "2026-09-28T17:00:00Z"} {
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at)
 VALUES(gen_random_uuid(),$1,'income',1,$2,$3,$4::timestamptz)`, f.owner, f.input.DestinationAccountID, f.input.CategoryID, instant); err != nil {
			t.Fatal(err)
		}
	}
	list := application.NewTransactionListService(ledgerpostgres.NewRepository(f.runtime))
	for _, tc := range []struct {
		from, to string
		want     int64
	}{
		{"2026-09-28", "2026-09-28", 2}, {"2026-09-28", "", 3}, {"", "2026-09-28", 3}, {"2026-09-29", "2026-09-29", 1},
	} {
		p, err := list.ListTransactions(context.Background(), f.owner, application.TransactionListInput{From: tc.from, To: tc.to})
		if err != nil || p.Total != tc.want || int64(len(p.Items)) != tc.want {
			t.Fatalf("from=%s to=%s page=%#v err=%v", tc.from, tc.to, p, err)
		}
	}
}

func TestTransactionListCountAndPageShareSnapshotDuringDeletion(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := incomeContext(t)
	created, err := f.service.CreateIncome(ctx, f.owner, "snapshot-intent-0123456789", f.input)
	if err != nil {
		t.Fatal(err)
	}
	locker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer locker.Rollback()
	if _, err := locker.ExecContext(ctx, `LOCK TABLE categories IN ACCESS EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	list := application.NewTransactionListService(ledgerpostgres.NewRepository(f.runtime))
	type outcome struct {
		page application.TransactionPageResult
		err  error
	}
	done := make(chan outcome, 1)
	go func() {
		p, e := list.ListTransactions(ctx, f.owner, application.TransactionListInput{})
		done <- outcome{p, e}
	}()
	// Count has established the snapshot; the labels SELECT waits at categories.
	waitForIncomeLock(t, f.migrator, "categories")
	if _, err := locker.ExecContext(ctx, `UPDATE transactions SET note='changed after count',version=2,deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('02',32),'hex') WHERE id=$1`, created.ID); err != nil {
		t.Fatal(err)
	}
	if err := locker.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case result := <-done:
		if result.err != nil || result.page.Total != 1 || len(result.page.Items) != 1 || result.page.Items[0].Version != 1 || result.page.Items[0].Note == nil || *result.page.Items[0].Note != "Café" {
			t.Fatalf("snapshot=%#v err=%v", result.page, result.err)
		}
	case <-ctx.Done():
		t.Fatal("list did not finish")
	}
	page, err := list.ListTransactions(ctx, f.owner, application.TransactionListInput{})
	if err != nil || page.Total != 0 || len(page.Items) != 0 {
		t.Fatalf("fresh page=%#v err=%v", page, err)
	}
}

func TestTransactionFilterOptionsShareSnapshotDuringArchive(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := incomeContext(t)
	locker, err := f.migrator.BeginTxx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer locker.Rollback()
	if _, err := locker.ExecContext(ctx, `LOCK TABLE categories IN ACCESS EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	list := application.NewTransactionListService(ledgerpostgres.NewRepository(f.runtime))
	type outcome struct {
		options application.TransactionFilterOptionsResult
		err     error
	}
	done := make(chan outcome, 1)
	go func() { o, e := list.ReadFilterOptions(ctx, f.owner); done <- outcome{o, e} }()
	waitForIncomeLock(t, f.migrator, "categories")
	if _, err := locker.ExecContext(ctx, `UPDATE accounts SET name='Changed',name_normalized='changed' WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	if _, err := locker.ExecContext(ctx, `UPDATE categories SET archived_at=now() WHERE id=$1`, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	if err := locker.Commit(); err != nil {
		t.Fatal(err)
	}
	select {
	case result := <-done:
		if result.err != nil || len(result.options.Accounts) != 1 || result.options.Accounts[0].Name != "Cash" {
			t.Fatalf("snapshot=%#v err=%v", result.options, result.err)
		}
		for _, c := range result.options.Categories {
			if c.ID == f.input.CategoryID && c.Archived {
				t.Fatal("mixed options snapshot")
			}
		}
	case <-ctx.Done():
		t.Fatal("options did not finish")
	}
	fresh, err := list.ReadFilterOptions(ctx, f.owner)
	if err != nil || fresh.Accounts[0].Name != "Changed" {
		t.Fatalf("fresh=%#v err=%v", fresh, err)
	}
	found := false
	for _, c := range fresh.Categories {
		if c.ID == f.input.CategoryID && c.Archived {
			found = true
		}
	}
	if !found {
		t.Fatal("fresh archive missing")
	}
}

func TestTransactionListQueryPlans(t *testing.T) {
	f := newIncomeFixture(t)
	if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,note,occurred_at)
 SELECT gen_random_uuid(),$1,CASE WHEN g%100=0 THEN 'income' ELSE 'adjustment' END,
 g%500+1,$2,CASE WHEN g%100=0 THEN $3::uuid ELSE NULL END,'plan fixture',$4::timestamptz-g*interval '15 seconds'
 FROM generate_series(1,10000) AS g`, f.owner, f.input.DestinationAccountID, f.input.CategoryID, f.now); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`ANALYZE transactions`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, query, index string }{
		{"amount", `SELECT id FROM transactions WHERE user_id=$1 AND deleted_at IS NULL ORDER BY amount_minor DESC,occurred_at DESC,id DESC LIMIT 20`, "transactions_user_amount_idx"},
		{"type", `SELECT id FROM transactions WHERE user_id=$1 AND deleted_at IS NULL AND type='income' ORDER BY occurred_at DESC,id DESC LIMIT 20`, "transactions_user_type_occurred_at_idx"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var raw string
			if err := f.runtime.Get(&raw, "EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) "+tc.query, f.owner); err != nil {
				t.Fatal(err)
			}
			type node struct {
				Kind  string            `json:"Node Type"`
				Index string            `json:"Index Name"`
				Plans []json.RawMessage `json:"Plans"`
			}
			var plans []struct {
				Plan          json.RawMessage
				ExecutionTime float64 `json:"Execution Time"`
			}
			if err := json.Unmarshal([]byte(raw), &plans); err != nil {
				t.Fatal(err)
			}
			var kinds, indexes []string
			var walk func(json.RawMessage)
			walk = func(r json.RawMessage) {
				var n node
				if err := json.Unmarshal(r, &n); err != nil {
					t.Fatal(err)
				}
				kinds = append(kinds, n.Kind)
				if n.Index != "" {
					indexes = append(indexes, n.Index)
				}
				for _, p := range n.Plans {
					walk(p)
				}
			}
			walk(plans[0].Plan)
			t.Logf("10k rows: nodes=%v indexes=%v executionMs=%.3f", kinds, indexes, plans[0].ExecutionTime)
			found := false
			for _, index := range indexes {
				if index == tc.index {
					found = true
				}
			}
			if !found {
				t.Fatalf("query did not use browsing index %s", tc.index)
			}
		})
	}
}

func TestTransactionListHistoryTypesDatesArchivesOwnersAndSorts(t *testing.T) {
	f := newIncomeFixture(t)
	ctx := context.Background()
	repo := ledgerpostgres.NewRepository(f.runtime)
	ledger := application.NewAccountService(repo, repo)
	ledgerOnboarding := application.NewOnboardingService(repo)
	list := application.NewTransactionListService(repo)
	b, err := ledger.CreateAccount(ctx, f.owner, application.CreateAccountInput{Name: "Bank", AccountType: "bank", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var expenseCategory string
	if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	ids := make([]string, 8)
	for i, tx := range []struct {
		kind                          string
		amount                        int64
		source, destination, category any
		note                          string
		occurred                      time.Time
		deleted                       bool
	}{
		{"income", 100, nil, f.input.DestinationAccountID, f.input.CategoryID, "Café literal%_\\", f.now, false},
		{"expense", 300, f.input.DestinationAccountID, nil, expenseCategory, "expense", f.now, false},
		{"transfer", 100, f.input.DestinationAccountID, b.ID, nil, "transfer", f.now, false},
		{"adjustment", 200, f.input.DestinationAccountID, nil, nil, "negative reason", f.now, false},
		{"adjustment", 200, nil, b.ID, nil, "positive reason", f.now.Add(time.Second), false},
		{"income", 100, nil, f.input.DestinationAccountID, f.input.CategoryID, "before day", time.Date(2026, 9, 27, 16, 59, 59, 999999000, time.UTC), false},
		{"income", 999, nil, f.input.DestinationAccountID, f.input.CategoryID, "next day", time.Date(2026, 9, 28, 17, 0, 0, 0, time.UTC), false},
		{"income", 600, nil, f.input.DestinationAccountID, f.input.CategoryID, "deleted", f.now, true},
	} {
		ids[i] = fmt.Sprintf("80000000-0000-0000-0000-%012d", i+1)
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, ids[i], f.owner, tx.kind, tx.amount, tx.source, tx.destination, tx.category, tx.note, tx.occurred); err != nil {
			t.Fatal(err)
		}
		if tx.deleted {
			if _, err := f.migrator.Exec(`UPDATE transactions SET deleted_at=now(),undo_expires_at=now()+interval '10 seconds',undo_token_hash=decode(repeat('02',32),'hex') WHERE id=$1`, ids[i]); err != nil {
				t.Fatal(err)
			}
		}
	}
	for _, sort := range []struct {
		name      string
		positions []int
	}{
		{"newest", []int{4, 3, 2, 1, 0}}, {"oldest", []int{0, 1, 2, 3, 4}},
		{"amount-desc", []int{1, 4, 3, 2, 0}}, {"amount-asc", []int{0, 2, 3, 4, 1}},
	} {
		t.Run(sort.name, func(t *testing.T) {
			var got []string
			want := make([]string, len(sort.positions))
			for i, p := range sort.positions {
				want[i] = ids[p]
			}
			for page := 1; page <= 3; page++ {
				result, err := list.ListTransactions(ctx, f.owner, application.TransactionListInput{From: "2026-09-28", To: "2026-09-28", Sort: sort.name, Page: page, PageSize: 2})
				if err != nil || result.Total != 5 {
					t.Fatalf("result=%#v err=%v", result, err)
				}
				for _, item := range result.Items {
					got = append(got, item.ID)
				}
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("got=%v want=%v", got, want)
			}
		})
	}
	for _, filter := range []struct {
		name  string
		input application.TransactionListInput
		want  []string
	}{
		{"income", application.TransactionListInput{Type: "income"}, []string{ids[0]}},
		{"expense", application.TransactionListInput{Type: "expense"}, []string{ids[1]}},
		{"transfer", application.TransactionListInput{Type: "transfer"}, []string{ids[2]}},
		{"adjustment", application.TransactionListInput{Type: "adjustment"}, []string{ids[4], ids[3]}},
		{"account either side", application.TransactionListInput{AccountID: b.ID}, []string{ids[4], ids[2]}},
		{"category", application.TransactionListInput{CategoryID: expenseCategory}, []string{ids[1]}},
		{"literal case folded search", application.TransactionListInput{Search: "CAFE\u0301 LITERAL%_\\"}, []string{ids[0]}},
		{"no match", application.TransactionListInput{Search: "missing"}, []string{}},
	} {
		t.Run(filter.name, func(t *testing.T) {
			q := filter.input
			q.From = "2026-09-28"
			q.To = "2026-09-28"
			result, err := list.ListTransactions(ctx, f.owner, q)
			got := make([]string, 0)
			for _, i := range result.Items {
				got = append(got, i.ID)
			}
			if err != nil || !reflect.DeepEqual(got, filter.want) || result.Total != int64(len(filter.want)) {
				t.Fatalf("result=%#v got=%v want=%v err=%v", result, got, filter.want, err)
			}
		})
	}
	// Reading history must not change first-use markers, version, or idempotency state.
	assertTableCount(t, f.migrator, "transactions", 8)
	assertTableCount(t, f.migrator, "idempotency_records", 0)
	var unchanged bool
	if err := f.migrator.Get(&unchanged, `SELECT bool_and(version=1 AND first_used_at IS NULL) FROM accounts WHERE user_id=$1`, f.owner); err != nil || !unchanged {
		t.Fatalf("unchanged=%v err=%v", unchanged, err)
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET archived_at=now() WHERE id=$1`, f.input.DestinationAccountID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET archived_at=now() WHERE id=$1`, f.input.CategoryID); err != nil {
		t.Fatal(err)
	}
	page, err := list.ListTransactions(ctx, f.owner, application.TransactionListInput{Type: "income", From: "2026-09-28", To: "2026-09-28"})
	if err != nil || len(page.Items) != 1 || page.Items[0].DestinationAccountName == nil || *page.Items[0].DestinationAccountName != "Cash" || page.Items[0].CategoryName == nil {
		t.Fatalf("archive page=%#v err=%v", page, err)
	}
	options, err := list.ReadFilterOptions(ctx, f.owner)
	if err != nil || len(options.Accounts) != 2 || len(options.Categories) != 18 {
		t.Fatalf("options=%#v err=%v", options, err)
	}
	archived := 0
	for _, o := range append(options.Accounts, options.Categories...) {
		if o.ID == f.input.DestinationAccountID || o.ID == f.input.CategoryID {
			if !o.Archived {
				t.Fatalf("archive option=%#v", o)
			}
			archived++
		}
	}
	if archived != 2 {
		t.Fatalf("archived options=%d", archived)
	}
	other := insertLedgerUser(t, f.migrator, "list_other")
	otherAccount, err := ledgerOnboarding.CreateFirstAccount(ctx, other, application.CreateFirstAccountInput{Name: "Foreign", AccountType: "cash", TrackingStartDate: "2026-09-28"})
	if err != nil {
		t.Fatal(err)
	}
	var otherCat string
	if err := f.migrator.Get(&otherCat, `SELECT id::text FROM categories WHERE user_id=$1 LIMIT 1`, other); err != nil {
		t.Fatal(err)
	}
	for _, q := range []application.TransactionListInput{{}, {AccountID: otherAccount.ID}, {CategoryID: otherCat}} {
		owner := f.owner
		if q.AccountID == "" && q.CategoryID == "" {
			owner = other
		}
		p, err := list.ListTransactions(ctx, owner, q)
		if err != nil || p.Total != 0 || len(p.Items) != 0 {
			t.Fatalf("foreign page=%#v err=%v", p, err)
		}
	}
	foreignOptions, err := list.ReadFilterOptions(ctx, other)
	if err != nil || len(foreignOptions.Accounts) != 1 || foreignOptions.Accounts[0].ID != otherAccount.ID {
		t.Fatalf("foreign options=%#v err=%v", foreignOptions, err)
	}
	seen := map[string]bool{}
	for _, o := range options.Categories {
		seen[o.ID] = true
	}
	for _, o := range foreignOptions.Categories {
		if seen[o.ID] {
			t.Fatal("cross-owner category option")
		}
	}
}

func TestTransactionListReadFailuresReturnNoPartialResults(t *testing.T) {
	f := newIncomeFixture(t)
	repo := ledgerpostgres.NewRepository(f.runtime)
	service := application.NewTransactionListService(repo)
	role := pgx.Identifier{os.Getenv("TEST_DATABASE_RUNTIME_ROLE")}.Sanitize()
	if _, err := f.migrator.Exec(`REVOKE SELECT ON categories FROM ` + role); err != nil {
		t.Fatal(err)
	}
	page, err := service.ListTransactions(context.Background(), f.owner, application.TransactionListInput{})
	if err == nil || page.Total != 0 || page.Items != nil || strings.Contains(err.Error(), "permission denied") {
		t.Fatalf("page=%#v err=%v", page, err)
	}
	options, err := service.ReadFilterOptions(context.Background(), f.owner)
	if err == nil || options.Accounts != nil || options.Categories != nil {
		t.Fatalf("partial options=%#v err=%v", options, err)
	}
	if _, err := f.migrator.Exec(`REVOKE SELECT ON transactions FROM ` + role); err != nil {
		t.Fatal(err)
	}
	page, err = service.ListTransactions(context.Background(), f.owner, application.TransactionListInput{})
	if err == nil || page.Items != nil {
		t.Fatalf("page=%#v err=%v", page, err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := service.ListTransactions(ctx, f.owner, application.TransactionListInput{}); err == nil {
		t.Fatal("cancelled read succeeded")
	}
}
