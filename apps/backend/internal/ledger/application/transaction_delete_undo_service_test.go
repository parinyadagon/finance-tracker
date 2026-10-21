package application

import (
	"context"
	"encoding/base64"
	"errors"
	"finance-tracker/apps/api/internal/ledger/domain"
	"reflect"
	"strings"
	"testing"
	"time"
)

type lifecycleStub struct {
	*editStub
	state                   domain.TransactionLifecycle
	now                     time.Time
	clockCalls              int
	missing, restoreMatched bool
}

func (s *lifecycleStub) WithinTransactionLifecycle(ctx context.Context, fn func(TransactionLifecycleTransaction) error) error {
	if err := s.step("begin"); err != nil {
		return err
	}
	if err := fn(s); err != nil {
		return err
	}
	if err := s.step("commit"); err != nil {
		return err
	}
	s.committed = true
	return nil
}
func (s *lifecycleStub) ReadLifecycle(_ context.Context, _ domain.UserID, _ domain.TransactionID, lock bool) (TransactionLifecycleSnapshot, error) {
	name := "read"
	detail := s.current
	if lock {
		name = "fresh"
		detail = s.fresh
	}
	return TransactionLifecycleSnapshot{Detail: detail, Lifecycle: s.state}, s.step(name)
}
func (s *lifecycleStub) FindUndo(_ context.Context, _ domain.UserID, _ [32]byte) (TransactionLifecycleSnapshot, error) {
	if s.missing {
		return TransactionLifecycleSnapshot{}, ErrTransactionNotFound
	}
	return TransactionLifecycleSnapshot{Detail: s.current, Lifecycle: s.state}, s.step("lookup")
}
func (s *lifecycleStub) DatabaseNow(context.Context) (time.Time, error) {
	s.clockCalls++
	stage := "clock"
	if s.clockCalls == 2 {
		stage = "response-clock"
	}
	return s.now, s.step(stage)
}
func (s *lifecycleStub) DeleteTransaction(_ context.Context, _ domain.UserID, _ domain.TransactionID, _ domain.Version, next domain.TransactionLifecycle) (bool, error) {
	s.state = next
	return s.matched, s.step("delete")
}
func (s *lifecycleStub) RestoreTransaction(_ context.Context, _ domain.UserID, _ domain.TransactionID, _ domain.Version, _ [32]byte, next domain.TransactionLifecycle) (bool, error) {
	s.state = next
	return s.restoreMatched, s.step("restore")
}

type fixedUndoToken struct{ fail bool }

func (s fixedUndoToken) NewUndoToken() (string, error) {
	if s.fail {
		return "", errors.New("secret")
	}
	return base64.RawURLEncoding.EncodeToString(make([]byte, 32)), nil
}
func newLifecycleStub(t *testing.T) *lifecycleStub {
	base, _, now := newEditStub(t)
	state, _ := domain.ReconstituteTransactionLifecycle(1, time.Time{}, time.Time{}, nil)
	return &lifecycleStub{editStub: base, state: state, now: now, restoreMatched: true}
}

func TestDeleteTransactionOrchestratesLocksAndRollsBackFailures(t *testing.T) {
	ctx := context.Background()
	for _, stage := range []string{"", "begin", "read", "account:" + incomeAccount, "fresh", "clock", "delete", "balance:" + incomeAccount, "response-clock", "commit", "token", "range"} {
		t.Run(stage, func(t *testing.T) {
			s := newLifecycleStub(t)
			s.fail = stage
			if stage == "range" {
				s.withinRange = false
			}
			result, err := NewTransactionLifecycleService(s, fixedUndoToken{fail: stage == "token"}).DeleteTransaction(ctx, incomeOwner, incomeID, 1)
			if stage == "" {
				if err != nil || result.UndoToken == "" || !s.committed {
					t.Fatalf("result=%+v err=%v", result, err)
				}
				want := []string{"begin", "read", "account:" + incomeAccount, "fresh", "clock", "delete", "balance:" + incomeAccount, "response-clock", "commit"}
				if !reflect.DeepEqual(s.calls, want) {
					t.Fatalf("calls=%v", s.calls)
				}
			} else if err == nil || result != (DeleteTransactionResult{}) || s.committed {
				t.Fatalf("failure result=%+v err=%v", result, err)
			}
		})
	}
}
func TestLifecycleValidatesFreshReferencesAndUndoCapability(t *testing.T) {
	s := newLifecycleStub(t)
	s.fresh.DestinationAccountID = editPtr(editAccount)
	_, err := NewTransactionLifecycleService(s, fixedUndoToken{}).DeleteTransaction(context.Background(), incomeOwner, incomeID, 1)
	var conflict *TransactionConflictError
	if !errors.As(err, &conflict) || s.committed {
		t.Fatal(err)
	}
	raw, _ := fixedUndoToken{}.NewUndoToken()
	hash, _ := UndoTokenHash(raw)
	for _, scenario := range []string{"success", "unknown", "expired", "changed", "conditional", "commit"} {
		t.Run(scenario, func(t *testing.T) {
			s := newLifecycleStub(t)
			s.state, _ = s.state.Delete(1, s.now, hash)
			s.current.Version = 2
			s.fresh = s.current
			switch scenario {
			case "unknown":
				s.missing = true
			case "expired":
				s.now = s.state.ExpiresAt()
			case "changed":
				s.fresh.DestinationAccountID = editPtr(editAccount)
			case "conditional":
				s.restoreMatched = false
			case "commit":
				s.fail = "commit"
			}
			result, err := NewTransactionLifecycleService(s, fixedUndoToken{}).UndoTransaction(context.Background(), incomeOwner, raw)
			if scenario == "success" {
				if err != nil || !s.committed || result.ID == "" {
					t.Fatalf("result=%+v err=%v", result, err)
				}
			} else if err == nil || result.ID != "" || s.committed {
				t.Fatalf("result=%+v err=%v", result, err)
			}
		})
	}
}
func TestUndoTokenValidationRejectsNonCanonicalCapabilities(t *testing.T) {
	for _, raw := range []string{"", strings.Repeat("A", 42), strings.Repeat("A", 44), strings.Repeat("A", 42) + "B", strings.Repeat("A", 42) + "=", strings.Repeat("A", 43) + "\n"} {
		if _, err := UndoTokenHash(raw); err == nil {
			t.Fatalf("accepted %q", raw)
		}
	}
}

func TestDeleteServerTimeUsesDatabaseReferenceAndCommitElapsed(t *testing.T) {
	s := newLifecycleStub(t)
	service := NewTransactionLifecycleService(s, fixedUndoToken{})
	service.elapsed = func(start time.Time) time.Duration {
		if start.IsZero() || !s.committed {
			t.Fatal("elapsed sampled before successful commit")
		}
		return 250 * time.Millisecond
	}
	result, err := service.DeleteTransaction(context.Background(), incomeOwner, incomeID, 1)
	if err != nil || !result.ServerTime.Equal(s.now.Add(250*time.Millisecond)) || !result.UndoExpiresAt.Equal(s.now.Add(domain.UndoWindow)) || s.clockCalls != 2 {
		t.Fatalf("incorrect database reference: %v", err)
	}
}
