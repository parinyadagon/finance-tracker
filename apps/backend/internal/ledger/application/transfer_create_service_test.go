package application

import (
	"context"
	"crypto/sha256"
	"errors"
	"reflect"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type transferStub struct {
	*incomeTxStub
	accounts  map[domain.AccountID]domain.FinancialAccount
	committed bool
	started   int
}

func (s *transferStub) WithinTransferTransaction(ctx context.Context, fn func(TransferTransaction) (bool, error)) error {
	s.started++
	commit, err := fn(s)
	s.committed = commit && err == nil
	return err
}
func (s *transferStub) LockAccount(_ context.Context, _ domain.UserID, id domain.AccountID) (domain.FinancialAccount, error) {
	return s.accounts[id], s.call("account:" + string(id))
}
func (s *transferStub) InsertTransfer(_ context.Context, v domain.Transaction) error {
	s.saved = v
	return s.call("insert")
}
func (s *transferStub) MarkTransferReferencesUsed(context.Context, domain.Transaction) error {
	return s.call("markers")
}
func (s *transferStub) AccountBalancesWithinRange(_ context.Context, _ domain.UserID, id domain.AccountID) (bool, error) {
	return !s.outOfRange, s.call("balance:" + string(id))
}

func newTransferStub(t *testing.T) (*transferStub, CreateTransferInput, time.Time) {
	s, _, now := newEditStub(t)
	base, _ := newIncomeStub(t)
	return &transferStub{incomeTxStub: base, accounts: s.accounts}, CreateTransferInput{SourceAccountID: incomeAccount, DestinationAccountID: editAccount, AmountMinor: 100, Note: " Cafe\u0301 ", OccurredAt: now}, now
}

func TestTransferCreateCanonicalHashLocksBothSidesAndReplaysWithoutReferences(t *testing.T) {
	s, input, now := newTransferStub(t)
	service := NewTransferService(s, func() time.Time { return now })
	first, err := service.CreateTransfer(context.Background(), incomeOwner, "transfer-unit-intent-123", input)
	if err != nil || first.ID != incomeID || first.Version != 1 || !s.committed {
		t.Fatalf("result=%#v err=%v", first, err)
	}
	want := []string{"claim", "account:" + editAccount, "account:" + incomeAccount, "id", "insert", "balance:" + editAccount, "balance:" + incomeAccount, "markers", "complete"}
	if !reflect.DeepEqual(s.calls, want) {
		t.Fatalf("calls=%v", s.calls)
	}
	payload := []byte(`{"sourceAccountId":"10000000-0000-0000-0000-000000000001","destinationAccountId":"10000000-0000-0000-0000-000000000000","amountMinor":100,"note":"Café","occurredAt":"2026-09-28T12:00:00Z"}`)
	if s.request.Operation != "create_transfer" || s.request.Hash != sha256.Sum256(payload) {
		t.Fatalf("request=%#v", s.request)
	}
	s.claimed = false
	s.calls = nil
	s.accounts = nil
	input.Note = "Café"
	input.OccurredAt = input.OccurredAt.In(time.FixedZone("Bangkok", 7*3600))
	replay, err := service.CreateTransfer(context.Background(), incomeOwner, "transfer-unit-intent-123", input)
	if err != nil || replay != first || s.committed || !reflect.DeepEqual(s.calls, []string{"claim", "read"}) {
		t.Fatalf("replay=%#v err=%v calls=%v", replay, err, s.calls)
	}
}

func TestTransferCreateAccumulatesAdmissionAndFieldErrorsBeforePorts(t *testing.T) {
	s, _, now := newTransferStub(t)
	result, err := NewTransferService(s, func() time.Time { return now }).CreateTransfer(context.Background(), "bad", "short", CreateTransferInput{Note: "\x00"})
	want := map[string][]string{
		"sourceAccountId": {"invalid"}, "destinationAccountId": {"invalid"},
		"amountMinor": {"invalid"}, "note": {"invalid"}, "occurredAt": {"invalid"},
		"userId": {"invalid"}, "idempotencyKey": {"invalid"},
	}
	var validation *ValidationError
	if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, want) || result != (TransferResult{}) || len(s.calls) != 0 || s.committed || s.started != 0 {
		t.Fatalf("result=%#v err=%v calls=%v transactions=%d", result, err, s.calls, s.started)
	}
}

func TestTransferCreateRejectsValidationAndAnyFailedStage(t *testing.T) {
	for _, stage := range []string{"claim", "account:" + editAccount, "account:" + incomeAccount, "id", "insert", "balance:" + editAccount, "balance:" + incomeAccount, "markers", "complete"} {
		s, input, now := newTransferStub(t)
		fault := errors.New("injected transfer failure")
		s.failAt, s.failErr = stage, fault
		result, err := NewTransferService(s, func() time.Time { return now }).CreateTransfer(context.Background(), incomeOwner, "transfer-unit-intent-123", input)
		if !errors.Is(err, fault) || result != (TransferResult{}) || s.committed || s.calls[len(s.calls)-1] != stage {
			t.Fatalf("stage=%s result=%#v err=%v calls=%v", stage, result, err, s.calls)
		}
	}
	for _, field := range []string{"sourceAccountId", "destinationAccountId", "amountMinor", "occurredAt", "idempotencyKey", "same accounts"} {
		s, input, now := newTransferStub(t)
		key := "transfer-unit-intent-123"
		switch field {
		case "sourceAccountId":
			input.SourceAccountID = "bad"
		case "destinationAccountId":
			input.DestinationAccountID = "bad"
		case "amountMinor":
			input.AmountMinor = 0
		case "occurredAt":
			input.OccurredAt = time.Time{}
		case "idempotencyKey":
			key = "short"
		case "same accounts":
			input.DestinationAccountID = input.SourceAccountID
			field = "destinationAccountId"
		}
		_, err := NewTransferService(s, func() time.Time { return now }).CreateTransfer(context.Background(), incomeOwner, key, input)
		var validation *ValidationError
		if !errors.As(err, &validation) || len(validation.FieldErrors[field]) == 0 || len(s.calls) != 0 {
			t.Fatalf("field=%s err=%v calls=%v", field, err, s.calls)
		}
	}
}
