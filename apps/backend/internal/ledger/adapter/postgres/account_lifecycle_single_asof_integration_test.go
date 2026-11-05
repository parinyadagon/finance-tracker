package postgres_test

import (
	"reflect"
	"testing"
	"time"
)

func TestAccountLifecycleFreshSingleAsOfMixedCorpus(t *testing.T) {
	f := newAccountLifecycleFixture(t)
	ctx := incomeContext(t)
	if _, err := f.lifecycle.ArchiveAccount(ctx, f.owner, f.input.AccountID, 1, -1000); err != nil {
		t.Fatal(err)
	}
	var expenseCategory string
	if err := f.migrator.Get(&expenseCategory, `SELECT id::text FROM categories WHERE user_id=$1 AND type='expense' ORDER BY id LIMIT 1`, f.owner); err != nil {
		t.Fatal(err)
	}
	var seedClock time.Time
	if err := f.migrator.Get(&seedClock, `SELECT clock_timestamp()`); err != nil {
		t.Fatal(err)
	}
	preTracking := time.Date(2026, 9, 27, 16, 59, 59, 999999000, time.UTC)
	for _, row := range []struct {
		kind                          string
		source, destination, category any
		amount                        int64
		at                            time.Time
		deletedAt                     any
	}{
		{"income", nil, f.input.AccountID, f.incomeFixture.input.CategoryID, 101, f.now, nil},
		{"expense", f.input.AccountID, nil, expenseCategory, 203, f.now, nil},
		{"transfer", f.input.AccountID, f.other, nil, 307, f.now, nil},
		{"transfer", f.other, f.input.AccountID, nil, 409, f.now, nil},
		{"adjustment", nil, f.input.AccountID, nil, 11, f.now, nil},
		{"adjustment", f.input.AccountID, nil, nil, 13, f.now, nil},
		{"income", nil, f.input.AccountID, f.incomeFixture.input.CategoryID, 701, seedClock.Add(24 * time.Hour), nil},
		{"income", nil, f.input.AccountID, f.incomeFixture.input.CategoryID, 809, f.now, seedClock},
		{"income", nil, f.input.AccountID, f.incomeFixture.input.CategoryID, 907, preTracking, nil},
	} {
		if _, err := f.migrator.Exec(`INSERT INTO transactions(id,user_id,type,amount_minor,source_account_id,destination_account_id,category_id,note,occurred_at,deleted_at,undo_expires_at,undo_token_hash) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,'controlled single-asOf fixture',$7,$8::timestamptz,$8::timestamptz+interval '10 seconds',CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE decode(repeat('31',32),'hex') END)`, f.owner, row.kind, row.amount, row.source, row.destination, row.category, row.at, row.deletedAt); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.migrator.Exec(`UPDATE accounts SET first_used_at=$2 WHERE user_id=$1`, f.owner, seedClock); err != nil {
		t.Fatal(err)
	}
	if _, err := f.migrator.Exec(`UPDATE categories SET first_used_at=$2 WHERE user_id=$1 AND id IN ($3,$4)`, f.owner, seedClock, f.incomeFixture.input.CategoryID, expenseCategory); err != nil {
		t.Fatal(err)
	}
	t.Log("controlled SQL corpus includes future, deleted and pre-tracking rows; this fixture does not claim that public APIs accept future or pre-tracking dates")
	before := freshLifecycleSnapshot(t, f)
	snapshot, err := f.lifecycle.ListManagedAccounts(ctx, f.owner)
	if err != nil {
		t.Fatal(err)
	}
	var readCompleted time.Time
	if err := f.migrator.Get(&readCompleted, `SELECT clock_timestamp()`); err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Accounts) != 2 || snapshot.AsOf.Before(seedClock) || snapshot.AsOf.After(readCompleted) {
		t.Fatalf("management snapshot membership/cutoff %#v", snapshot)
	}
	seen := make(map[string]bool, 2)
	for _, account := range snapshot.Accounts {
		want, version, archived := int64(-1002), int32(2), true
		if account.ID == f.other {
			want, version, archived = 98, 1, false
		} else if account.ID != f.input.AccountID {
			t.Fatalf("unexpected account %s", account.ID)
		}
		if seen[account.ID] || account.BalanceMinor != want || account.Version != version || account.Archived != archived || !account.HasBeenUsed {
			t.Fatalf("single-cutoff literal oracle %#v want balance %d version %d archived %t", account, want, version, archived)
		}
		seen[account.ID] = true
		var sqlBalance int64
		if err := f.migrator.Get(&sqlBalance, `SELECT (a.opening_balance_minor::numeric+COALESCE(SUM(t.amount_minor::numeric) FILTER (WHERE t.destination_account_id=a.id),0)-COALESCE(SUM(t.amount_minor::numeric) FILTER (WHERE t.source_account_id=a.id),0))::bigint FROM accounts a LEFT JOIN transactions t ON t.user_id=a.user_id AND (t.source_account_id=a.id OR t.destination_account_id=a.id) AND t.deleted_at IS NULL AND t.occurred_at<=$2 AND (t.occurred_at AT TIME ZONE 'Asia/Bangkok')::date>=a.tracking_start_date WHERE a.user_id=$1 AND a.id=$3 GROUP BY a.id`, f.owner, snapshot.AsOf, account.ID); err != nil || sqlBalance != want {
			t.Fatalf("SQL at the response asOf got %d want %d %v", sqlBalance, want, err)
		}
	}
	var exactExclusions bool
	if err := f.migrator.Get(&exactExclusions, `SELECT count(*)=9 AND count(*) FILTER (WHERE deleted_at IS NOT NULL AND amount_minor=809)=1 AND count(*) FILTER (WHERE occurred_at>$2 AND amount_minor=701)=1 AND count(*) FILTER (WHERE (occurred_at AT TIME ZONE 'Asia/Bangkok')::date<'2026-09-28'::date AND amount_minor=907)=1 AND count(*) FILTER (WHERE deleted_at IS NULL AND occurred_at<=$2 AND (occurred_at AT TIME ZONE 'Asia/Bangkok')::date>='2026-09-28'::date)=6 FROM transactions WHERE user_id=$1`, f.owner, snapshot.AsOf); err != nil || !exactExclusions {
		t.Fatalf("single-asOf corpus exclusions %v", err)
	}
	if !reflect.DeepEqual(before, freshLifecycleSnapshot(t, f)) {
		t.Fatal("management read mutated owned rows or idempotency claims")
	}
}
