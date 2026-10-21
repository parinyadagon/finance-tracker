package contracts

import (
	"fmt"

	"finance-tracker/apps/api/internal/platform/contractschema"
	"finance-tracker/apps/api/internal/platform/httpapi"

	"github.com/invopop/jsonschema"
)

func CSRFResponse() contractschema.Entry {
	return contractschema.For[httpapi.CSRFResponse]("csrf-response", func(s *jsonschema.Schema) error {
		token, err := contractschema.Field(s, "token", "string")
		if err != nil {
			return err
		}
		token.Pattern = `^[A-Za-z0-9_-]{43}$`
		return contractschema.ObjectProperties(s)
	})
}

func HealthResponse() contractschema.Entry {
	return contractschema.For[httpapi.HealthResponse]("health-response", func(s *jsonschema.Schema) error {
		status, err := contractschema.Field(s, "status", "string")
		if err != nil {
			return err
		}
		status.Const = "ok"
		return contractschema.ObjectProperties(s)
	})
}

func ErrorResponse() contractschema.Entry {
	return contractschema.For[httpapi.ErrorResponse]("error-response", func(s *jsonschema.Schema) error {
		if err := refineError(s); err != nil {
			return err
		}
		fields, err := contractschema.Field(s, "fieldErrors", "object")
		if err != nil {
			return err
		}
		messages := fields.AdditionalProperties
		if messages == nil || messages.Type != "array" || messages.Items == nil || messages.Items.Type != "string" {
			return fmt.Errorf("fieldErrors requires map of string arrays")
		}
		messages.Extras = map[string]any{"x-ecmascript-array-every": messages.Items}
		messages.Items = nil
		fields.Extras = map[string]any{"x-ecmascript-own-values": messages}
		fields.AdditionalProperties = nil
		return nil
	})
}

func ReadinessError() contractschema.Entry {
	return contractschema.For[httpapi.ErrorResponse]("readiness-error", func(s *jsonschema.Schema) error {
		if err := refineError(s); err != nil {
			return err
		}
		code, _ := contractschema.Field(s, "code", "string")
		code.Pattern, code.Const = "", "SERVICE_NOT_READY"
		fields, err := contractschema.Field(s, "fieldErrors", "object")
		if err != nil {
			return err
		}
		*fields = jsonschema.Schema{Extras: map[string]any{"x-ecmascript-properties": map[string]any{}}}
		return contractschema.ObjectProperties(s)
	})
}

func refineError(s *jsonschema.Schema) error {
	code, err := contractschema.Field(s, "code", "string")
	if err != nil {
		return err
	}
	code.Pattern = `^[A-Z][A-Z0-9_]*$`
	requestID, err := contractschema.Field(s, "requestId", "string")
	if err != nil {
		return err
	}
	requestID.Not = &jsonschema.Schema{Const: ""}
	return nil
}
