package contracts

import (
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"

	"github.com/invopop/jsonschema"
	orderedmap "github.com/pb33f/ordered-map/v2"
)

func TransactionDetail() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionDetailResponse]("transaction-detail", refineTransactionDetail)
}

func refineTransactionDetail(s *jsonschema.Schema) error {
	uuidPattern := `^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`
	for _, name := range []string{"id", "sourceAccountId", "destinationAccountId", "categoryId"} {
		field, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		field.Pattern = uuidPattern
	}
	typeField, err := contractschema.Field(s, "type", "string")
	if err != nil {
		return err
	}
	typeField.Enum = []any{"income", "expense", "transfer", "adjustment"}
	amount, err := contractschema.Field(s, "amountMinor", "string")
	if err != nil {
		return err
	}
	amount.Pattern = `^[0-9]{1,14}$`
	amount.Not = &jsonschema.Schema{Pattern: `^0+$`}
	version, err := contractschema.Field(s, "version", "integer")
	if err != nil {
		return err
	}
	version.Minimum, version.Maximum = "1", "2147483647"
	instant, err := contractschema.Field(s, "occurredAt", "string")
	if err != nil {
		return err
	}
	instant.Pattern = `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$`
	instant.Extras = map[string]any{"x-ecmascript-date-parse": true}
	s.AllOf = []*jsonschema.Schema{
		detailReferences("income", "sourceAccountId", "destinationAccountId"),
		detailReferences("expense", "destinationAccountId", "sourceAccountId"),
		transferDetailReferences(),
	}
	return nil
}

func transferDetailReferences() *jsonschema.Schema {
	condition := orderedmap.New[string, *jsonschema.Schema]()
	condition.Set("type", &jsonschema.Schema{Type: "string", Const: "transfer"})
	fields := orderedmap.New[string, *jsonschema.Schema]()
	fields.Set("sourceAccountId", &jsonschema.Schema{Type: "string"})
	fields.Set("destinationAccountId", &jsonschema.Schema{Type: "string"})
	fields.Set("categoryId", &jsonschema.Schema{Type: "null"})
	return &jsonschema.Schema{If: &jsonschema.Schema{Type: "object", Properties: condition, Required: []string{"type"}}, Then: &jsonschema.Schema{Type: "object", Properties: fields}}
}

func detailReferences(kind, empty, populated string) *jsonschema.Schema {
	condition := orderedmap.New[string, *jsonschema.Schema]()
	condition.Set("type", &jsonschema.Schema{Type: "string", Const: kind})
	fields := orderedmap.New[string, *jsonschema.Schema]()
	fields.Set(empty, &jsonschema.Schema{Type: "null"})
	fields.Set(populated, &jsonschema.Schema{Type: "string"})
	fields.Set("categoryId", &jsonschema.Schema{Type: "string"})
	return &jsonschema.Schema{
		If:   &jsonschema.Schema{Type: "object", Properties: condition, Required: []string{"type"}},
		Then: &jsonschema.Schema{Type: "object", Properties: fields},
	}
}
