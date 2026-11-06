package diagnostics

type Operation uint16

const (
	Unknown Operation = iota
	HTTPRequest
	HTTPPanic
	HealthReady
	HealthPing
	CSRFGenerate
	PostgreSQLParseConfig
	MigrateCommand
	APIStopped
	AuthUserLock
	AuthPasswordChangeTransaction
	AuthPasswordChangeFailureCommit
	AuthPasswordChangeUserUpdate
	AuthPasswordChangeUserIsUnavailable
	AuthPasswordChangeSessionRevocation
	AuthPasswordChangeCommit
	AuthPasswordChangeFailureTransaction
	AuthPasswordChangeSessionOwnerQuery
	AuthPasswordChangeSessionLock
	AuthPasswordChangeSessionQuery
	AuthPasswordChangeEventInsert
	AuthPasswordChangeRowsAffected
	AuthCurrentSessionQuery
	AuthLoginAccountLookup
	AuthLoginTransaction
	AuthLoginPreviousSessionRotation
	AuthLoginSessionInsert
	AuthLoginSuccessEventInsert
	AuthLoginCommit
	AuthLoginFailureTransaction
	AuthLoginFailureOutcomeInvalid
	AuthLoginFailureEventInsert
	AuthLoginFailureCommit
	AuthLoginRateLimitFinalization
	AuthLoginRowsAffected
	AuthLogoutTransaction
	AuthLogoutSessionRevocation
	AuthLogoutEventInsert
	AuthLogoutCommit
	AuthRateLimitTransaction
	AuthRateLimitLock
	AuthRateLimitReservation
	AuthRateLimitCommit
	AuthRateLimitCompletionTransaction
	AuthRateLimitCompletionLookup
	AuthRateLimitCompletionUpdate
	AuthRateLimitCompletionCommit
	AuthRegistrationTransaction
	AuthRegistrationUserInsert
	AuthRegistrationSessionInsert
	AuthRegistrationSecurityEventInsert
	AuthRegistrationRateLimitFinalization
	AuthRegistrationCommit
	AuthSignupFailureTransaction
	AuthSignupFailureEventInsert
	AuthSignupFailureRateLimitFinalization
	AuthSignupFailureCommit
	AuthSignupRateLimitEventInsert
	AuthSignupFailureRowsAffected
	AuthRegistrationRowsAffected
	AuthSchemaQuery
	AuthSchemaClose
	MigrationCurrentSchemaQuery
	MigrationCurrentSchemaMissing
	MigrationInitializeMigrationLock
	MigrationAcquireMigrationConnection
	MigrationAcquireMigrationLock
	MigrationReleaseMigrationLock
	MigrationPrepareMigrationPrivileges
	MigrationInitializeMigrationProvider
	MigrationDatabaseMigration
	MigrationApplyRuntimeDatabaseGrants
	MigrationReadMigrationStatus
	MigrationSchemaVersionIsUnavailable
	MigrationDatabaseMigrationIsRequired
	LedgerAccountExistence
	LedgerAccountInsert
	LedgerAccountLock
	LedgerAccountUpdate
	LedgerAccountUpdateRowsAffected
	LedgerAccountUpdateInvariant
	LedgerAccountSnapshotQuery
	LedgerActiveAccountQuery
	LedgerTransactionBegin
	LedgerTransactionCommit
	LedgerExpenseBegin
	LedgerExpenseReplayRollback
	LedgerExpenseCommit
	LedgerFormPreferenceQuery
	LedgerIncomeBegin
	LedgerIncomeReplayRollback
	LedgerIncomeCommit
	LedgerOnboardingOwnerLock
	LedgerDefaultCategoryPreparation
	LedgerCategoryNameLock
	LedgerCategoryQuery
	LedgerCategoryWrite
	LedgerCategoryWriteInvariant
	LedgerRecentTransactionQuery
	LedgerIncomeCategoryQuery
	LedgerExpenseCategoryQuery
	LedgerSchemaQuery
	LedgerSchemaClose
	LedgerTransactionIDAllocation
	LedgerTransactionBalanceRangeQuery
	LedgerIncomeCategoryLock
	LedgerExpenseCategoryLock
	LedgerIncomeInsert
	LedgerExpenseInsert
	LedgerIncomeAccountUsageMarker
	LedgerExpenseAccountUsageMarker
	LedgerIncomeCategoryUsageMarker
	LedgerExpenseCategoryUsageMarker
	LedgerTransactionEditBegin
	LedgerTransactionEditCommit
	LedgerTransactionDetailQuery
	LedgerEditCategoryLock
	LedgerTransactionEditWrite
	LedgerTransactionEditRowsAffected
	LedgerTransactionLifecycleBegin
	LedgerTransactionLifecycleCommit
	LedgerTransactionLifecycleQuery
	LedgerTransactionClockQuery
	LedgerTransactionDelete
	LedgerTransactionRestore
	LedgerTransactionCleanup
	LedgerTransactionDeleteRowsAffected
	LedgerTransactionRestoreRowsAffected
	LedgerTransactionCleanupRowsAffected
	LedgerTransactionListBegin
	LedgerTransactionListCount
	LedgerTransactionListPage
	LedgerTransactionListCommit
	LedgerTransactionFilterBegin
	LedgerTransactionFilterQuery
	LedgerTransactionFilterCommit
	IdempotencyClaim
	IdempotencyReplayUnavailable
	IdempotencyRead
	IdempotencyReplayState
	IdempotencyComplete
	IdempotencyCompleteRowsAffected
	IdempotencyCompleteInvariant
	IdempotencySchemaQuery
	IdempotencySchemaClose
	LedgerTransferBegin
	LedgerTransferReplayRollback
	LedgerTransferCommit
	LedgerTransferInsert
	LedgerTransferAccountUsageMarker
	LedgerReconciliationBegin
	LedgerReconciliationReplayRollback
	LedgerReconciliationCommit
	LedgerReconciliationBalanceAt
	LedgerAdjustmentInsert
	LedgerAdjustmentAccountUsageMarker
	LedgerAdjustmentReasonWrite
	LedgerAdjustmentReasonRowsAffected
)

