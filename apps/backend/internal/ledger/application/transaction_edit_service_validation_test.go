package application

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestTransactionEditAcceptsTransferWithoutCategory(t *testing.T) {
	_, input, _ := newEditStub(t)
	input.Type, input.SourceAccountID, input.DestinationAccountID, input.CategoryID = "transfer", editAccount, incomeAccount, ""
	_, _, err := validateTransactionEdit(input)
	if err != nil {
		t.Fatalf("valid two-account Transfer was rejected: %v", err)
	}
}

func TestTransactionEditValidationAccumulatesFieldsAndReturnsZeroValues(t *testing.T) {
	for _, tc := range []struct {
		name  string
		input UpdateTransactionInput
		keys  []string
	}{
		{"invalid type default references", UpdateTransactionInput{}, []string{"type", "destinationAccountId", "categoryId", "amountMinor", "version", "occurredAt"}},
		{"invalid note with other fields", UpdateTransactionInput{Note: "\x00"}, []string{"type", "destinationAccountId", "categoryId", "amountMinor", "version", "occurredAt", "note"}},
		{"transfer empty references", UpdateTransactionInput{Type: "transfer", AmountMinor: 1, OccurredAt: time.Now(), Version: 1}, []string{"sourceAccountId", "destinationAccountId"}},
		{"same canonical transfer accounts", UpdateTransactionInput{Type: "transfer", SourceAccountID: "ABCDEFAB-CDEF-0000-FFFF-ABCDEFABCDEF", DestinationAccountID: "abcdefab-cdef-0000-ffff-abcdefabcdef", AmountMinor: 1, OccurredAt: time.Now(), Version: 1}, []string{"destinationAccountId"}},
		{"income forbids source", UpdateTransactionInput{Type: "income", SourceAccountID: incomeAccount, DestinationAccountID: incomeAccount, CategoryID: incomeCategory, AmountMinor: 1, OccurredAt: time.Now(), Version: 1}, []string{"sourceAccountId"}},
		{"transfer forbids category", UpdateTransactionInput{Type: "transfer", SourceAccountID: incomeAccount, DestinationAccountID: editAccount, CategoryID: incomeCategory, AmountMinor: 1, OccurredAt: time.Now(), Version: 1}, []string{"categoryId"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, note, err := validateTransactionEdit(tc.input)
			want := make(map[string][]string, len(tc.keys))
			for _, key := range tc.keys {
				want[key] = []string{"invalid"}
			}
			var validation *ValidationError
			if got != (UpdateTransactionInput{}) || note != (domain.TransactionNote{}) || !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, want) {
				t.Fatalf("input=%#v note=%#v err=%v want=%v", got, note, err, want)
			}
		})
	}
}

