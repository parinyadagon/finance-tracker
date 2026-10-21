package contractschema

import (
	"encoding/json"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strings"

	"github.com/invopop/jsonschema"
)

type Entry struct {
	name   string
	dto    reflect.Type
	refine func(*jsonschema.Schema) error
}

func For[T any](name string, refine func(*jsonschema.Schema) error) Entry {
	return Entry{name: name, dto: reflect.TypeFor[T](), refine: refine}
}

type Descriptor struct {
	Name      string `json:"name"`
	DTO       string `json:"dto"`
	GoPackage string `json:"goPackage"`
}

type Registry struct {
	Version int          `json:"version"`
	Entries []Descriptor `json:"entries"`
}

type Bundle struct {
	Registry Registry
	Schemas  map[string][]byte
}

func Render(entries []Entry) (Bundle, error) {
	bundle := Bundle{Registry: Registry{Version: 1, Entries: []Descriptor{}}, Schemas: map[string][]byte{}}
	ordered := slices.Clone(entries)
	slices.SortFunc(ordered, func(a, b Entry) int { return strings.Compare(a.name, b.name) })
	for _, entry := range ordered {
		if !regexp.MustCompile(`^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`).MatchString(entry.name) {
			return Bundle{}, fmt.Errorf("invalid endpoint name %q", entry.name)
		}
		if _, exists := bundle.Schemas[entry.name]; exists {
			return Bundle{}, fmt.Errorf("duplicate endpoint %q", entry.name)
		}
		if entry.dto == nil || entry.dto.Kind() != reflect.Struct || entry.dto.Name() == "" || entry.dto.PkgPath() == "" || entry.refine == nil {
			return Bundle{}, fmt.Errorf("endpoint %s requires a named struct and refinement callback", entry.name)
		}
		schema, err := render(entry)
		if err != nil {
			return Bundle{}, fmt.Errorf("endpoint %s: %w", entry.name, err)
		}
		data, err := json.MarshalIndent(schema, "", "  ")
		if err != nil {
			return Bundle{}, fmt.Errorf("endpoint %s: %w", entry.name, err)
		}
		bundle.Schemas[entry.name] = append(data, '\n')
		bundle.Registry.Entries = append(bundle.Registry.Entries, Descriptor{Name: entry.name, DTO: entry.dto.Name(), GoPackage: entry.dto.PkgPath()})
	}
	return bundle, nil
}

func render(entry Entry) (schema *jsonschema.Schema, err error) {
	defer func() {
		if recovered := recover(); recovered != nil {
			err = fmt.Errorf("DTO reflection/refinement failed: %v", recovered)
		}
	}()
	r := jsonschema.Reflector{Anonymous: true, ExpandedStruct: true, AllowAdditionalProperties: true, DoNotReference: true}
	schema = r.ReflectFromType(entry.dto)
	schema.ID = jsonschema.ID("https://finance-tracker.local/contracts/" + entry.name)
	if err := nullableJSONFields(schema, entry.dto, map[string]bool{}); err != nil {
		return nil, err
	}
	if err := entry.refine(schema); err != nil {
		return nil, err
	}
	return schema, nil
}

func nullableJSONFields(schema *jsonschema.Schema, dto reflect.Type, names map[string]bool) error {
	for i := 0; i < dto.NumField(); i++ {
		field := dto.Field(i)
		if !field.IsExported() {
			continue
		}
		tag := field.Tag.Get("json")
		name := strings.Split(tag, ",")[0]
		if name == "-" {
			continue
		}
		if field.Anonymous && name == "" {
			if field.Type.Kind() != reflect.Struct {
				return fmt.Errorf("unsupported embedded JSON field %s", field.Name)
			}
			if err := nullableJSONFields(schema, field.Type, names); err != nil {
				return err
			}
			continue
		}
		if name == "" {
			name = field.Name
		}
		if names[name] {
			return fmt.Errorf("ambiguous JSON field %s", name)
		}
		names[name] = true
		property, ok := schema.Properties.Get(name)
		if !ok {
			return fmt.Errorf("reflected JSON field %s absent", name)
		}
		fieldType := field.Type
		if fieldType.Kind() == reflect.Pointer {
			fieldType = fieldType.Elem()
		}
		occurrence := property
		if len(occurrence.AnyOf) == 2 && occurrence.AnyOf[1].Type == "null" {
			occurrence = occurrence.AnyOf[0]
		}
		if err := nullableNestedFields(occurrence, fieldType); err != nil {
			return fmt.Errorf("JSON field %s: %w", name, err)
		}
		if field.Type.Kind() == reflect.Pointer && !(len(property.AnyOf) == 2 && property.AnyOf[1].Type == "null") {
			schema.Properties.Set(name, &jsonschema.Schema{AnyOf: []*jsonschema.Schema{property, {Type: "null"}}})
		}
	}
	return nil
}

func nullableNestedFields(schema *jsonschema.Schema, dto reflect.Type) error {
	switch dto.Kind() {
	case reflect.Struct:
		return nullableJSONFields(schema, dto, map[string]bool{})
	case reflect.Slice, reflect.Array:
		if schema.Items == nil {
			return fmt.Errorf("reflected array items absent")
		}
		return nullableNestedFields(schema.Items, dto.Elem())
	}
	return nil
}

// Field fails when an overlay names a removed field or its primitive changed.
func Field(schema *jsonschema.Schema, name, primitive string) (*jsonschema.Schema, error) {
	field, ok := schema.Properties.Get(name)
	if !ok {
		return nil, fmt.Errorf("schema refinement: missing %s", name)
	}
	if len(field.AnyOf) == 2 && field.AnyOf[1].Type == "null" {
		field = field.AnyOf[0]
	}
	if field.Type != primitive {
		return nil, fmt.Errorf("schema refinement: %s must be %s, got %s", name, primitive, field.Type)
	}
	return field, nil
}

// ObjectProperties preserves legacy typeof-object admission, including array properties.
func ObjectProperties(schema *jsonschema.Schema) error {
	if schema.Type != "object" || schema.Properties == nil || schema.Properties.Len() != len(schema.Required) {
		return fmt.Errorf("ECMAScript properties require an object with every property required")
	}
	for name := range schema.Properties.KeysFromOldest() {
		if !slices.Contains(schema.Required, name) {
			return fmt.Errorf("ECMAScript properties require %s", name)
		}
	}
	if schema.Extras == nil {
		schema.Extras = map[string]any{}
	}
	schema.Extras["x-ecmascript-properties"] = schema.Properties
	schema.Type, schema.Properties, schema.Required, schema.AdditionalProperties = "", nil, nil, nil
	return nil
}
