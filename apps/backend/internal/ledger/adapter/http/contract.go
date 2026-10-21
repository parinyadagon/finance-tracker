package ledgerhttp

type DeleteTransactionRequest struct {
	Version int32 `json:"version"`
}
type DeleteTransactionResponse struct {
	UndoToken     string `json:"undoToken"`
	UndoExpiresAt string `json:"undoExpiresAt"`
	ServerTime    string `json:"serverTime"`
}
type UndoTransactionRequest struct {
	UndoToken string `json:"undoToken"`
}

// UpdateTransactionRequest replaces editable fields with an observed version.
type UpdateTransactionRequest struct {
	Type                 string  `json:"type"`
	SourceAccountID      string  `json:"sourceAccountId,omitempty"`
	DestinationAccountID string  `json:"destinationAccountId,omitempty"`
	CategoryID           *string `json:"categoryId,omitempty" tstype:"string | null"`
	AmountMinor          string  `json:"amountMinor"`
	Note                 string  `json:"note,omitempty"`
	OccurredAt           string  `json:"occurredAt"`
	Version              int32   `json:"version"`
}

type TransactionDetailResponse struct {
	TransactionSummaryResponse `tstype:",extends"`
	SourceAccountArchived      bool `json:"sourceAccountArchived"`
	DestinationAccountArchived bool `json:"destinationAccountArchived"`
	CategoryArchived           bool `json:"categoryArchived"`
}

type TransactionConflictResponse struct {
	Code               string                    `json:"code"`
	Message            string                    `json:"message"`
	FieldErrors        map[string][]string       `json:"fieldErrors"`
	RequestID          string                    `json:"requestId"`
	CurrentVersion     int32                     `json:"currentVersion"`
	CurrentTransaction TransactionDetailResponse `json:"currentTransaction"`
}

// TransactionListParameters documents the GET query fields. Dates are Bangkok
// calendar dates; omitted page fields use defaults, explicit zero is invalid.
type TransactionListParameters struct {
	Search     string `json:"search,omitempty"`
	From       string `json:"from,omitempty"`
	To         string `json:"to,omitempty"`
	Type       string `json:"type,omitempty"`
	AccountID  string `json:"accountId,omitempty"`
	CategoryID string `json:"categoryId,omitempty"`
	Sort       string `json:"sort,omitempty"`
	Page       int32  `json:"page,omitempty"`
	PageSize   int32  `json:"pageSize,omitempty"`
}

// TransactionPageResponse keeps counts exact beyond JavaScript's safe integers.
type TransactionPageResponse struct {
	Items       []TransactionSummaryResponse `json:"items"`
	Total       string                       `json:"total"`
	Page        int32                        `json:"page"`
	PageSize    int32                        `json:"pageSize"`
	HasNextPage bool                         `json:"hasNextPage"`
}

// TransactionFilterOptionResponse is selectable for history, including archives.
type TransactionFilterOptionResponse struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Type     string `json:"type"`
	Archived bool   `json:"archived"`
}

type TransactionFilterOptionsResponse struct {
	Accounts   []TransactionFilterOptionResponse `json:"accounts"`
	Categories []TransactionFilterOptionResponse `json:"categories"`
}

// TransactionFormPreferencesResponse contains active, owner-scoped selection hints.
type TransactionFormPreferencesResponse struct {
	LastAccountID *string  `json:"lastAccountId" tstype:"string | null,required"`
	CategoryIDs   []string `json:"categoryIds"`
}

// CompleteOnboardingRequest contains the first financial account fields.
type CompleteOnboardingRequest struct {
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
}

// CreateAccountRequest contains the fields for an additional financial account.
type CreateAccountRequest struct {
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
}

// UpdateAccountRequest replaces editable fields using the last observed version.
type UpdateAccountRequest struct {
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
	Version             int32  `json:"version"`
}

// AccountConflictResponse includes the latest owner-readable account on a stale edit.
type AccountConflictResponse struct {
	Code           string                 `json:"code"`
	Message        string                 `json:"message"`
	FieldErrors    map[string][]string    `json:"fieldErrors"`
	RequestID      string                 `json:"requestId"`
	CurrentVersion int32                  `json:"currentVersion"`
	CurrentAccount AccountSummaryResponse `json:"currentAccount"`
}

// AccountSummaryResponse is the active account representation shared with the Frontend.
type AccountSummaryResponse struct {
	HasBeenUsed         bool   `json:"hasBeenUsed"`
	ID                  string `json:"id"`
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	BalanceMinor        string `json:"balanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
	Version             int32  `json:"version"`
}

// CreateIncomeRequest uses decimal-string money and an RFC3339 instant.
type CreateIncomeRequest struct {
	DestinationAccountID string `json:"destinationAccountId"`
	CategoryID           string `json:"categoryId"`
	AmountMinor          string `json:"amountMinor"`
	Note                 string `json:"note,omitempty"`
	OccurredAt           string `json:"occurredAt"`
}

// IncomeResponse is stable across retries of the same intent.
type IncomeResponse struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

// IncomeCategoryResponse contains active selectable income category labels.
type IncomeCategoryResponse struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	Icon    string `json:"icon"`
	Version int32  `json:"version"`
}

// CreateExpenseRequest uses decimal-string money and an RFC3339 instant.
type CreateExpenseRequest struct {
	SourceAccountID string `json:"sourceAccountId"`
	CategoryID      string `json:"categoryId"`
	AmountMinor     string `json:"amountMinor"`
	Note            string `json:"note,omitempty"`
	OccurredAt      string `json:"occurredAt"`
}

// ExpenseResponse is stable across retries of the same intent.
type ExpenseResponse struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type CreateTransferRequest struct {
	SourceAccountID      string `json:"sourceAccountId"`
	DestinationAccountID string `json:"destinationAccountId"`
	AmountMinor          string `json:"amountMinor"`
	Note                 string `json:"note,omitempty"`
	OccurredAt           string `json:"occurredAt"`
}

type TransferResponse struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

// ExpenseCategoryResponse contains active selectable expense category labels.
type ExpenseCategoryResponse struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Color   string `json:"color"`
	Icon    string `json:"icon"`
	Version int32  `json:"version"`
}

// TransactionSummaryResponse is the minimal recent-history view, including
// archived reference labels and nullable fields for the transaction shape.
type TransactionSummaryResponse struct {
	ID                     string  `json:"id"`
	Type                   string  `json:"type"`
	AmountMinor            string  `json:"amountMinor"`
	SourceAccountID        *string `json:"sourceAccountId" tstype:"string | null,required"`
	SourceAccountName      *string `json:"sourceAccountName" tstype:"string | null,required"`
	DestinationAccountID   *string `json:"destinationAccountId" tstype:"string | null,required"`
	DestinationAccountName *string `json:"destinationAccountName" tstype:"string | null,required"`
	CategoryID             *string `json:"categoryId" tstype:"string | null,required"`
	CategoryName           *string `json:"categoryName" tstype:"string | null,required"`
	Note                   *string `json:"note" tstype:"string | null,required"`
	OccurredAt             string  `json:"occurredAt"`
	Version                int32   `json:"version"`
}
