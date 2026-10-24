package application

import (
	"testing"
	"time"
)

func TestTransactionReferenceSnapshotPreservesSelectiveComparison(t *testing.T) {
	base := TransactionDetailResult{TransactionResult: TransactionResult{
		ID: "transaction", Type: "income", Version: 1, AmountMinor: 100,
		DestinationAccountID: editPtr("destination"), CategoryID: editPtr("category"), Note: editPtr("note"),
		OccurredAt: time.Date(2026, 9, 28, 12, 0, 0, 0, time.UTC),
	}}
	for _, tc := range []struct {
		name string
		edit func(*TransactionDetailResult)
		same bool
	}{
		{"unchanged", func(*TransactionDetailResult) {}, true},
		{"type", func(v *TransactionDetailResult) { v.Type = "expense" }, false},
		{"version", func(v *TransactionDetailResult) { v.Version++ }, false},
		{"source", func(v *TransactionDetailResult) { v.SourceAccountID = editPtr("source") }, false},
		{"destination", func(v *TransactionDetailResult) { v.DestinationAccountID = editPtr("other") }, false},
		{"category", func(v *TransactionDetailResult) { v.CategoryID = editPtr("other") }, false},
		{"nil and empty reference", func(v *TransactionDetailResult) { v.SourceAccountID = editPtr("") }, true},
		{"ID", func(v *TransactionDetailResult) { v.ID = "other" }, true},
		{"amount", func(v *TransactionDetailResult) { v.AmountMinor++ }, true},
		{"note", func(v *TransactionDetailResult) { v.Note = editPtr("other") }, true},
		{"occurred time", func(v *TransactionDetailResult) { v.OccurredAt = v.OccurredAt.Add(time.Hour) }, true},
		{"names", func(v *TransactionDetailResult) { v.DestinationAccountName = editPtr("other") }, true},
		{"archive flags", func(v *TransactionDetailResult) {
			v.SourceAccountArchived, v.DestinationAccountArchived, v.CategoryArchived = true, true, true
		}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			changed := base
			tc.edit(&changed)
			if got := sameTransactionReferenceSnapshot(base, changed); got != tc.same {
				t.Fatalf("same=%v want=%v", got, tc.same)
			}
		})
	}
}

func TestSnapshotStringPreservesNilAndEmptyValues(t *testing.T) {
	for _, tc := range []struct {
		input *string
		want  string
	}{{nil, ""}, {editPtr(""), ""}, {editPtr(" note "), " note "}} {
		if got := stringValueOrEmpty(tc.input); got != tc.want {
			t.Fatalf("value=%q want=%q", got, tc.want)
		}
	}
}
