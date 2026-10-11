package contractschema

import (
	"bytes"
	"encoding/json"
	"slices"
	"testing"

	"github.com/invopop/jsonschema"
)

type Embedded struct {
	Label *string `json:"label"`
}
type FirstDTO struct {
	Embedded
	ID       string  `json:"id"`
	Optional *string `json:"optional,omitempty"`
}
type SecondDTO struct {
	ID string `json:"id"`
}

func unrefined(*jsonschema.Schema) error { return nil }

func TestRenderEverySortedRootWithIndependentRefinement(t *testing.T) {
	first := For[FirstDTO]("first", func(s *jsonschema.Schema) error {
		id, err := Field(s, "id", "string")
		if err == nil {
			id.Pattern = "^uuid$"
		}
		return err
	})
	bundle, err := Render([]Entry{For[SecondDTO]("second", unrefined), first})
	if err != nil {
		t.Fatal(err)
	}
	if len(bundle.Schemas) != 2 || bundle.Registry.Entries[0].Name != "first" || bundle.Registry.Entries[1].Name != "second" {
		t.Fatal("roots absent or unsorted")
	}
	for _, entry := range bundle.Registry.Entries {
		if entry.GoPackage != "finance-tracker/apps/api/internal/platform/contractschema" {
			t.Fatalf("wrong ownership: %+v", entry)
		}
	}
	var schema jsonschema.Schema
	if err := json.Unmarshal(bundle.Schemas["first"], &schema); err != nil {
		t.Fatal(err)
	}
	label, ok := schema.Properties.Get("label")
	if !ok || len(label.AnyOf) != 2 || label.AnyOf[1].Type != "null" || !slices.Contains(schema.Required, "label") {
		t.Fatal("embedded required nullable field lost")
	}
	if slices.Contains(schema.Required, "optional") {
		t.Fatal("omitempty field became required")
	}
	if bytes.Contains(bundle.Schemas["second"], []byte("uuid")) {
		t.Fatal("root refinement leaked")
	}
	repeat, err := Render([]Entry{first, For[SecondDTO]("second", unrefined)})
	if err != nil || !bytes.Equal(bundle.Schemas["first"], repeat.Schemas["first"]) {
		t.Fatal("order dependent generation")
	}
}

func TestRenderRejectsInvalidCatalogAndOrphanRefinement(t *testing.T) {
	for name, entries := range map[string][]Entry{
		"zero entry":         {{}},
		"path":               {For[FirstDTO]("../first", unrefined)},
		"duplicate":          {For[FirstDTO]("first", unrefined), For[SecondDTO]("first", unrefined)},
		"pointer":            {For[*FirstDTO]("first", unrefined)},
		"anonymous":          {For[struct{ ID string }]("first", unrefined)},
		"missing refinement": {For[FirstDTO]("first", nil)},
		"orphan":             {For[FirstDTO]("first", func(s *jsonschema.Schema) error { _, err := Field(s, "missing", "string"); return err })},
		"kind drift":         {For[FirstDTO]("first", func(s *jsonschema.Schema) error { _, err := Field(s, "id", "integer"); return err })},
		"panic":              {For[FirstDTO]("first", func(*jsonschema.Schema) error { panic("broken overlay") })},
	} {
		t.Run(name, func(t *testing.T) {
			bundle, err := Render(entries)
			if err == nil || bundle.Schemas != nil {
				t.Fatal("invalid catalog produced a partial bundle")
			}
		})
	}
}
