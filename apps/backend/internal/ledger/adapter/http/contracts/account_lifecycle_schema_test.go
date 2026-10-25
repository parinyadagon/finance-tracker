package contracts

import (
	"encoding/json"
	"testing"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func TestManagedAccountSchemaPreservesWireShapeAndLegacyRoot(t *testing.T) {
	bundle, err := contractschema.Render([]contractschema.Entry{AccountSummary(), ManagedAccount(), ManagedAccountSnapshot(), ManagedAccounts(), ManagedAccountConflict()})
	if err != nil {
		t.Fatal(err)
	}
	var schema jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas["managed-account"], &schema); err != nil {
		t.Fatal(err)
	}
	wire, err := json.Marshal(ledgerhttp.ManagedAccountResponse{})
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(wire, &fields); err != nil {
		t.Fatal(err)
	}
	if len(fields) != 9 || len(schema.Required) != 9 || schema.Properties.Len() != 9 {
		t.Fatalf("managed wire fields %s", wire)
	}
	for name := range fields {
		if _, ok := schema.Properties.Get(name); !ok {
			t.Fatalf("wire field missing %s", name)
		}
	}
	balance, _ := schema.Properties.Get("balanceMinor")
	if balance.Pattern != signedBalancePattern() {
		t.Fatal("managed balance must constrain int64")
	}
	var old jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas["account-summary"], &old); err != nil {
		t.Fatal(err)
	}
	if old.Properties.Len() != 8 {
		t.Fatal("active contract widened")
	}
	oldBalance, _ := old.Properties.Get("balanceMinor")
	if oldBalance.Pattern != `^-?\d+$` {
		t.Fatal("legacy acceptance narrowed")
	}
}
