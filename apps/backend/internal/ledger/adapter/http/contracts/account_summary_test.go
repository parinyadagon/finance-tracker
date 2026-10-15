package contracts

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func TestAccountSchemaMatchesActualJSONShape(t *testing.T) {
	bundle, err := contractschema.Render([]contractschema.Entry{AccountSummary()})
	if err != nil {
		t.Fatal(err)
	}
	var s jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas["account-summary"], &s); err != nil {
		t.Fatal(err)
	}
	wire, err := json.Marshal(ledgerhttp.AccountSummaryResponse{})
	if err != nil {
		t.Fatal(err)
	}
	var fields map[string]any
	if err := json.Unmarshal(wire, &fields); err != nil {
		t.Fatal(err)
	}
	if s.Properties.Len() != len(fields) || len(s.Required) != len(fields) || len(fields) != 8 {
		t.Fatalf("shape does not match wire JSON: %s", wire)
	}
	for name, value := range fields {
		property, ok := s.Properties.Get(name)
		if !ok || !slices.Contains(s.Required, name) || value == nil || len(property.AnyOf) != 0 {
			t.Fatalf("JSON field %s must remain required and non-null", name)
		}
	}
	if s.AdditionalProperties == jsonschema.FalseSchema {
		t.Fatal("Account must keep accepting additional fields")
	}
	for _, name := range []string{"id", "name"} {
		field, _ := s.Properties.Get(name)
		if field.Type != "string" || field.Not == nil || field.Not.Const != "" || field.MinLength != nil || field.MaxLength != nil || field.Pattern != "" {
			t.Fatalf("%s must only exclude the empty string", name)
		}
	}
	typeField, _ := s.Properties.Get("type")
	if !reflect.DeepEqual(typeField.Enum, []any{"cash", "bank", "e_wallet"}) {
		t.Fatalf("unexpected Account types: %v", typeField.Enum)
	}
	for _, name := range []string{"openingBalanceMinor", "balanceMinor"} {
		field, _ := s.Properties.Get(name)
		if field.Pattern != `^-?\d+$` || field.MaxLength != nil {
			t.Fatalf("%s must keep unbounded signed decimal strings", name)
		}
	}
	date, _ := s.Properties.Get("trackingStartDate")
	if date.Pattern != `^\d{4}-\d{2}-\d{2}$` || date.Format != "" {
		t.Fatal("Account date must keep lexical validation")
	}
	version, _ := s.Properties.Get("version")
	if version.Type != "integer" || version.Minimum != "1" || version.Maximum != "" {
		t.Fatal("Account version must keep positive integers without an upper bound")
	}
	used, _ := s.Properties.Get("hasBeenUsed")
	if used.Type != "boolean" {
		t.Fatal("hasBeenUsed must remain a boolean")
	}
}

func TestAccountRefinementFailsOnEveryOrphanOrChangedPrimitive(t *testing.T) {
	r := jsonschema.Reflector{Anonymous: true, ExpandedStruct: true, AllowAdditionalProperties: true}
	for _, name := range []string{"id", "name", "type", "openingBalanceMinor", "balanceMinor", "trackingStartDate", "version", "hasBeenUsed"} {
		for _, mode := range []string{"missing", "primitive"} {
			t.Run(name+"/"+mode, func(t *testing.T) {
				s := r.Reflect(ledgerhttp.AccountSummaryResponse{})
				if mode == "missing" {
					s.Properties.Delete(name)
				} else {
					s.Properties.Set(name, &jsonschema.Schema{Type: "array"})
				}
				if err := refineAccountSummary(s); err == nil {
					t.Fatal("orphaned/incompatible Account refinement silently accepted")
				}
			})
		}
	}
}
