package application

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type reconciliationMetadata struct {
	Kind       string                 `json:"kind"`
	Version    int                    `json:"version"`
	Snapshot   ReconciliationSnapshot `json:"snapshot"`
	Adjustment *AdjustmentReference   `json:"adjustment"`
}

func encodeReconciliationResult(result ReconciliationResult) ([]byte, error) {
	return json.Marshal(reconciliationMetadata{Kind: "account-reconciliation", Version: 1, Snapshot: result.snapshot, Adjustment: result.adjustment})
}

func decodeReconciliationResult(record idempotency.Record) (ReconciliationResult, error) {
	invalid := errors.New("reconciliation replay state is invalid")
	var object map[string]json.RawMessage
	if err := json.Unmarshal(record.Metadata, &object); err != nil || !reconciliationMetadataFields(object, "kind", "version", "snapshot", "adjustment") {
		return ReconciliationResult{}, invalid
	}
	var snapshotFields map[string]json.RawMessage
	if err := json.Unmarshal(object["snapshot"], &snapshotFields); err != nil || !reconciliationMetadataFields(snapshotFields, "AccountID", "OccurredAt", "CalculatedBalanceMinor", "ActualBalanceMinor", "DifferenceMinor") {
		return ReconciliationResult{}, invalid
	}
	for _, value := range snapshotFields {
		if bytes.Equal(bytes.TrimSpace(value), []byte("null")) {
			return ReconciliationResult{}, invalid
		}
	}
	var metadata reconciliationMetadata
	decoder := json.NewDecoder(bytes.NewReader(record.Metadata))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&metadata); err != nil {
		return ReconciliationResult{}, invalid
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return ReconciliationResult{}, invalid
	}
	snapshot := metadata.Snapshot
	id, ok := canonicalUUID(snapshot.AccountID)
	if metadata.Kind != "account-reconciliation" || metadata.Version != 1 || !ok || id != snapshot.AccountID ||
		snapshot.OccurredAt.IsZero() || snapshot.OccurredAt.Year() < 1 || snapshot.OccurredAt.Year() > 9999 ||
		!snapshot.OccurredAt.Equal(snapshot.OccurredAt.Truncate(time.Microsecond)) {
		return ReconciliationResult{}, invalid
	}
	canonicalInstant, _ := json.Marshal(snapshot.OccurredAt.UTC().Format(time.RFC3339Nano))
	if !bytes.Equal(snapshotFields["OccurredAt"], canonicalInstant) {
		return ReconciliationResult{}, invalid
	}
	difference, err := domain.CalculateReconciliationDifference(domain.BalanceMinor(snapshot.ActualBalanceMinor), domain.BalanceMinor(snapshot.CalculatedBalanceMinor))
	if err != nil || difference.Value() != snapshot.DifferenceMinor {
		return ReconciliationResult{}, invalid
	}
	if difference.Value() == 0 {
		if metadata.Adjustment != nil || record.ResourceID != nil {
			return ReconciliationResult{}, invalid
		}
	} else {
		if metadata.Adjustment == nil || record.ResourceID == nil || metadata.Adjustment.Version != 1 {
			return ReconciliationResult{}, invalid
		}
		id, ok := canonicalUUID(metadata.Adjustment.ID)
		if !ok || id != metadata.Adjustment.ID || id != *record.ResourceID {
			return ReconciliationResult{}, invalid
		}
	}
	return ReconciliationResult{snapshot: snapshot, adjustment: metadata.Adjustment}, nil
}

func reconciliationMetadataFields(object map[string]json.RawMessage, names ...string) bool {
	if len(object) != len(names) {
		return false
	}
	for _, name := range names {
		if _, exists := object[name]; !exists {
			return false
		}
	}
	return true
}
