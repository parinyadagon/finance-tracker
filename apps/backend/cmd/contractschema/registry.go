package main

import (
	ledgercontracts "finance-tracker/apps/api/internal/ledger/adapter/http/contracts"
	"finance-tracker/apps/api/internal/platform/contractschema"
)

func endpointRoots() []contractschema.Entry {
	return []contractschema.Entry{ledgercontracts.AccountSummary(), ledgercontracts.TransactionDetail()}
}
