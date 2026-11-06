package contracts

import (
	"encoding/json"
	"testing"

	"finance-tracker/apps/api/internal/platform/contractschema"

	"github.com/invopop/jsonschema"
)

func TestCategoryLifecycleSchemaRequestAdmissionAndLegacyResponses(t *testing.T) {
	b, e := contractschema.Render([]contractschema.Entry{ManagedCategory(), ManagedCategoryConflict(), CreateCategoryRequest(), EditCategoryRequest(), CategoryVersionRequest()})
	if e != nil {
		t.Fatal(e)
	}
	for _, name := range []string{"managed-category", "create-category-request", "edit-category-request"} {
		var s jsonschema.Schema
		if e := json.Unmarshal(b.Schemas[name], &s); e != nil {
			t.Fatal(e)
		}
		color, _ := s.Properties.Get("color")
		icon, _ := s.Properties.Get("icon")
		if name == "managed-category" {
			if len(color.Enum) != 0 || len(icon.Enum) != 0 {
				t.Fatal("legacy appearance narrowed")
			}
		} else if len(color.Enum) != 14 || len(icon.Enum) != 17 {
			t.Fatal("request appearance missing", name)
		}
	}
	for _, name := range []string{"create-category-request", "edit-category-request", "category-version-request"} {
		var wire map[string]json.RawMessage
		if err := json.Unmarshal(b.Schemas[name], &wire); err != nil {
			t.Fatal(err)
		}
		if string(wire["additionalProperties"]) != "false" {
			t.Fatal("request must reject unknown fields", name)
		}
	}

}
