package ledgerhttp

type ReconcileAccountRequest struct {
	ActualBalanceMinor string `json:"actualBalanceMinor"`
	OccurredAt         string `json:"occurredAt"`
	Reason             string `json:"reason"`
}

type ReconciliationSnapshotResponse struct {
	AccountID              string `json:"accountId"`
	OccurredAt             string `json:"occurredAt"`
	CalculatedBalanceMinor string `json:"calculatedBalanceMinor"`
	ActualBalanceMinor     string `json:"actualBalanceMinor"`
	DifferenceMinor        string `json:"differenceMinor"`
}

type ReconciliationAdjustmentResponse struct {
	ID      string `json:"id"`
	Version int32  `json:"version"`
}

type ReconciliationCreatedResponse struct {
	ReconciliationSnapshotResponse `tstype:",extends"`
	Status                         string                           `json:"status" tstype:"\"created\""`
	Adjustment                     ReconciliationAdjustmentResponse `json:"adjustment"`
}

type ReconciliationNoOpResponse struct {
	ReconciliationSnapshotResponse `tstype:",extends"`
	Status                         string                            `json:"status" tstype:"\"no-op\""`
	Adjustment                     *ReconciliationAdjustmentResponse `json:"adjustment" tstype:"null,required"`
}

type UpdateAdjustmentReasonRequest struct {
	Reason  string `json:"reason"`
	Version int32  `json:"version"`
}
