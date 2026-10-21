package ledgerhttp

// CompleteOnboardingRequest contains the first financial account fields.
type CompleteOnboardingRequest struct {
	Name                string `json:"name"`
	Type                string `json:"type"`
	OpeningBalanceMinor string `json:"openingBalanceMinor"`
	TrackingStartDate   string `json:"trackingStartDate"`
}
