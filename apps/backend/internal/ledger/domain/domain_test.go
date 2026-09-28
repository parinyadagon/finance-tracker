package domain

import (
	"errors"
	"math"
	"strings"
	"testing"
	"time"
)

func TestIdentifiersAndVersion(t *testing.T) {
	for name, create := range map[string]func(string) error{
		"user":        func(raw string) error { _, err := NewUserID(raw); return err },
		"account":     func(raw string) error { _, err := NewAccountID(raw); return err },
		"category":    func(raw string) error { _, err := NewCategoryID(raw); return err },
		"transaction": func(raw string) error { _, err := NewTransactionID(raw); return err },
	} {
		t.Run(name, func(t *testing.T) {
			if err := create("identifier"); err != nil {
				t.Fatal(err)
			}
			for _, invalid := range []string{"", " identifier", "identifier "} {
				if err := create(invalid); !errors.Is(err, ErrInvalidID) {
					t.Fatalf("invalid identifier %q error = %v", invalid, err)
				}
			}
		})
	}
	if version, err := NewVersion(1); err != nil || version != InitialVersion {
		t.Fatalf("initial version = %d, %v", version, err)
	}
	if _, err := NewVersion(0); !errors.Is(err, ErrInvalidVersion) {
		t.Fatalf("zero version error = %v", err)
	}
}

func TestAccountAndCategoryTypes(t *testing.T) {
	for _, value := range []AccountType{AccountTypeCash, AccountTypeBank, AccountTypeEWallet} {
		if parsed, err := ParseAccountType(string(value)); err != nil || parsed != value {
			t.Fatalf("account type %q = %q, %v", value, parsed, err)
		}
	}
	if _, err := ParseAccountType("credit_card"); !errors.Is(err, ErrInvalidAccountType) {
		t.Fatalf("invalid account type error = %v", err)
	}
	for _, value := range []CategoryType{CategoryTypeIncome, CategoryTypeExpense} {
		if parsed, err := ParseCategoryType(string(value)); err != nil || parsed != value {
			t.Fatalf("category type %q = %q, %v", value, parsed, err)
		}
	}
	if _, err := ParseCategoryType("transfer"); !errors.Is(err, ErrInvalidCategoryType) {
		t.Fatalf("invalid category type error = %v", err)
	}
}

func TestNamesNormalizeUnicodeAndBuildComparisonKeys(t *testing.T) {
	account, err := NewAccountName("  บัญชี Use\u0301r  ")
	if err != nil {
		t.Fatal(err)
	}
	if account.Value() != "บัญชี Usér" || account.ComparisonKey() != "บัญชี usér" {
		t.Fatalf("account name = %q/%q", account.Value(), account.ComparisonKey())
	}
	first, err := NewCategoryName("Straße")
	if err != nil {
		t.Fatal(err)
	}
	second, err := NewCategoryName("STRASSE")
	if err != nil {
		t.Fatal(err)
	}
	if first.ComparisonKey() != second.ComparisonKey() {
		t.Fatalf("case-folded keys differ: %q/%q", first.ComparisonKey(), second.ComparisonKey())
	}
}

func TestNameValidationUsesUnicodeCodePoints(t *testing.T) {
	if _, err := NewAccountName(strings.Repeat("ก", 80)); err != nil {
		t.Fatalf("80-code-point account name: %v", err)
	}
	if _, err := NewAccountName(strings.Repeat("ก", 81)); !errors.Is(err, ErrInvalidAccountName) {
		t.Fatalf("81-code-point account name error = %v", err)
	}
	if _, err := NewCategoryName(strings.Repeat("🔐", 50)); err != nil {
		t.Fatalf("50-code-point category name: %v", err)
	}
	if _, err := NewCategoryName(strings.Repeat("🔐", 51)); !errors.Is(err, ErrInvalidCategoryName) {
		t.Fatalf("51-code-point category name error = %v", err)
	}
	for _, raw := range []string{"", " \t\n", "\x00", "เงิน\x00สด", string([]byte{0xff, 0xfe})} {
		if _, err := NewAccountName(raw); !errors.Is(err, ErrInvalidAccountName) {
			t.Fatalf("invalid account name %q error = %v", raw, err)
		}
		if _, err := NewCategoryName(raw); !errors.Is(err, ErrInvalidCategoryName) {
			t.Fatalf("invalid category name %q error = %v", raw, err)
		}
	}
}

