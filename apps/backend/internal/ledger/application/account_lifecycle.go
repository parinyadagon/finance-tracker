package application

import (
	"context"
	"errors"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type ManagedAccount struct {
	AccountResult
	Archived bool
}

type ManagedAccountSnapshot struct {
	AsOf    time.Time
	Account ManagedAccount
}

type ManagedAccountsSnapshot struct {
	AsOf     time.Time
	Accounts []ManagedAccount
}

type ManagedAccountConflictError struct {
	Reason  string
	Current ManagedAccountSnapshot
}

func (e *ManagedAccountConflictError) Error() string { return "account lifecycle conflict" }

type AccountLifecycleTransaction interface {
	LockOwner(context.Context, domain.UserID) error
	LockLifecycleAccounts(context.Context, domain.UserID, domain.AccountID) error
	LockEditAccount(context.Context, domain.UserID, domain.AccountID) (domain.FinancialAccount, error)
	DecisionTime(context.Context) (time.Time, error)
	ReadManagedAccount(context.Context, domain.UserID, domain.AccountID, time.Time) (ManagedAccountSnapshot, error)
	CountActiveAccounts(context.Context, domain.UserID) (int, error)
	HasAccountReferences(context.Context, domain.UserID, domain.AccountID) (bool, error)
	SaveAccountLifecycle(context.Context, domain.FinancialAccount) error
	DeleteAccount(context.Context, domain.UserID, domain.AccountID) error
}

type AccountLifecycleStore interface {
	WithinAccountLifecycle(context.Context, func(AccountLifecycleTransaction) error) error
	ListManagedAccounts(context.Context, domain.UserID) (ManagedAccountsSnapshot, error)
}

type AccountLifecycleService struct{ store AccountLifecycleStore }

func NewAccountLifecycleService(store AccountLifecycleStore) *AccountLifecycleService {
	return &AccountLifecycleService{store: store}
}

func (s *AccountLifecycleService) ListManagedAccounts(ctx context.Context, user string) (ManagedAccountsSnapshot, error) {
	owner, err := validatedOwnerID(user)
	if err != nil {
		return ManagedAccountsSnapshot{}, err
	}
	return s.store.ListManagedAccounts(ctx, owner)
}

type lifecycleCommand uint8

const (
	archiveAccount lifecycleCommand = iota
	unarchiveAccount
	deleteAccount
	editArchivedAccount
)

func (s *AccountLifecycleService) ArchiveAccount(ctx context.Context, user, id string, version int32, acknowledgedBalance int64) (ManagedAccountSnapshot, error) {
	return s.change(ctx, user, id, version, archiveAccount, acknowledgedBalance, "", "")
}

func (s *AccountLifecycleService) UnarchiveAccount(ctx context.Context, user, id string, version int32) (ManagedAccountSnapshot, error) {
	return s.change(ctx, user, id, version, unarchiveAccount, 0, "", "")
}

func (s *AccountLifecycleService) DeleteAccount(ctx context.Context, user, id string, version int32) error {
	_, err := s.change(ctx, user, id, version, deleteAccount, 0, "", "")
	return err
}

func (s *AccountLifecycleService) EditArchivedMetadata(ctx context.Context, user, id string, version int32, name, kind string) (ManagedAccountSnapshot, error) {
	return s.change(ctx, user, id, version, editArchivedAccount, 0, name, kind)
}

func (s *AccountLifecycleService) change(ctx context.Context, user, rawID string, rawVersion int32, command lifecycleCommand, acknowledgedBalance int64, rawName, rawKind string) (ManagedAccountSnapshot, error) {
	owner, err := validatedOwnerID(user)
	if err != nil {
		return ManagedAccountSnapshot{}, err
	}
	id, err := domain.NewAccountID(rawID)
	if err != nil {
		return ManagedAccountSnapshot{}, ErrAccountNotFound
	}
	version, err := domain.NewVersion(rawVersion)
	if err != nil {
		return ManagedAccountSnapshot{}, lifecycleValidation("version", "invalid")
	}
	var name domain.AccountName
	var kind domain.AccountType
	if command == editArchivedAccount {
		name, err = domain.NewAccountName(rawName)
		if err != nil {
			return ManagedAccountSnapshot{}, lifecycleValidation("name", "invalid")
		}
		kind, err = domain.ParseAccountType(rawKind)
		if err != nil {
			return ManagedAccountSnapshot{}, lifecycleValidation("accountType", "invalid")
		}
	}
	var result ManagedAccountSnapshot
	err = s.store.WithinAccountLifecycle(ctx, func(tx AccountLifecycleTransaction) error {
		if command != editArchivedAccount {
			if err := tx.LockOwner(ctx, owner); err != nil {
				return err
			}
			if err := tx.LockLifecycleAccounts(ctx, owner, id); err != nil {
				return err
			}
		}
		current, err := tx.LockEditAccount(ctx, owner, id)
		if err != nil {
			return err
		}
		asOf, err := tx.DecisionTime(ctx)
		if err != nil {
			return err
		}
		result, err = tx.ReadManagedAccount(ctx, owner, id, asOf)
		if err != nil {
			return err
		}
		if err := current.CheckVersion(version); err != nil {
			return &ManagedAccountConflictError{Reason: "version_changed", Current: result}
		}
		if command == archiveAccount && !current.IsActive() || command == unarchiveAccount && current.IsActive() {
			return nil
		}
		if command == editArchivedAccount && current.IsActive() {
			return ErrAccountNotFound
		}
		if command == archiveAccount && result.Account.BalanceMinor != acknowledgedBalance {
			return &ManagedAccountConflictError{Reason: "balance_changed", Current: result}
		}
		if (command == archiveAccount || command == deleteAccount) && current.IsActive() {
			count, err := tx.CountActiveAccounts(ctx, owner)
			if err != nil {
				return err
			}
			if count <= 1 {
				return lifecycleValidation("accountId", "last_active")
			}
		}
		if command == deleteAccount {
			if err := current.CheckDeletion(version); err != nil {
				return lifecycleValidation("accountId", "used")
			}
			used, err := tx.HasAccountReferences(ctx, owner, id)
			if err != nil {
				return err
			}
			if used {
				return lifecycleValidation("accountId", "used")
			}
			return tx.DeleteAccount(ctx, owner, id)
		}
		var updated domain.FinancialAccount
		switch command {
		case archiveAccount:
			updated, err = current.Archive(version, asOf)
		case unarchiveAccount:
			updated, err = current.Unarchive(version)
		case editArchivedAccount:
			updated, err = current.EditArchivedMetadata(version, name, kind)
		}
		if errors.Is(err, domain.ErrInvalidVersion) {
			return lifecycleValidation("version", "invalid")
		}
		if err != nil {
			return err
		}
		if err := tx.SaveAccountLifecycle(ctx, updated); err != nil {
			return err
		}
		result, err = tx.ReadManagedAccount(ctx, owner, id, asOf)
		return err
	})
	if err != nil {
		return ManagedAccountSnapshot{}, err
	}
	return result, nil
}

func lifecycleValidation(field, code string) error {
	return &ValidationError{FieldErrors: map[string][]string{field: {code}}}
}
