package contracts

import (
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"

	"github.com/invopop/jsonschema"
)

func AccountSummary() contractschema.Entry {
	return contractschema.For[ledgerhttp.AccountSummaryResponse]("account-summary", refineAccountSummary)
}

func refineAccountSummary(s *jsonschema.Schema) error {
	for _, name := range []string{"id", "name"} {
		field, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		field.Not = &jsonschema.Schema{Const: ""}
	}
	typeField, err := contractschema.Field(s, "type", "string")
	if err != nil {
		return err
	}
	typeField.Enum = []any{"cash", "bank", "e_wallet"}
	for _, name := range []string{"openingBalanceMinor", "balanceMinor"} {
		field, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		field.Pattern = `^-?\d+$`
	}
	date, err := contractschema.Field(s, "trackingStartDate", "string")
	if err != nil {
		return err
	}
	date.Pattern = `^\d{4}-\d{2}-\d{2}$`
	version, err := contractschema.Field(s, "version", "integer")
	if err != nil {
		return err
	}
	version.Minimum = "1"
	_, err = contractschema.Field(s, "hasBeenUsed", "boolean")
	return err
}