func TestLocalDateValidatesCalendarDates(t *testing.T) {
	date, err := NewLocalDate(2024, time.February, 29)
	if err != nil || date.String() != "2024-02-29" {
		t.Fatalf("leap date = %q, %v", date.String(), err)
	}
	for _, input := range []struct {
		year  int
		month time.Month
		day   int
	}{{0, time.January, 1}, {10000, time.January, 1}, {2025, time.February, 29}, {2025, 13, 1}, {2025, time.January, 0}} {
		if _, err := NewLocalDate(input.year, input.month, input.day); !errors.Is(err, ErrInvalidTrackingStartDate) {
			t.Fatalf("invalid date %#v error = %v", input, err)
		}
	}
}

func TestFinancialAccountSupportsSignedOpeningBalance(t *testing.T) {
	ownerID, _ := NewUserID("owner-id")
	accountID, _ := NewAccountID("account-id")
	name, _ := NewAccountName("เงินสด")
	date, _ := NewLocalDate(2026, time.September, 21)

	for _, value := range []int64{math.MinInt64, -5000, 0, 5000, math.MaxInt64} {
		account, err := NewFinancialAccount(
			accountID, ownerID, name, AccountTypeCash,
			NewOpeningBalanceMinor(value), date,
		)
		if err != nil {
			t.Fatalf("opening balance %d: %v", value, err)
		}
		if int64(account.OpeningBalanceMinor()) != value || account.Version() != InitialVersion || !account.IsActive() {
			t.Fatalf("unexpected account state for %d", value)
		}
	}
	if _, err := NewFinancialAccount("", ownerID, name, AccountTypeCash, 0, date); !errors.Is(err, ErrInvalidFinancialAccount) {
		t.Fatalf("invalid aggregate error = %v", err)
	}
}

func TestCategoryRequiresPersistenceValuesAndPreservesLifecycleState(t *testing.T) {
	ownerID, _ := NewUserID("owner-id")
	categoryID, _ := NewCategoryID("category-id")
	name, _ := NewCategoryName("อื่น ๆ")
	color, err := NewCategoryColor("#737373")
	if err != nil {
		t.Fatal(err)
	}
	icon, err := NewCategoryIcon("circle")
	if err != nil {
		t.Fatal(err)
	}
	usedAt := time.Now().UTC()
	archivedAt := usedAt.Add(time.Hour)
	category, err := ReconstituteCategory(
		categoryID, ownerID, CategoryTypeExpense, name, color, icon, true,
		&usedAt, &archivedAt, 2,
	)
	if err != nil {
		t.Fatal(err)
	}
	if category.IsActive() || !category.HasBeenUsed() || !category.IsSystemDefault() || category.Version() != 2 {
		t.Fatal("reconstituted category lost lifecycle state")
	}
	for _, invalid := range []string{"", " #737373", "circle "} {
		if _, err := NewCategoryColor(invalid); !errors.Is(err, ErrInvalidCategoryColor) {
			t.Fatalf("invalid color %q error = %v", invalid, err)
		}
		if _, err := NewCategoryIcon(invalid); !errors.Is(err, ErrInvalidCategoryIcon) {
			t.Fatalf("invalid icon %q error = %v", invalid, err)
		}
	}
	if _, err := ReconstituteCategory(
		categoryID, ownerID, CategoryTypeExpense, name,
		CategoryColor(" padded"), icon, false, nil, nil, InitialVersion,
	); !errors.Is(err, ErrInvalidCategory) {
		t.Fatalf("forged invalid persistence value error = %v", err)
	}
}
