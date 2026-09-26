package domain

import (
	"errors"
	"testing"
	"time"
)

func TestFinancialAccountEditIncrementsVersion(t *testing.T) {
	name, _ := NewAccountName("Cash")
	date, _ := NewLocalDate(2026, time.September, 21)
	account, err := NewFinancialAccount("account-1", "owner-1", name, AccountTypeCash, 0, date)
	if err != nil {
		t.Fatal(err)
	}
	newName, _ := NewAccountName(" Savings ")
	newDate, _ := NewLocalDate(2026, time.September, 22)
	updated, err := account.Edit(InitialVersion, newName, AccountTypeBank, -125075, newDate)
	if err != nil {
		t.Fatal(err)
	}
	if updated.ID() != account.ID() || updated.OwnerID() != account.OwnerID() ||
		updated.Name().Value() != "Savings" || updated.Type() != AccountTypeBank ||
		updated.OpeningBalanceMinor() != -125075 || updated.TrackingStartDate() != newDate ||
		updated.Version() != 2 || account.Version() != 1 {
		t.Fatalf("edited account = %#v, original = %#v", updated, account)
	}
}

func TestFinancialAccountEditRejectsStaleVersion(t *testing.T) {
	name, _ := NewAccountName("Cash")
	date, _ := NewLocalDate(2026, time.September, 21)
	account, _ := ReconstituteFinancialAccount("account-1", "owner-1", name, AccountTypeCash, 0, date, nil, nil, 2)
	updated, err := account.Edit(1, name, AccountTypeBank, 100, date)
	if !errors.Is(err, ErrAccountVersionConflict) || updated.Version() != 0 || account.Version() != 2 {
		t.Fatalf("stale edit = %#v, %v; original = %#v", updated, err, account)
	}
}

func TestFinancialAccountEditLocksUsedOpeningFields(t *testing.T) {
	name, _ := NewAccountName("Cash")
	date, _ := NewLocalDate(2026, time.September, 21)
	usedAt := time.Now()
	account, _ := ReconstituteFinancialAccount("account-1", "owner-1", name, AccountTypeCash, 0, date, &usedAt, nil, 2)
	newDate, _ := NewLocalDate(2026, time.September, 22)
	for _, edit := range []struct {
		balance OpeningBalanceMinor
		date    LocalDate
	}{{100, date}, {0, newDate}} {
		updated, err := account.Edit(2, name, AccountTypeBank, edit.balance, edit.date)
		if !errors.Is(err, ErrOpeningBalanceLocked) || updated.Version() != 0 || account.Version() != 2 {
			t.Fatalf("used edit = %#v, %v; original = %#v", updated, err, account)
		}
	}
	newName, _ := NewAccountName("Savings")
	updated, err := account.Edit(2, newName, AccountTypeBank, 0, date)
	if err != nil || updated.Version() != 3 || updated.Name().Value() != "Savings" || updated.Type() != AccountTypeBank {
		t.Fatalf("allowed used edit = %#v, %v", updated, err)
	}
}