func TestTransactionEditValidationPreservesNormalizationAndBoundaries(t *testing.T) {
	_, base, _ := newEditStub(t)
	for _, tc := range []struct {
		name  string
		edit  func(*UpdateTransactionInput)
		field string
	}{
		{"minimum amount", func(v *UpdateTransactionInput) { v.AmountMinor = 1 }, ""},
		{"maximum amount", func(v *UpdateTransactionInput) { v.AmountMinor = int64(domain.MaxAmountMinor) }, ""},
		{"zero amount", func(v *UpdateTransactionInput) { v.AmountMinor = 0 }, "amountMinor"},
		{"excess amount", func(v *UpdateTransactionInput) { v.AmountMinor = int64(domain.MaxAmountMinor) + 1 }, "amountMinor"},
		{"500 normalized runes", func(v *UpdateTransactionInput) { v.Note = strings.Repeat("e\u0301", 500) }, ""},
		{"501 normalized runes", func(v *UpdateTransactionInput) { v.Note = strings.Repeat("e\u0301", 501) }, "note"},
		{"invalid UTF8", func(v *UpdateTransactionInput) { v.Note = string([]byte{0xff}) }, "note"},
		{"NUL", func(v *UpdateTransactionInput) { v.Note = "note\x00" }, "note"},
		{"type not trimmed", func(v *UpdateTransactionInput) { v.Type, v.DestinationAccountID = " expense ", incomeAccount }, "type"},
		{"type not case folded", func(v *UpdateTransactionInput) { v.Type, v.DestinationAccountID = "EXPENSE", incomeAccount }, "type"},
		{"UUID not trimmed", func(v *UpdateTransactionInput) { v.SourceAccountID = " " + v.SourceAccountID }, "sourceAccountId"},
		{"first nonzero instant", func(v *UpdateTransactionInput) { v.OccurredAt = time.Date(1, 1, 1, 0, 0, 0, 1, time.UTC) }, ""},
		{"last supported instant", func(v *UpdateTransactionInput) {
			v.OccurredAt = time.Date(9999, 12, 31, 23, 59, 59, 999999999, time.UTC)
		}, ""},
		{"UTC crosses below year one", func(v *UpdateTransactionInput) {
			v.OccurredAt = time.Date(1, 1, 1, 0, 0, 0, 0, time.FixedZone("east", 3600))
		}, "occurredAt"},
		{"UTC crosses above year 9999", func(v *UpdateTransactionInput) {
			v.OccurredAt = time.Date(9999, 12, 31, 23, 30, 0, 0, time.FixedZone("west", -3600))
		}, "occurredAt"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := base
			tc.edit(&input)
			got, note, err := validateTransactionEdit(input)
			if tc.field == "" {
				if err != nil || got.AmountMinor != input.AmountMinor || got.Version != input.Version || got.Note != note.Value() || got.OccurredAt != input.OccurredAt.UTC() {
					t.Fatalf("input=%#v note=%#v err=%v", got, note, err)
				}
				return
			}
			var validation *ValidationError
			if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, map[string][]string{tc.field: {"invalid"}}) || got != (UpdateTransactionInput{}) || note != (domain.TransactionNote{}) {
				t.Fatalf("input=%#v note=%#v err=%v", got, note, err)
			}
		})
	}
	input := base
	input.SourceAccountID = "ABCDEFAB-CDEF-0000-FFFF-ABCDEFABCDEF"
	input.CategoryID = "FEDCBAFE-DCBA-0000-FFFF-FEDCBAFEDCBA"
	input.OccurredAt = time.Date(2026, 9, 28, 19, 0, 0, 123456789, time.FixedZone("Bangkok", 7*3600))
	got, note, err := validateTransactionEdit(input)
	if err != nil || got.SourceAccountID != strings.ToLower(input.SourceAccountID) || got.CategoryID != strings.ToLower(input.CategoryID) || got.Note != "Café" || note.Value() != "Café" || got.OccurredAt != time.Date(2026, 9, 28, 12, 0, 0, 123456789, time.UTC) || got.Version != input.Version {
		t.Fatalf("normalized=%#v note=%#v err=%v", got, note, err)
	}
}

func TestTransactionEditPreservesValidationPrecedenceBeforePorts(t *testing.T) {
	for _, tc := range []struct {
		name, owner, id string
		ownerError      bool
	}{
		{"owner before ID and fields", "bad", "bad", true},
		{"ID before fields", incomeOwner, "bad", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s, _, now := newEditStub(t)
			_, err := NewTransactionEditService(s, s, func() time.Time { return now }).UpdateTransaction(context.Background(), tc.owner, tc.id, UpdateTransactionInput{})
			if tc.ownerError {
				var validation *ValidationError
				if !errors.As(err, &validation) || !reflect.DeepEqual(validation.FieldErrors, map[string][]string{"userId": {"invalid"}}) {
					t.Fatalf("owner precedence=%v", err)
				}
			} else if !errors.Is(err, ErrTransactionNotFound) {
				t.Fatalf("ID precedence=%v", err)
			}
			if len(s.calls) != 0 || s.committed {
				t.Fatalf("invalid input reached ports: %v", s.calls)
			}
		})
	}
}

func TestEditMissingOldOnlyReferenceDoesNotBlameNewTarget(t *testing.T) {
	for _, fail := range []string{"missing-account:" + incomeAccount, "missing-category:" + incomeCategory} {
		s, input, now := newEditStub(t)
		s.fail = fail
		_, err := NewTransactionEditService(s, s, func() time.Time { return now }).UpdateTransaction(context.Background(), incomeOwner, incomeID, input)
		var validation *ValidationError
		if err == nil || errors.As(err, &validation) || s.saved.ID() != "" || s.committed {
			t.Fatalf("old-only lookup=%s err=%v saved=%#v", fail, err, s.saved)
		}
	}
}
