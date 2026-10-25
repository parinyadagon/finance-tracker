package contracts

import (
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func ManagedAccount() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedAccountResponse]("managed-account", refineManagedAccount)
}

func refineManagedAccount(s *jsonschema.Schema) error {
	if err := refineAccountSummary(s); err != nil {
		return err
	}
	for _, name := range []string{"openingBalanceMinor", "balanceMinor"} {
		field, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		field.Pattern = signedBalancePattern()
	}
	version, err := contractschema.Field(s, "version", "integer")
	if err != nil {
		return err
	}
	version.Maximum = "2147483647"
	_, err = contractschema.Field(s, "archived", "boolean")
	return err
}

func refineAsOf(s *jsonschema.Schema) error {
	field, err := contractschema.Field(s, "asOf", "string")
	if err != nil {
		return err
	}
	field.Pattern = `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$`
	field.Extras = map[string]any{"x-ecmascript-date-parse": true}
	return nil
}

func ManagedAccountSnapshot() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedAccountSnapshotResponse]("managed-account-snapshot", func(s *jsonschema.Schema) error {
		if err := refineAsOf(s); err != nil {
			return err
		}
		account, err := contractschema.Field(s, "account", "object")
		if err != nil {
			return err
		}
		return refineManagedAccount(account)
	})
}

func ManagedAccounts() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedAccountsResponse]("managed-accounts", func(s *jsonschema.Schema) error {
		if err := refineAsOf(s); err != nil {
			return err
		}
		accounts, err := contractschema.Field(s, "accounts", "array")
		if err != nil {
			return err
		}
		return refineManagedAccount(accounts.Items)
	})
}

func ManagedAccountConflict() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedAccountConflictResponse]("managed-account-conflict", func(s *jsonschema.Schema) error {
		if err := refineAsOf(s); err != nil {
			return err
		}
		code, err := contractschema.Field(s, "code", "string")
		if err != nil {
			return err
		}
		code.Const = "RESOURCE_CONFLICT"
		reason, err := contractschema.Field(s, "reason", "string")
		if err != nil {
			return err
		}
		reason.Enum = []any{"version_changed", "balance_changed"}
		version, err := contractschema.Field(s, "currentVersion", "integer")
		if err != nil {
			return err
		}
		version.Minimum, version.Maximum = "1", "2147483647"
		account, err := contractschema.Field(s, "currentAccount", "object")
		if err != nil {
			return err
		}
		return refineManagedAccount(account)
	})
}
