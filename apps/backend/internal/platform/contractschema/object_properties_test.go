package contractschema

import (
	"testing"

	"github.com/invopop/jsonschema"
)

type objectPropertiesDTO struct {
	Enabled bool   `json:"enabled"`
	Email   string `json:"email"`
}

type optionalPropertiesDTO struct {
	Email string `json:"email,omitempty"`
}

func TestObjectPropertiesDerivesRequiredFields(t *testing.T) {
	bundle, err := Render([]Entry{For[objectPropertiesDTO]("object-properties", ObjectProperties)})
	if err != nil {
		t.Fatal(err)
	}
	var schema jsonschema.Schema
	if err := schema.UnmarshalJSON(bundle.Schemas["object-properties"]); err != nil {
		t.Fatal(err)
	}
	if schema.Type != "" || schema.Properties != nil || len(schema.Required) != 0 {
		t.Fatal("standard object keywords would reject legacy array properties")
	}
	if _, err := Render([]Entry{For[optionalPropertiesDTO]("optional-properties", ObjectProperties)}); err == nil {
		t.Fatal("optional field requires an explicit compatibility policy")
	}
}
