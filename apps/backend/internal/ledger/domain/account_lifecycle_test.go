package domain_test

import (
	"errors"
	"math"
	"testing"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

func TestAccountLifecyclePreservesFinancialStateAndVersionedIntent(t *testing.T) {
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, time.September, 1)
	used := time.Date(2026, 9, 2, 0, 0, 0, 0, time.UTC)
	account, err := domain.ReconstituteFinancialAccount("10000000-0000-0000-0000-000000000001", "20000000-0000-0000-0000-000000000001", name, "cash", domain.NewOpeningBalanceMinor(-125), date, &used, nil, 1)
	if err != nil {
		t.Fatal(err)
	}
	archived, err := account.Archive(1, used.Add(time.Hour))
	if err != nil || archived.IsActive() || archived.Version() != 2 || archived.OpeningBalanceMinor() != -125 || archived.TrackingStartDate() != date || !archived.HasBeenUsed() {
		t.Fatalf("archive %#v %v", archived, err)
	}
	if _, err := archived.Archive(1, used); !errors.Is(err, domain.ErrAccountVersionConflict) {
		t.Fatalf("stale desired state %v", err)
	}
	repeated, err := archived.Archive(2, used)
	if err != nil || repeated.Version() != 2 || !repeated.ArchivedAt().Equal(*archived.ArchivedAt()) {
		t.Fatalf("repeat %#v %v", repeated, err)
	}
	alias, _ := domain.NewAccountName("Bank")
	edited, err := archived.EditArchivedMetadata(2, alias, "bank")
	if err != nil || edited.Version() != 3 || edited.IsActive() || edited.Name() != alias || edited.Type() != "bank" || edited.OpeningBalanceMinor() != -125 || !edited.HasBeenUsed() {
		t.Fatalf("metadata %#v %v", edited, err)
	}
	active, err := edited.Unarchive(3)
	if err != nil || !active.IsActive() || active.Version() != 4 || !active.HasBeenUsed() {
		t.Fatalf("unarchive %#v %v", active, err)
	}
	if err := active.CheckDeletion(4); !errors.Is(err, domain.ErrAccountHasBeenUsed) {
		t.Fatalf("used deletion %v", err)
	}
	if _, err := active.Edit(4, alias, "bank", 0, date); !errors.Is(err, domain.ErrOpeningBalanceLocked) {
		t.Fatalf("financial guard %v", err)
	}
	virgin, _ := domain.NewFinancialAccount(account.ID(), account.OwnerID(), name, "cash", 0, date)
	if err := virgin.CheckDeletion(1); err != nil {
		t.Fatal(err)
	}
}

func TestAccountLifecycleOverflowAndNoOp(t *testing.T) {
	name, _ := domain.NewAccountName("Cash")
	date, _ := domain.NewLocalDate(2026, time.September, 1)
	stamp := time.Now().UTC()
	for _, archivedAt := range []*time.Time{nil, &stamp} {
		a, _ := domain.ReconstituteFinancialAccount("10000000-0000-0000-0000-000000000001", "20000000-0000-0000-0000-000000000001", name, "cash", 0, date, nil, archivedAt, math.MaxInt32)
		if a.IsActive() {
			if result, err := a.Unarchive(math.MaxInt32); err != nil || result.Version() != math.MaxInt32 {
				t.Fatalf("active noop %v", err)
			}
			if _, err := a.Archive(math.MaxInt32, stamp); !errors.Is(err, domain.ErrInvalidVersion) {
				t.Fatalf("overflow %v", err)
			}
		} else {
			if result, err := a.Archive(math.MaxInt32, stamp); err != nil || result.Version() != math.MaxInt32 {
				t.Fatalf("archived noop %v", err)
			}
			if _, err := a.Unarchive(math.MaxInt32); !errors.Is(err, domain.ErrInvalidVersion) {
				t.Fatalf("overflow %v", err)
			}
		}
	}
}
