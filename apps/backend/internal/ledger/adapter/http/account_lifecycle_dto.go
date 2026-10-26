package ledgerhttp

type ArchiveAccountRequest struct {
	Version                  int32  `json:"version"`
	AcknowledgedBalanceMinor string `json:"acknowledgedBalanceMinor"`
}

type AccountVersionRequest struct {
	Version int32 `json:"version"`
}

type ArchivedAccountMetadataRequest struct {
	Version int32  `json:"version"`
	Name    string `json:"name"`
	Type    string `json:"type"`
}

type ManagedAccountResponse struct {
	AccountSummaryResponse `tstype:",extends"`
	Archived               bool `json:"archived"`
}

type ManagedAccountSnapshotResponse struct {
	AsOf    string                 `json:"asOf"`
	Account ManagedAccountResponse `json:"account"`
}

type ManagedAccountsResponse struct {
	AsOf     string                   `json:"asOf"`
	Accounts []ManagedAccountResponse `json:"accounts"`
}

type ManagedAccountConflictResponse struct {
	Code           string                 `json:"code"`
	Message        string                 `json:"message"`
	FieldErrors    map[string][]string    `json:"fieldErrors"`
	RequestID      string                 `json:"requestId"`
	CurrentVersion int32                  `json:"currentVersion"`
	Reason         string                 `json:"reason"`
	AsOf           string                 `json:"asOf"`
	CurrentAccount ManagedAccountResponse `json:"currentAccount"`
}
