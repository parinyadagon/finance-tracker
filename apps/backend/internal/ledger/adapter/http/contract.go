package ledgerhttp

// CompleteOnboardingRequest contains the first financial account fields.
type CompleteOnboardingRequest struct {
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
}

// AccountSummaryResponse is the active account representation shared with the Frontend.
type AccountSummaryResponse struct {
	ID                  string `json:"id"`
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	BalanceMinor        string `json:"balanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
	Version             int32  `json:"version"`
}
