package main

import (
	authcontracts "finance-tracker/apps/api/internal/auth/adapter/http/contracts"
	ledgercontracts "finance-tracker/apps/api/internal/ledger/adapter/http/contracts"
	"finance-tracker/apps/api/internal/platform/contractschema"
	platformcontracts "finance-tracker/apps/api/internal/platform/httpapi/contracts"
)

func endpointRoots() []contractschema.Entry {
	return []contractschema.Entry{
		ledgercontracts.ManagedCategory(), ledgercontracts.ManagedCategorySnapshot(), ledgercontracts.ManagedCategories(), ledgercontracts.ManagedCategoryConflict(), ledgercontracts.CreateCategoryRequest(), ledgercontracts.EditCategoryRequest(), ledgercontracts.CategoryVersionRequest(),
		ledgercontracts.ManagedAccount(), ledgercontracts.ManagedAccountSnapshot(), ledgercontracts.ManagedAccounts(), ledgercontracts.ManagedAccountConflict(),
		authcontracts.CurrentSession(), authcontracts.LoginResponse(), authcontracts.SignUpResponse(), authcontracts.SignUpAvailability(),
		platformcontracts.CSRFResponse(), platformcontracts.HealthResponse(), platformcontracts.ErrorResponse(), platformcontracts.ReadinessError(),
		ledgercontracts.ReconciliationCreated(), ledgercontracts.ReconciliationNoOp(), ledgercontracts.TransactionConflict(), ledgercontracts.AccountSummary(), ledgercontracts.TransactionDetail(), ledgercontracts.IncomeResponse(), ledgercontracts.ExpenseResponse(), ledgercontracts.TransferResponse(), ledgercontracts.IncomeCategory(), ledgercontracts.ExpenseCategory(), ledgercontracts.TransactionSummary(), ledgercontracts.TransactionPage(), ledgercontracts.TransactionFilterOptions(), ledgercontracts.TransactionFormPreferences(), ledgercontracts.DeleteTransaction(),
	}
}