type operationSpec struct{ name, message, category string }

var operations = [...]operationSpec{
	LedgerReconciliationBegin:              {"ledger.reconciliation_begin", "reconciliation begin failed", "database"},
	LedgerReconciliationReplayRollback:     {"ledger.reconciliation_replay_rollback", "reconciliation replay rollback failed", "database"},
	LedgerReconciliationCommit:             {"ledger.reconciliation_commit", "reconciliation commit failed", "database"},
	LedgerReconciliationBalanceAt:          {"ledger.reconciliation_balance_at", "reconciliation balance at failed", "database"},
	LedgerAdjustmentInsert:                 {"ledger.adjustment_insert", "adjustment insert failed", "database"},
	LedgerAdjustmentAccountUsageMarker:     {"ledger.adjustment_account_usage_marker", "adjustment account usage marker failed", "database"},
	LedgerAdjustmentReasonWrite:            {"ledger.adjustment_reason_write", "adjustment reason write failed", "database"},
	LedgerAdjustmentReasonRowsAffected:     {"ledger.adjustment_reason_rows_affected", "adjustment reason rows affected failed", "database"},
	LedgerTransferBegin:                    {"ledger.transfer_begin", "transfer transaction failed", "database"},
	LedgerTransferReplayRollback:           {"ledger.transfer_replay_rollback", "transfer replay rollback failed", "database"},
	LedgerTransferCommit:                   {"ledger.transfer_commit", "transfer commit failed", "database"},
	LedgerTransferInsert:                   {"ledger.transfer_insert", "transfer insert failed", "database"},
	LedgerTransferAccountUsageMarker:       {"ledger.transfer_account_usage_marker", "transfer account usage marker failed", "database"},
	Unknown:                                {"unknown", "internal failure", "internal"},
	HTTPRequest:                            {"http.request", "internal request failure", "internal"},
	HTTPPanic:                              {"http.panic", "HTTP handler panic", "panic"},
	HealthReady:                            {"health.ready", "service is not ready", "internal"},
	HealthPing:                             {"health.ping", "database readiness ping failed", "database"},
	CSRFGenerate:                           {"http.csrf.generate", "CSRF token generation failed", "internal"},
	PostgreSQLParseConfig:                  {"postgres.parse_config", "invalid PostgreSQL configuration", "configuration"},
	MigrateCommand:                         {"migration.command", "migration command failed", "internal"},
	APIStopped:                             {"api.stopped", "API stopped", "internal"},
	AuthUserLock:                           {"auth.user_lock", "auth user lock failed", "database"},
	AuthPasswordChangeTransaction:          {"auth.password_change_transaction", "password change transaction failed", "database"},
	AuthPasswordChangeFailureCommit:        {"auth.password_change_failure_commit", "password change failure commit failed", "database"},
	AuthPasswordChangeUserUpdate:           {"auth.password_change_user_update", "password change user update failed", "database"},
	AuthPasswordChangeUserIsUnavailable:    {"auth.password_change_user_is_unavailable", "password change user is unavailable", "internal"},
	AuthPasswordChangeSessionRevocation:    {"auth.password_change_session_revocation", "password change session revocation failed", "database"},
	AuthPasswordChangeCommit:               {"auth.password_change_commit", "password change commit failed", "database"},
	AuthPasswordChangeFailureTransaction:   {"auth.password_change_failure_transaction", "password change failure transaction failed", "database"},
	AuthPasswordChangeSessionOwnerQuery:    {"auth.password_change_session_owner_query", "password change session owner query failed", "database"},
	AuthPasswordChangeSessionLock:          {"auth.password_change_session_lock", "password change session lock failed", "database"},
	AuthPasswordChangeSessionQuery:         {"auth.password_change_session_query", "password change session query failed", "database"},
	AuthPasswordChangeEventInsert:          {"auth.password_change_event_insert", "password change event insert failed", "database"},
	AuthPasswordChangeRowsAffected:         {"auth.password_change_rows_affected", "password change user is unavailable", "database"},
	AuthCurrentSessionQuery:                {"auth.current_session_query", "current session query failed", "database"},
	AuthLoginAccountLookup:                 {"auth.login_account_lookup", "login account lookup failed", "database"},
	AuthLoginTransaction:                   {"auth.login_transaction", "login transaction failed", "database"},
	AuthLoginPreviousSessionRotation:       {"auth.login_previous_session_rotation", "login previous session rotation failed", "database"},
	AuthLoginSessionInsert:                 {"auth.login_session_insert", "login session insert failed", "database"},
	AuthLoginSuccessEventInsert:            {"auth.login_success_event_insert", "login success event insert failed", "database"},
	AuthLoginCommit:                        {"auth.login_commit", "login commit failed", "database"},
	AuthLoginFailureTransaction:            {"auth.login_failure_transaction", "login failure transaction failed", "database"},
	AuthLoginFailureOutcomeInvalid:         {"auth.login_failure_outcome_invalid", "login failure outcome invalid", "internal"},
	AuthLoginFailureEventInsert:            {"auth.login_failure_event_insert", "login failure event insert failed", "database"},
	AuthLoginFailureCommit:                 {"auth.login_failure_commit", "login failure commit failed", "database"},
	AuthLoginRateLimitFinalization:         {"auth.login_rate_limit_finalization", "login rate limit finalization failed", "database"},
	AuthLoginRowsAffected:                  {"auth.login_rows_affected", "login rate limit finalization failed", "database"},
	AuthLogoutTransaction:                  {"auth.logout_transaction", "logout transaction failed", "database"},
	AuthLogoutSessionRevocation:            {"auth.logout_session_revocation", "logout session revocation failed", "database"},
	AuthLogoutEventInsert:                  {"auth.logout_event_insert", "logout event insert failed", "database"},
	AuthLogoutCommit:                       {"auth.logout_commit", "logout commit failed", "database"},
	AuthRateLimitTransaction:               {"auth.rate_limit_transaction", "rate limit transaction failed", "database"},
	AuthRateLimitLock:                      {"auth.rate_limit_lock", "rate limit lock failed", "database"},
	AuthRateLimitReservation:               {"auth.rate_limit_reservation", "rate limit reservation failed", "database"},
	AuthRateLimitCommit:                    {"auth.rate_limit_commit", "rate limit commit failed", "database"},
	AuthRateLimitCompletionTransaction:     {"auth.rate_limit_completion_transaction", "rate limit completion transaction failed", "database"},
	AuthRateLimitCompletionLookup:          {"auth.rate_limit_completion_lookup", "rate limit completion lookup failed", "database"},
	AuthRateLimitCompletionUpdate:          {"auth.rate_limit_completion_update", "rate limit completion update failed", "database"},
	AuthRateLimitCompletionCommit:          {"auth.rate_limit_completion_commit", "rate limit completion commit failed", "database"},
	AuthRegistrationTransaction:            {"auth.registration_transaction", "registration transaction failed", "database"},
	AuthRegistrationUserInsert:             {"auth.registration_user_insert", "registration user insert failed", "database"},
	AuthRegistrationSessionInsert:          {"auth.registration_session_insert", "registration session insert failed", "database"},
	AuthRegistrationSecurityEventInsert:    {"auth.registration_security_event_insert", "registration security event insert failed", "database"},
	AuthRegistrationRateLimitFinalization:  {"auth.registration_rate_limit_finalization", "registration rate limit finalization failed", "database"},
	AuthRegistrationCommit:                 {"auth.registration_commit", "registration commit failed", "database"},
	AuthSignupFailureTransaction:           {"auth.signup_failure_transaction", "signup failure transaction failed", "database"},
	AuthSignupFailureEventInsert:           {"auth.signup_failure_event_insert", "signup failure event insert failed", "database"},
	AuthSignupFailureRateLimitFinalization: {"auth.signup_failure_rate_limit_finalization", "signup failure rate limit finalization failed", "database"},
	AuthSignupFailureCommit:                {"auth.signup_failure_commit", "signup failure commit failed", "database"},
	AuthSignupRateLimitEventInsert:         {"auth.signup_rate_limit_event_insert", "signup rate-limit event insert failed", "database"},
	AuthSignupFailureRowsAffected:          {"auth.signup_failure_rows_affected", "signup failure rate limit finalization failed", "database"},
	AuthRegistrationRowsAffected:           {"auth.registration_rows_affected", "registration rate limit finalization failed", "database"},
	AuthSchemaQuery:                        {"auth.schema.query", "auth schema columns are unavailable", "database"},
	AuthSchemaClose:                        {"auth.schema.close", "auth schema query close failed", "database"},
	MigrationCurrentSchemaQuery:            {"migration.current_schema.query", "current schema is unavailable", "database"},
	MigrationCurrentSchemaMissing:          {"migration.current_schema.missing", "current schema is unavailable", "database"},
	MigrationInitializeMigrationLock:       {"migration.initialize_migration_lock", "could not initialize migration lock", "database"},
	MigrationAcquireMigrationConnection:    {"migration.acquire_migration_connection", "could not acquire migration connection", "database"},
	MigrationAcquireMigrationLock:          {"migration.acquire_migration_lock", "could not acquire migration lock", "database"},
	MigrationReleaseMigrationLock:          {"migration.release_migration_lock", "could not release migration lock", "database"},
	MigrationPrepareMigrationPrivileges:    {"migration.prepare_migration_privileges", "could not prepare migration privileges", "database"},
	MigrationInitializeMigrationProvider:   {"migration.initialize_migration_provider", "could not initialize migration provider", "database"},
	MigrationDatabaseMigration:             {"migration.database_migration", "database migration failed", "database"},
	MigrationApplyRuntimeDatabaseGrants:    {"migration.apply_runtime_database_grants", "could not apply runtime database grants", "database"},
	MigrationReadMigrationStatus:           {"migration.read_migration_status", "could not read migration status", "database"},
	MigrationSchemaVersionIsUnavailable:    {"migration.schema_version_is_unavailable", "schema version is unavailable", "database"},
	MigrationDatabaseMigrationIsRequired:   {"migration.database_migration_is_required", "database migration is required", "database"},
	LedgerAccountExistence:                 {"ledger.account_existence", "account existence check failed", "database"},
	LedgerAccountInsert:                    {"ledger.account_insert", "account insert failed", "database"},
	LedgerAccountLock:                      {"ledger.account_lock", "account lock failed", "database"},
	LedgerAccountUpdate:                    {"ledger.account_update", "account update failed", "database"},
	LedgerAccountUpdateRowsAffected:        {"ledger.account_update_rows_affected", "account update failed", "database"},
	LedgerAccountUpdateInvariant:           {"ledger.account_update_invariant", "account update failed", "internal"},
	LedgerAccountSnapshotQuery:             {"ledger.account_snapshot_query", "account snapshot query failed", "database"},
	LedgerActiveAccountQuery:               {"ledger.active_account_query", "active account query failed", "database"},
	LedgerTransactionBegin:                 {"ledger.transaction_begin", "ledger transaction failed", "database"},
	LedgerTransactionCommit:                {"ledger.transaction_commit", "ledger commit failed", "database"},
	LedgerExpenseBegin:                     {"ledger.expense_begin", "expense transaction failed", "database"},
	LedgerExpenseReplayRollback:            {"ledger.expense_replay_rollback", "expense replay rollback failed", "database"},
	LedgerExpenseCommit:                    {"ledger.expense_commit", "expense commit failed", "database"},
	LedgerFormPreferenceQuery:              {"ledger.form_preference_query", "form preference query failed", "database"},
	LedgerIncomeBegin:                      {"ledger.income_begin", "income transaction failed", "database"},
	LedgerIncomeReplayRollback:             {"ledger.income_replay_rollback", "income replay rollback failed", "database"},
	LedgerIncomeCommit:                     {"ledger.income_commit", "income commit failed", "database"},
	LedgerOnboardingOwnerLock:              {"ledger.onboarding_owner_lock", "onboarding owner lock failed", "database"},
	LedgerCategoryNameLock:                 {"ledger.category_name_lock", "category name lock failed", "database"},
	LedgerCategoryQuery:                    {"ledger.category_query", "category query failed", "database"},
	LedgerCategoryWrite:                    {"ledger.category_write", "category write failed", "database"},
	LedgerCategoryWriteInvariant:           {"ledger.category_write_invariant", "category write invariant failed", "internal"},
	LedgerDefaultCategoryPreparation:       {"ledger.default_category_preparation", "default category preparation failed", "database"},
	LedgerRecentTransactionQuery:           {"ledger.recent_transaction_query", "recent transaction query failed", "database"},
	LedgerIncomeCategoryQuery:              {"ledger.income_category_query", "income category query failed", "database"},
	LedgerExpenseCategoryQuery:             {"ledger.expense_category_query", "expense category query failed", "database"},
	LedgerSchemaQuery:                      {"ledger.schema_query", "ledger schema columns are unavailable", "database"},
	LedgerSchemaClose:                      {"ledger.schema_close", "ledger schema query close failed", "database"},
	LedgerTransactionIDAllocation:          {"ledger.transaction_id_allocation", "transaction ID allocation failed", "database"},
	LedgerTransactionBalanceRangeQuery:     {"ledger.transaction_balance_range_query", "transaction balance range query failed", "database"},
	LedgerIncomeCategoryLock:               {"ledger.income_category_lock", "income category lock failed", "database"},
	LedgerExpenseCategoryLock:              {"ledger.expense_category_lock", "expense category lock failed", "database"},
	LedgerIncomeInsert:                     {"ledger.income_insert", "income insert failed", "database"},
	LedgerExpenseInsert:                    {"ledger.expense_insert", "expense insert failed", "database"},
	LedgerIncomeAccountUsageMarker:         {"ledger.income_account_usage_marker", "income account usage marker failed", "database"},
	LedgerExpenseAccountUsageMarker:        {"ledger.expense_account_usage_marker", "expense account usage marker failed", "database"},
	LedgerIncomeCategoryUsageMarker:        {"ledger.income_category_usage_marker", "income category usage marker failed", "database"},
	LedgerExpenseCategoryUsageMarker:       {"ledger.expense_category_usage_marker", "expense category usage marker failed", "database"},
	LedgerTransactionEditBegin:             {"ledger.transaction_edit_begin", "transaction edit begin failed", "database"},
	LedgerTransactionEditCommit:            {"ledger.transaction_edit_commit", "transaction edit commit failed", "database"},
	LedgerTransactionDetailQuery:           {"ledger.transaction_detail_query", "transaction detail query failed", "database"},
	LedgerEditCategoryLock:                 {"ledger.edit_category_lock", "edit category lock failed", "database"},
	LedgerTransactionEditWrite:             {"ledger.transaction_edit_write", "transaction edit write failed", "database"},
	LedgerTransactionEditRowsAffected:      {"ledger.transaction_edit_rows_affected", "transaction edit result failed", "database"},
	LedgerTransactionLifecycleBegin:        {"ledger.transaction_lifecycle_begin", "transaction lifecycle begin failed", "database"},
	LedgerTransactionLifecycleCommit:       {"ledger.transaction_lifecycle_commit", "transaction lifecycle commit failed", "database"},
	LedgerTransactionLifecycleQuery:        {"ledger.transaction_lifecycle_query", "transaction lifecycle query failed", "database"},
	LedgerTransactionClockQuery:            {"ledger.transaction_clock_query", "transaction clock query failed", "database"},
	LedgerTransactionDelete:                {"ledger.transaction_delete", "transaction delete failed", "database"},
	LedgerTransactionRestore:               {"ledger.transaction_restore", "transaction restore failed", "database"},
	LedgerTransactionCleanup:               {"ledger.transaction_cleanup", "transaction cleanup failed", "database"},
	LedgerTransactionDeleteRowsAffected:    {"ledger.transaction_delete_rows_affected", "transaction delete result failed", "database"},
	LedgerTransactionRestoreRowsAffected:   {"ledger.transaction_restore_rows_affected", "transaction restore result failed", "database"},
	LedgerTransactionCleanupRowsAffected:   {"ledger.transaction_cleanup_rows_affected", "transaction cleanup result failed", "database"},
	LedgerTransactionListBegin:             {"ledger.transaction_list_begin", "transaction list snapshot failed", "database"},
	LedgerTransactionListCount:             {"ledger.transaction_list_count", "transaction list count failed", "database"},
	LedgerTransactionListPage:              {"ledger.transaction_list_page", "transaction list page failed", "database"},
	LedgerTransactionListCommit:            {"ledger.transaction_list_commit", "transaction list snapshot completion failed", "database"},
	LedgerTransactionFilterBegin:           {"ledger.transaction_filter_begin", "transaction filter snapshot failed", "database"},
	LedgerTransactionFilterQuery:           {"ledger.transaction_filter_query", "transaction filter options query failed", "database"},
	LedgerTransactionFilterCommit:          {"ledger.transaction_filter_commit", "transaction filter snapshot completion failed", "database"},
	IdempotencyClaim:                       {"idempotency.claim", "idempotency claim failed", "database"},
	IdempotencyReplayUnavailable:           {"idempotency.replay_unavailable", "idempotency replay unavailable", "internal"},
	IdempotencyRead:                        {"idempotency.read", "idempotency replay unavailable", "database"},
	IdempotencyReplayState:                 {"idempotency.replay_state", "idempotency replay unavailable", "internal"},
	IdempotencyComplete:                    {"idempotency.complete", "idempotency completion failed", "database"},
	IdempotencyCompleteRowsAffected:        {"idempotency.complete_rows_affected", "idempotency completion failed", "database"},
	IdempotencyCompleteInvariant:           {"idempotency.complete_invariant", "idempotency completion failed", "internal"},
	IdempotencySchemaQuery:                 {"idempotency.schema_query", "idempotency schema columns are unavailable", "database"},
	IdempotencySchemaClose:                 {"idempotency.schema_close", "idempotency schema query close failed", "database"},
}

func normalize(operation Operation) Operation {
	if int(operation) >= len(operations) {
		return Unknown
	}
	return operation
}
