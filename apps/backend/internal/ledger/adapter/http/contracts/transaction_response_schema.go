package contracts

import (
	"encoding/json"
	"fmt"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"

	"github.com/invopop/jsonschema"
)

func IncomeResponse() contractschema.Entry {
	return contractschema.For[ledgerhttp.IncomeResponse]("income-response", refineCreateResponse)
}

func ExpenseResponse() contractschema.Entry {
	return contractschema.For[ledgerhttp.ExpenseResponse]("expense-response", refineCreateResponse)
}

func TransferResponse() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransferResponse]("transfer-response", func(s *jsonschema.Schema) error {
		id, err := contractschema.Field(s, "id", "string")
		if err != nil {
			return err
		}
		id.Pattern = `^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`
		version, err := contractschema.Field(s, "version", "integer")
		if err != nil {
			return err
		}
		version.Minimum, version.Maximum = "1", "2147483647"
		return nil
	})
}

func IncomeCategory() contractschema.Entry {
	return contractschema.For[ledgerhttp.IncomeCategoryResponse]("income-category", refineCategory)
}

func ExpenseCategory() contractschema.Entry {
	return contractschema.For[ledgerhttp.ExpenseCategoryResponse]("expense-category", refineCategory)
}

func TransactionSummary() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionSummaryResponse]("transaction-summary", refineSummary)
}

func TransactionPage() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionPageResponse]("transaction-page", refinePage)
}

func TransactionFilterOptions() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionFilterOptionsResponse]("transaction-filter-options", refineFilterOptions)
}

func TransactionFormPreferences() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionFormPreferencesResponse]("transaction-form-preferences", refineFormPreferences)
}

func DeleteTransaction() contractschema.Entry {
	return contractschema.For[ledgerhttp.DeleteTransactionResponse]("delete-transaction", refineDeleteTransaction)
}

func nonempty(s *jsonschema.Schema, names ...string) error {
	for _, name := range names {
		field, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		field.Not = &jsonschema.Schema{Const: ""}
	}
	return nil
}

func safeVersion(s *jsonschema.Schema) error {
	version, err := contractschema.Field(s, "version", "integer")
	if err != nil {
		return err
	}
	version.Minimum, version.Maximum = "1", "9007199254740991"
	return nil
}

func refineCreateResponse(s *jsonschema.Schema) error {
	if err := nonempty(s, "id"); err != nil {
		return err
	}
	return safeVersion(s)
}

func refineCategory(s *jsonschema.Schema) error {
	if err := nonempty(s, "id", "name", "color", "icon"); err != nil {
		return err
	}
	return safeVersion(s)
}

func refineSummary(s *jsonschema.Schema) error {
	if err := refineCreateResponse(s); err != nil {
		return err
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
	amount.Pattern = `^-?\d+$`
	instant, err := contractschema.Field(s, "occurredAt", "string")
	if err != nil {
		return err
	}
	instant.Pattern = `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$`
	instant.Extras = map[string]any{"x-ecmascript-date-parse": true}
	return nil
}

func everyItem(s *jsonschema.Schema, name, primitive string) (*jsonschema.Schema, error) {
	array, err := contractschema.Field(s, name, "array")
	if err != nil {
		return nil, err
	}
	if array.Items == nil || array.Items.Type != primitive {
		return nil, fmt.Errorf("schema refinement: %s items must be %s", name, primitive)
	}
	item := array.Items
	array.Items = nil
	array.Extras = map[string]any{"x-ecmascript-array-every": item}
	return item, nil
}

func refinePage(s *jsonschema.Schema) error {
	items, err := everyItem(s, "items", "object")
	if err != nil {
		return err
	}
	if err := refineSummary(items); err != nil {
		return err
	}
	array, _ := contractschema.Field(s, "items", "array")
	limit := uint64(100)
	array.MaxItems = &limit
	total, err := contractschema.Field(s, "total", "string")
	if err != nil {
		return err
	}
	total.Pattern = `^\d{1,19}$`
	for _, bound := range []struct{ name, maximum string }{{"page", "2147483647"}, {"pageSize", "100"}} {
		field, err := contractschema.Field(s, bound.name, "integer")
		if err != nil {
			return err
		}
		field.Minimum, field.Maximum = "1", json.Number(bound.maximum)
	}
	_, err = contractschema.Field(s, "hasNextPage", "boolean")
	return err
}

func refineFilterOptions(s *jsonschema.Schema) error {
	for _, group := range []struct {
		name  string
		types []any
	}{{"accounts", []any{"cash", "bank", "e_wallet"}}, {"categories", []any{"income", "expense"}}} {
		item, err := everyItem(s, group.name, "object")
		if err != nil {
			return err
		}
		if err := nonempty(item, "id", "name"); err != nil {
			return err
		}
		typeField, err := contractschema.Field(item, "type", "string")
		if err != nil {
			return err
		}
		typeField.Enum = group.types
		if _, err := contractschema.Field(item, "archived", "boolean"); err != nil {
			return err
		}
	}
	return nil
}

func refineFormPreferences(s *jsonschema.Schema) error {
	if err := nonempty(s, "lastAccountId"); err != nil {
		return err
	}
	item, err := everyItem(s, "categoryIds", "string")
	if err != nil {
		return err
	}
	item.Not = &jsonschema.Schema{Const: ""}
	return nil
}

func refineDeleteTransaction(s *jsonschema.Schema) error {
	token, err := contractschema.Field(s, "undoToken", "string")
	if err != nil {
		return err
	}
	token.Pattern = `^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$`
	for _, name := range []string{"undoExpiresAt", "serverTime"} {
		instant, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		instant.Pattern = `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$`
		instant.Extras = map[string]any{"x-ecmascript-date-parse": true}
	}
	return nil
}
