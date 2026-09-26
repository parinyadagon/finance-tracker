package domain

import (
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
	t.Skip("next TDG cycle")
}

func TestFinancialAccountEditLocksUsedOpeningFields(t *testing.T) {
	t.Skip("next TDG cycle")
}
