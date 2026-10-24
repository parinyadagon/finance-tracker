package domain

import (
	"math"
	"strings"
	"testing"
	"time"
)

func TestReconciliationDifferenceExactSignedRange(t *testing.T) {
	for _, test := range []struct {
		actual, calculated int64
		valid              bool
		delta              int64
	}{
		{980000, 1000000, true, -20000}, {1020000, 1000000, true, 20000}, {0, 0, true, 0},
		{-100, 0, true, -100}, {math.MinInt64, math.MinInt64, true, 0}, {math.MaxInt64, math.MaxInt64, true, 0},
		{math.MinInt64, math.MinInt64 + 1, true, -1}, {math.MaxInt64, math.MaxInt64 - 1, true, 1},
		{int64(MaxAmountMinor), 0, true, int64(MaxAmountMinor)}, {-int64(MaxAmountMinor), 0, true, -int64(MaxAmountMinor)},
		{int64(MaxAmountMinor) + 1, 0, false, 0}, {math.MaxInt64, math.MinInt64, false, 0}, {math.MinInt64, math.MaxInt64, false, 0},
	} {
		delta, err := CalculateReconciliationDifference(BalanceMinor(test.actual), BalanceMinor(test.calculated))
		if (err == nil) != test.valid || (err == nil && delta.Value() != test.delta) {
			t.Fatalf("%+v delta=%d err=%v", test, delta.Value(), err)
		}
	}
}

func TestAdjustmentReasonNormalizationAndLength(t *testing.T) {
	for _, raw := range []string{"", " \n\t", strings.Repeat("ก", 501), "bad\x00", string([]byte{255})} {
		if _, err := NewAdjustmentReason(raw); err == nil {
			t.Fatalf("invalid reason accepted")
		}
	}
	for _, raw := range []string{strings.Repeat("ก", 500), " Cafe\u0301 "} {
		reason, err := NewAdjustmentReason(raw)
		if err != nil || reason.Value() == "" {
			t.Fatalf("valid reason rejected %v", err)
		}
	}
	reason, _ := NewAdjustmentReason(" Cafe\u0301 ")
	if reason.Value() != "Café" {
		t.Fatal("reason is not normalized")
	}
}

func TestAdjustmentCreationAndReasonOnlyEdit(t *testing.T) {
	owner := UserID("00000000-0000-0000-0000-000000000001")
	id := TransactionID("30000000-0000-0000-0000-000000000001")
	name, _ := NewAccountName("Cash")
	date, _ := NewLocalDate(2026, 9, 28)
	account, err := NewFinancialAccount("10000000-0000-0000-0000-000000000001", owner, name, AccountTypeCash, 0, date)
	if err != nil {
		t.Fatal(err)
	}
	reason, _ := NewAdjustmentReason("counted")
	now := time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC)
	for _, sign := range []int64{-20000, 20000} {
		delta, _ := CalculateReconciliationDifference(BalanceMinor(sign), 0)
		row, err := NewAdjustmentTransaction(id, owner, account, delta, reason, now, now)
		if err != nil {
			t.Fatal(err)
		}
		if row.Type() != TransactionTypeAdjustment || row.AmountMinor() != 20000 || row.CategoryID() != "" || row.Version() != 1 || (row.SourceAccountID() != "") != (sign < 0) || (row.DestinationAccountID() != "") != (sign > 0) {
			t.Fatal("wrong adjustment shape")
		}
		newReason, _ := NewAdjustmentReason("updated")
		updated, err := row.EditAdjustmentReason(1, newReason)
		if err != nil || updated.Version() != 2 || updated.Note().Value() != "updated" {
			t.Fatalf("edit %v", err)
		}
		updated.note, updated.version = row.note, row.version
		if updated != row {
			t.Fatal("reason edit changed financial data")
		}
		if _, err := row.EditAdjustmentReason(2, newReason); err != ErrTransactionVersionConflict {
			t.Fatal("stale edit accepted")
		}
		if _, err := ReconstituteTransaction(row.id, owner, row.Type(), row.amountMinor, row.sourceAccountID, row.destinationAccountID, "", row.note, now, 1); err != nil {
			t.Fatal(err)
		}
		if _, err := row.Edit(1, IncomeReferences(account, Category{}), 20000, row.note, now, now); err != ErrInvalidTransactionType {
			t.Fatal("generic edit accepted adjustment")
		}
	}
	if _, err := NewAdjustmentTransaction(id, owner, account, ReconciliationDifference{}, reason, now, now); err == nil {
		t.Fatal("zero transaction accepted")
	}
	start := time.Date(2026, 9, 27, 17, 0, 0, 0, time.UTC)
	for _, instant := range []time.Time{start, now.Add(5 * time.Minute)} {
		if err := ValidateReconciliation(owner, account, instant, now); err != nil {
			t.Fatal(err)
		}
	}
	for _, instant := range []time.Time{start.Add(-time.Nanosecond), now.Add(5*time.Minute + time.Nanosecond)} {
		if err := ValidateReconciliation(owner, account, instant, now); err != ErrInvalidOccurredAt {
			t.Fatal("invalid occurrence accepted")
		}
	}
	archived := now
	account, _ = ReconstituteFinancialAccount(account.ID(), owner, name, AccountTypeCash, 0, date, nil, &archived, 1)
	if err := ValidateReconciliation(owner, account, now, now); err != ErrInvalidReconciliationReference {
		t.Fatal("archive accepted on no-op validation")
	}
}
