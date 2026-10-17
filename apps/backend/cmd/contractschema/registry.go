package main

import (
	ledgercontracts "finance-tracker/apps/api/internal/ledger/adapter/http/contracts"
	"finance-tracker/apps/api/internal/platform/contractschema"
)

func endpointRoots() []contractschema.Entry {
	return []contractschema.Entry{ledgercontracts.AccountSummary(), ledgercontracts.TransactionDetail(), ledgercontracts.IncomeResponse(), ledgercontracts.ExpenseResponse(), ledgercontracts.IncomeCategory(), ledgercontracts.ExpenseCategory(), ledgercontracts.TransactionSummary(), ledgercontracts.TransactionPage(), ledgercontracts.TransactionFilterOptions(), ledgercontracts.TransactionFormPreferences(), ledgercontracts.DeleteTransaction()}
}
