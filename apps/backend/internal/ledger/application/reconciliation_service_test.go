package application

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
	"finance-tracker/apps/api/internal/platform/idempotency"
)

type reconciliationStub struct {
	*incomeTxStub
	now        time.Time
	calculated domain.BalanceMinor
	committed  bool
	commitErr  error
	cutoff     time.Time
}

func newReconciliationStub(t *testing.T) *reconciliationStub {
	tx, now := newIncomeStub(t)
	return &reconciliationStub{incomeTxStub: tx, now: now, calculated: 1000000}
}
func (s *reconciliationStub) WithinReconciliation(ctx context.Context, fn func(ReconciliationTransaction) (bool, error)) error {
	commit, err := fn(s)
	if err != nil {
		return err
	}
	if commit {
		if s.commitErr != nil {
			return s.commitErr
		}
		s.committed = true
	}
	return nil
}
func (s *reconciliationStub) DatabaseNow(context.Context) (time.Time, error) {
	return s.now, s.call("clock")
}
func (s *reconciliationStub) BalanceAt(_ context.Context, _ domain.UserID, _ domain.AccountID, cutoff time.Time) (domain.BalanceMinor, error) {
	s.cutoff = cutoff
	return s.calculated, s.call("balance-at")
}
func (s *reconciliationStub) InsertAdjustment(_ context.Context, row domain.Transaction) error {
	s.saved = row
	return s.call("insert")
}
func (s *reconciliationStub) MarkAdjustmentReferencesUsed(context.Context, domain.Transaction) error {
	return s.call("markers")
}
func (s *reconciliationStub) AccountBalancesWithinRange(context.Context, domain.UserID, domain.AccountID) (bool, error) {
	return !s.outOfRange, s.call("balance")
}
func reconciliationInput(now time.Time) ReconcileInput {
	return ReconcileInput{AccountID: incomeAccount, ActualBalanceMinor: 980000, OccurredAt: now, Reason: " Cafe\u0301 "}
}

func TestReconciliationCommitAndImmutableReplay(t *testing.T) {
	for _, actual := range []int64{980000, 1020000, 1000000} {
		t.Run(fmt.Sprint(actual), func(t *testing.T) {
			s := newReconciliationStub(t)
			input := reconciliationInput(s.now)
			input.ActualBalanceMinor = actual
			service := NewReconciliationService(s)
			result, err := service.Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input)
			if err != nil || !s.committed {
				t.Fatalf("result %v %v", result, err)
			}
			if result.Snapshot().DifferenceMinor != actual-1000000 || result.Snapshot().OccurredAt != s.now {
				t.Fatal("wrong snapshot")
			}
			_, created := result.Adjustment()
			if created != (actual != 1000000) {
				t.Fatal("wrong result variant")
			}
			want := []string{"claim", "account", "clock", "balance-at"}
			if created {
				want = append(want, "id", "insert", "balance", "markers")
			}
			want = append(want, "complete")
			if !reflect.DeepEqual(want, s.calls) {
				t.Fatalf("calls %v", s.calls)
			}
			if (s.replay.ResourceID == nil) == created || strings.Contains(string(s.replay.Metadata), "Café") {
				t.Fatal("invalid or private replay metadata")
			}
			s.claimed = false
			s.calls = nil
			s.calculated = 123
			s.account = domain.FinancialAccount{}
			s.now = s.now.AddDate(1, 0, 0)
			replay, err := service.Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input)
			if err != nil || !reflect.DeepEqual(result, replay) || !reflect.DeepEqual(s.calls, []string{"claim", "read"}) {
				t.Fatalf("replay %v %v %v", replay, err, s.calls)
			}
			input.Reason = "different"
			_, err = service.Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input)
			if !errors.Is(err, ErrIdempotencyConflict) {
				t.Fatal("payload mismatch accepted")
			}
		})
	}
}

func TestReconciliationCanonicalMicrosecondClockAndHash(t *testing.T) {
	s := newReconciliationStub(t)
	s.now = s.now.Add(123456 * time.Microsecond)
	input := reconciliationInput(s.now.Add(5*time.Minute + 999*time.Nanosecond))
	service := NewReconciliationService(s)
	first, err := service.Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input)
	if err != nil {
		t.Fatal(err)
	}
	canonical := input.OccurredAt.Truncate(time.Microsecond)
	if !s.cutoff.Equal(canonical) || !s.saved.OccurredAt().Equal(canonical) || !first.Snapshot().OccurredAt.Equal(canonical) {
		t.Fatal("hash/query/insert precision mismatch")
	}
	s.claimed = false
	input.OccurredAt = canonical.In(time.FixedZone("offset", 7*3600))
	input.Reason = "Café"
	if _, err := service.Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input); err != nil {
		t.Fatal("canonical replay failed", err)
	}
	s.claimed = true
	input.OccurredAt = canonical.Add(time.Microsecond)
	if _, err := service.Reconcile(context.Background(), incomeOwner, "reconcile-9876543210", input); err == nil {
		t.Fatal("clock boundary accepted next microsecond")
	}
}

