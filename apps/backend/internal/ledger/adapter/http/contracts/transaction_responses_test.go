package contracts

import (
	"encoding/json"
	"reflect"
	"testing"

	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func responseSchema(t *testing.T, entry contractschema.Entry, name string) *jsonschema.Schema {
	t.Helper()
	bundle, err := contractschema.Render([]contractschema.Entry{entry})
	if err != nil {
		t.Fatal(err)
	}
	var schema jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas[name], &schema); err != nil {
		t.Fatal(err)
	}
	return &schema
}

func arrayItemSchema(t *testing.T, entry contractschema.Entry, name, field string) *jsonschema.Schema {
	t.Helper()
	bundle, err := contractschema.Render([]contractschema.Entry{entry})
	if err != nil {
		t.Fatal(err)
	}
	var wire struct {
		Properties map[string]struct {
			Every json.RawMessage `json:"x-ecmascript-array-every"`
		} `json:"properties"`
	}
	if err := json.Unmarshal(bundle.Schemas[name], &wire); err != nil {
		t.Fatal(err)
	}
	var item jsonschema.Schema
	if err := json.Unmarshal(wire.Properties[field].Every, &item); err != nil {
		t.Fatal(err)
	}
	return &item
}

func TestSummaryAndNestedPageKeepIndependentCompatibilityConstraints(t *testing.T) {
	summary := responseSchema(t, TransactionSummary(), "transaction-summary")
	page := responseSchema(t, TransactionPage(), "transaction-page")
	items, _ := page.Properties.Get("items")
	nested := arrayItemSchema(t, TransactionPage(), "transaction-page", "items")
	for _, schema := range []*jsonschema.Schema{summary, nested} {
		id, _ := schema.Properties.Get("id")
		version, _ := schema.Properties.Get("version")
		amount, _ := schema.Properties.Get("amountMinor")
		if id.Pattern != "" || id.Not == nil || version.Maximum != "9007199254740991" || amount.Pattern != `^-?\d+$` {
			t.Fatal("Summary inherited stricter Detail constraints")
		}
		for _, name := range []string{"sourceAccountId", "sourceAccountName", "destinationAccountId", "destinationAccountName", "categoryId", "categoryName", "note"} {
			field, _ := schema.Properties.Get(name)
			if len(field.AnyOf) != 2 || field.AnyOf[0].Type != "string" || field.AnyOf[1].Type != "null" {
				t.Fatalf("nullable actual DTO occurrence %s lost", name)
			}
		}
	}
	if items.Items != nil || items.MaxItems == nil || *items.MaxItems != 100 {
		t.Fatal("Page must preserve sparse traversal and separate page limit")
	}
}

func TestFilterGroupOccurrencesHaveIndependentEnums(t *testing.T) {
	for _, group := range []struct {
		name string
		want []any
	}{{"accounts", []any{"cash", "bank", "e_wallet"}}, {"categories", []any{"income", "expense"}}} {
		item := arrayItemSchema(t, TransactionFilterOptions(), "transaction-filter-options", group.name)
		kind, _ := item.Properties.Get("type")
		if !reflect.DeepEqual(kind.Enum, group.want) {
			t.Fatalf("%s occurrence enum = %v", group.name, kind.Enum)
		}
	}
}
