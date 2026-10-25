package domain

import (
	"math"
	"time"
)

type FinancialAccount struct {
	id                  AccountID
	ownerID             UserID
	name                AccountName
	accountType         AccountType
	openingBalanceMinor OpeningBalanceMinor
	trackingStartDate   LocalDate
	firstUsedAt         *time.Time
	archivedAt          *time.Time
	version             Version
}

func NewFinancialAccount(
	id AccountID,
	ownerID UserID,
	name AccountName,
	accountType AccountType,
	openingBalanceMinor OpeningBalanceMinor,
	trackingStartDate LocalDate,
) (FinancialAccount, error) {
	return ReconstituteFinancialAccount(
		id, ownerID, name, accountType, openingBalanceMinor, trackingStartDate,
		nil, nil, InitialVersion,
	)
}

func ReconstituteFinancialAccount(
	id AccountID,
	ownerID UserID,
	name AccountName,
	accountType AccountType,
	openingBalanceMinor OpeningBalanceMinor,
	trackingStartDate LocalDate,
	firstUsedAt *time.Time,
	archivedAt *time.Time,
	version Version,
) (FinancialAccount, error) {
	if !validID(string(id)) || !validID(string(ownerID)) || !name.Valid() ||
		!accountType.Valid() || !trackingStartDate.Valid() || !version.Valid() {
		return FinancialAccount{}, ErrInvalidFinancialAccount
	}
	return FinancialAccount{
		id:                  id,
		ownerID:             ownerID,
		name:                name,
		accountType:         accountType,
		openingBalanceMinor: openingBalanceMinor,
		trackingStartDate:   trackingStartDate,
		firstUsedAt:         cloneTime(firstUsedAt),
		archivedAt:          cloneTime(archivedAt),
		version:             version,
	}, nil
}

func (a FinancialAccount) ID() AccountID                            { return a.id }
func (a FinancialAccount) OwnerID() UserID                          { return a.ownerID }
func (a FinancialAccount) Name() AccountName                        { return a.name }
func (a FinancialAccount) Type() AccountType                        { return a.accountType }
func (a FinancialAccount) OpeningBalanceMinor() OpeningBalanceMinor { return a.openingBalanceMinor }
func (a FinancialAccount) TrackingStartDate() LocalDate             { return a.trackingStartDate }
func (a FinancialAccount) Version() Version                         { return a.version }
func (a FinancialAccount) IsActive() bool                           { return a.archivedAt == nil }
func (a FinancialAccount) HasBeenUsed() bool                        { return a.firstUsedAt != nil }
func (a FinancialAccount) ArchivedAt() *time.Time                   { return cloneTime(a.archivedAt) }

func (a FinancialAccount) CheckVersion(expected Version) error {
	if !expected.Valid() || a.version != expected {
		return ErrAccountVersionConflict
	}
	return nil
}

func (a FinancialAccount) Archive(expected Version, at time.Time) (FinancialAccount, error) {
	if err := a.CheckVersion(expected); err != nil {
		return FinancialAccount{}, err
	}
	if !a.IsActive() {
		return a, nil
	}
	if at.IsZero() || a.version == math.MaxInt32 {
		return FinancialAccount{}, ErrInvalidVersion
	}
	a.archivedAt = cloneTime(&at)
	a.version++
	return a, nil
}

func (a FinancialAccount) Unarchive(expected Version) (FinancialAccount, error) {
	if err := a.CheckVersion(expected); err != nil {
		return FinancialAccount{}, err
	}
	if a.IsActive() {
		return a, nil
	}
	if a.version == math.MaxInt32 {
		return FinancialAccount{}, ErrInvalidVersion
	}
	a.archivedAt = nil
	a.version++
	return a, nil
}

func (a FinancialAccount) EditArchivedMetadata(expected Version, name AccountName, kind AccountType) (FinancialAccount, error) {
	if err := a.CheckVersion(expected); err != nil {
		return FinancialAccount{}, err
	}
	if a.IsActive() || !name.Valid() || !kind.Valid() {
		return FinancialAccount{}, ErrInvalidFinancialAccount
	}
	if a.version == math.MaxInt32 {
		return FinancialAccount{}, ErrInvalidVersion
	}
	a.name, a.accountType = name, kind
	a.version++
	return a, nil
}

func (a FinancialAccount) CheckDeletion(expected Version) error {
	if err := a.CheckVersion(expected); err != nil {
		return err
	}
	if a.HasBeenUsed() {
		return ErrAccountHasBeenUsed
	}
	return nil
}

func (a FinancialAccount) Edit(
	expected Version,
	name AccountName,
	accountType AccountType,
	openingBalanceMinor OpeningBalanceMinor,
	trackingStartDate LocalDate,
) (FinancialAccount, error) {
	if !a.IsActive() || !name.Valid() || !accountType.Valid() || !trackingStartDate.Valid() {
		return FinancialAccount{}, ErrInvalidFinancialAccount
	}
	if !expected.Valid() || a.version != expected {
		return FinancialAccount{}, ErrAccountVersionConflict
	}
	if a.HasBeenUsed() && (a.openingBalanceMinor != openingBalanceMinor || a.trackingStartDate != trackingStartDate) {
		return FinancialAccount{}, ErrOpeningBalanceLocked
	}
	if a.version == math.MaxInt32 {
		return FinancialAccount{}, ErrInvalidVersion
	}
	a.name = name
	a.accountType = accountType
	a.openingBalanceMinor = openingBalanceMinor
	a.trackingStartDate = trackingStartDate
	a.version++
	return a, nil
}

func cloneTime(value *time.Time) *time.Time {
	if value == nil {
		return nil
	}
	copy := *value
	return &copy
}