func TestReconciliationFailureReturnsNoCommittedResult(t *testing.T) {
	for _, stage := range []string{"claim", "account", "clock", "balance-at", "id", "insert", "balance", "markers", "complete", "commit", "range"} {
		t.Run(stage, func(t *testing.T) {
			s := newReconciliationStub(t)
			s.failAt, s.failErr = stage, errors.New("injected failure")
			if stage == "commit" {
				s.commitErr = s.failErr
			}
			if stage == "range" {
				s.outOfRange = true
			}
			result, err := NewReconciliationService(s).Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", reconciliationInput(s.now))
			if err == nil || s.committed || result.Snapshot().AccountID != "" {
				t.Fatalf("failure leaked success %v", err)
			}
		})
	}
	for _, field := range []string{"accountId", "reason", "occurredAt", "idempotencyKey"} {
		t.Run(field, func(t *testing.T) {
			s := newReconciliationStub(t)
			input := reconciliationInput(s.now)
			key := "reconcile-0123456789"
			switch field {
			case "accountId":
				input.AccountID = "bad"
			case "reason":
				input.Reason = " "
			case "occurredAt":
				input.OccurredAt = time.Time{}
			case "idempotencyKey":
				key = "bad"
			}
			_, err := NewReconciliationService(s).Reconcile(context.Background(), incomeOwner, key, input)
			var validation *ValidationError
			if !errors.As(err, &validation) || len(validation.FieldErrors[field]) == 0 || len(s.calls) != 0 {
				t.Fatal("invalid input reached transaction")
			}
		})
	}
}

func TestReconciliationReplayRejectsCorruption(t *testing.T) {
	for _, actual := range []int64{980000, 1000000} {
		s := newReconciliationStub(t)
		input := reconciliationInput(s.now)
		input.ActualBalanceMinor = actual
		if _, err := NewReconciliationService(s).Reconcile(context.Background(), incomeOwner, "reconcile-0123456789", input); err != nil {
			t.Fatal(err)
		}
		for _, mutate := range []func(*reconciliationMetadata){
			func(m *reconciliationMetadata) { m.Kind = "other" }, func(m *reconciliationMetadata) { m.Version = 2 },
			func(m *reconciliationMetadata) { m.Snapshot.DifferenceMinor++ }, func(m *reconciliationMetadata) { m.Snapshot.AccountID = "bad" },
			func(m *reconciliationMetadata) { m.Adjustment = &AdjustmentReference{ID: incomeID, Version: 2} },
		} {
			var m reconciliationMetadata
			_ = json.Unmarshal(s.replay.Metadata, &m)
			mutate(&m)
			data, _ := json.Marshal(m)
			bad := s.replay
			bad.Metadata = data
			if _, err := decodeReconciliationResult(bad); err == nil {
				t.Fatal("corrupt replay accepted")
			}
		}
		bad := s.replay
		var raw map[string]any
		_ = json.Unmarshal(bad.Metadata, &raw)
		raw["snapshot"].(map[string]any)["DifferenceMinor"] = nil
		missingAmount, _ := json.Marshal(raw)
		if _, err := decodeReconciliationResult(idempotency.Record{ResourceID: bad.ResourceID, Metadata: missingAmount}); err == nil {
			t.Fatal("null money metadata accepted")
		}
		if actual == 1000000 {
			bad.ResourceID = editPtr(incomeID)
		} else {
			bad.ResourceID = nil
		}
		if _, err := decodeReconciliationResult(bad); err == nil {
			t.Fatal("resource mismatch accepted")
		}
	}
	for _, raw := range []string{`{}`, `null`, `[]`, `{"unknown":1}`, `{} {}`} {
		if _, err := decodeReconciliationResult(idempotency.Record{Metadata: []byte(raw)}); err == nil {
			t.Fatal("invalid metadata accepted")
		}
	}
}

func TestAdjustmentReasonUsesExistingEditLocksAndNarrowWrite(t *testing.T) {
	s, _, now := newEditStub(t)
	s.current.Type = "adjustment"
	s.current.CategoryID = nil
	s.current.Note = editPtr("original")
	s.fresh = s.current
	service := NewTransactionEditService(s, s, func() time.Time { return now })
	_, err := service.UpdateAdjustmentReason(context.Background(), incomeOwner, incomeID, UpdateAdjustmentReasonInput{Reason: " new ", Version: 1})
	if err != nil || s.saved.Note().Value() != "new" || s.saved.Version() != 2 {
		t.Fatal("reason update failed", err)
	}
	want := []string{"begin", "read", "account:" + incomeAccount, "fresh", "update", "read", "commit"}
	if !reflect.DeepEqual(s.calls, want) {
		t.Fatalf("reason update affected financial writes %v", s.calls)
	}
	s.calls = nil
	s.fresh.Version = 2
	_, err = service.UpdateAdjustmentReason(context.Background(), incomeOwner, incomeID, UpdateAdjustmentReasonInput{Reason: "new", Version: 1})
	var conflict *TransactionConflictError
	if !errors.As(err, &conflict) || conflict.Current.Version != 2 {
		t.Fatal("missing conflict")
	}
}
