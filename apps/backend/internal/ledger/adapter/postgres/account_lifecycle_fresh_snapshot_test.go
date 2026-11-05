package postgres_test

import "testing"

type freshLifecycleRows struct {
	Accounts     map[string]string
	Categories   string
	Transactions string
	Claims       string
}

func freshLifecycleSnapshot(t *testing.T, f accountLifecycleFixture) freshLifecycleRows {
	t.Helper()
	var accounts []struct {
		ID  string `db:"id"`
		Row string `db:"row"`
	}
	if err := f.migrator.Select(&accounts, `SELECT id::text, to_jsonb(a)::text AS row FROM accounts a WHERE user_id=$1 ORDER BY id`, f.owner); err != nil {
		t.Fatal(err)
	}
	result := freshLifecycleRows{Accounts: make(map[string]string)}
	for _, a := range accounts {
		result.Accounts[a.ID] = a.Row
	}
	for _, q := range []struct {
		sql    string
		target *string
	}{
		{`SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]'::jsonb)::text FROM categories c WHERE user_id=$1`, &result.Categories},
		{`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb)::text FROM transactions t WHERE user_id=$1`, &result.Transactions},
		{`SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]'::jsonb)::text FROM idempotency_records i WHERE user_id=$1`, &result.Claims},
	} {
		if err := f.migrator.Get(q.target, q.sql, f.owner); err != nil {
			t.Fatal(err)
		}
	}
	return result
}
