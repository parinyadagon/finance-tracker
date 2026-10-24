package contracts

import (
	"encoding/json"
	"slices"
	"testing"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func TestDetailSchemaMatchesActualJSONShape(t *testing.T) {
	bundle, err := contractschema.Render([]contractschema.Entry{TransactionDetail()})
	if err != nil {
		t.Fatal(err)
	}
	var s jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas["transaction-detail"], &s); err != nil {
		t.Fatal(err)
	}
	wire, err := json.Marshal(ledgerhttp.TransactionDetailResponse{})
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(wire, &fields); err != nil {
		t.Fatal(err)
	}
	if s.Properties.Len() != len(fields) || len(s.Required) != len(fields) || len(fields) != 15 {
		t.Fatalf("shape does not match flattened wire JSON: %s", wire)
	}
	for name, value := range fields {
		property, ok := s.Properties.Get(name)
		if !ok || !slices.Contains(s.Required, name) {
			t.Fatalf("JSON field %s missing from required schema properties", name)
		}
		if value == nil && (len(property.AnyOf) != 2 || property.AnyOf[1].Type != "null") {
			t.Fatalf("pointer %s did not become required string|null", name)
		}
	}
	if s.AdditionalProperties == jsonschema.FalseSchema {
		t.Fatal("Detail must keep accepting additional fields")
	}
}

func TestDetailSchemaDoesNotConstrainSharedDTOs(t *testing.T) {
	r := jsonschema.Reflector{Anonymous: true, ExpandedStruct: true, AllowAdditionalProperties: true}
	for name, value := range map[string]any{
		"Summary": ledgerhttp.TransactionSummaryResponse{}, "Filter option": ledgerhttp.TransactionFilterOptionResponse{},
	} {
		s := r.Reflect(value)
		for pair := s.Properties.Oldest(); pair != nil; pair = pair.Next() {
			if pair.Value.Pattern != "" || len(pair.Value.Enum) != 0 || pair.Value.Minimum != "" || pair.Value.Maximum != "" {
				t.Fatalf("%s received Detail refinement at %s", name, pair.Key)
			}
		}
	}
}

func TestDetailRefinementFailsOnOrphanOrChangedPrimitive(t *testing.T) {
	r := jsonschema.Reflector{Anonymous: true, ExpandedStruct: true, AllowAdditionalProperties: true}
	for _, mode := range []string{"missing", "primitive"} {
		t.Run(mode, func(t *testing.T) {
			s := r.Reflect(ledgerhttp.TransactionDetailResponse{})
			if mode == "missing" {
				s.Properties.Delete("amountMinor")
			} else {
				s.Properties.Set("amountMinor", &jsonschema.Schema{Type: "boolean"})
			}
			if err := refineTransactionDetail(s); err == nil {
				t.Fatal("orphaned/incompatible refinement silently accepted")
			}
		})
	}
}
