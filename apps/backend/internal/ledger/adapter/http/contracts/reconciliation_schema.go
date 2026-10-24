package contracts

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/platform/contractschema"
	"github.com/invopop/jsonschema"
)

func ReconciliationCreated() contractschema.Entry {
	return contractschema.For[ledgerhttp.ReconciliationCreatedResponse]("reconciliation-created", func(s *jsonschema.Schema) error {
		if err := refineReconciliationSnapshot(s, "created"); err != nil {
			return err
		}
		difference, err := contractschema.Field(s, "differenceMinor", "string")
		if err != nil {
			return err
		}
		difference.Pattern, difference.Not = `^-?[1-9][0-9]{0,13}$`, &jsonschema.Schema{Const: "0"}
		adjustment, err := contractschema.Field(s, "adjustment", "object")
		if err != nil {
			return err
		}
		if err := refineCreateResponse(adjustment); err != nil {
			return err
		}
		id, err := contractschema.Field(adjustment, "id", "string")
		if err != nil {
			return err
		}
		id.Pattern = `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`
		version, _ := contractschema.Field(adjustment, "version", "integer")
		version.Const = 1
		return nil
	})
}

func ReconciliationNoOp() contractschema.Entry {
	return contractschema.For[ledgerhttp.ReconciliationNoOpResponse]("reconciliation-no-op", func(s *jsonschema.Schema) error {
		if err := refineReconciliationSnapshot(s, "no-op"); err != nil {
			return err
		}
		difference, err := contractschema.Field(s, "differenceMinor", "string")
		if err != nil {
			return err
		}
		difference.Const = "0"
		s.Properties.Set("adjustment", &jsonschema.Schema{Type: "null"})
		return nil
	})
}

func refineReconciliationSnapshot(s *jsonschema.Schema, status string) error {
	field, err := contractschema.Field(s, "status", "string")
	if err != nil {
		return err
	}
	field.Const = status
	account, err := contractschema.Field(s, "accountId", "string")
	if err != nil {
		return err
	}
	account.Pattern = `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`
	for _, name := range []string{"calculatedBalanceMinor", "actualBalanceMinor"} {
		balance, err := contractschema.Field(s, name, "string")
		if err != nil {
			return err
		}
		balance.Pattern = signedBalancePattern()
	}
	instant, err := contractschema.Field(s, "occurredAt", "string")
	if err != nil {
		return err
	}
	instant.Pattern = `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$`
	instant.Extras = map[string]any{"x-ecmascript-date-parse": true}
	return nil
}

func signedBalancePattern() string {
	positive := boundedMagnitudePattern(strconv.FormatInt(math.MaxInt64, 10))
	negative := boundedMagnitudePattern(strings.TrimPrefix(strconv.FormatInt(math.MinInt64, 10), "-"))
	return `^(?:0|` + positive + `|-` + negative + `)$`
}

func boundedMagnitudePattern(limit string) string {
	branches := []string{fmt.Sprintf(`[1-9][0-9]{0,%d}`, len(limit)-2)}
	for index := range len(limit) {
		minimum := byte('0')
		if index == 0 {
			minimum = '1'
		}
		maximum := limit[index] - 1
		if maximum < minimum {
			continue
		}
		branch := limit[:index]
		if minimum == maximum {
			branch += string(minimum)
		} else {
			branch += fmt.Sprintf(`[%c-%c]`, minimum, maximum)
		}
		if remaining := len(limit) - index - 1; remaining > 0 {
			branch += fmt.Sprintf(`[0-9]{%d}`, remaining)
		}
		branches = append(branches, branch)
	}
	return `(?:` + strings.Join(append(branches, limit), `|`) + `)`
}

func TransactionConflict() contractschema.Entry {
	return contractschema.For[ledgerhttp.TransactionConflictResponse]("transaction-conflict", func(s *jsonschema.Schema) error {
		code, err := contractschema.Field(s, "code", "string")
		if err != nil {
			return err
		}
		code.Const = "RESOURCE_CONFLICT"
		version, err := contractschema.Field(s, "currentVersion", "integer")
		if err != nil {
			return err
		}
		version.Minimum, version.Maximum = "1", "2147483647"
		current, err := contractschema.Field(s, "currentTransaction", "object")
		if err != nil {
			return err
		}
		return refineTransactionDetail(current)
	})
}
