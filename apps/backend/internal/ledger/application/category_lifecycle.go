package application

import (
	"context"
	"errors"
	"sort"
	"time"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type ManagedCategory struct {
	ID            string
	Type          string
	Name          string
	Color         string
	Icon          string
	Version       int32
	Archived      bool
	SystemDefault bool
	HasBeenUsed   bool
}

func ManagedCategoryFrom(c domain.Category) ManagedCategory {
	return ManagedCategory{ID: string(c.ID()), Type: string(c.Type()), Name: c.Name().Value(), Color: string(c.Color()), Icon: string(c.Icon()), Version: int32(c.Version()), Archived: !c.IsActive(), SystemDefault: c.IsSystemDefault(), HasBeenUsed: c.HasBeenUsed()}
}

type ManagedCategoryConflictError struct{ Current ManagedCategory }

func (e *ManagedCategoryConflictError) Error() string { return "category lifecycle conflict" }

var ErrCategoryNameConflict = errors.New("category name conflict")

type CategoryLifecycleTransaction interface {
	HasPreparedCategories(context.Context, domain.UserID) (bool, error)
	CategoryType(context.Context, domain.UserID, domain.CategoryID) (domain.CategoryType, error)
	LockCategoryNames(context.Context, domain.UserID, domain.CategoryType) error
	LockEditCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error)
	InsertCategory(context.Context, domain.UserID, domain.CategoryType, domain.CategoryMetadata) (domain.Category, error)
	SaveCategoryLifecycle(context.Context, domain.Category, domain.Version) error
	DeleteCategory(context.Context, domain.UserID, domain.CategoryID, domain.Version) error
	HasCategoryReferences(context.Context, domain.UserID, domain.CategoryID) (bool, error)
}
type CategoryLifecycleStore interface {
	WithinCategoryLifecycle(context.Context, func(CategoryLifecycleTransaction) error) error
	ListManagedCategories(context.Context, domain.UserID) ([]ManagedCategory, error)
	ReadManagedCategory(context.Context, domain.UserID, domain.CategoryID) (ManagedCategory, error)
}
type CategoryLifecycleService struct {
	store CategoryLifecycleStore
	now   func() time.Time
}

func NewCategoryLifecycleService(store CategoryLifecycleStore) *CategoryLifecycleService {
	return &CategoryLifecycleService{store: store, now: time.Now}
}

func SupportedCategoryColors() []string { return sortedCategoryAppearance(supportedCategoryColors) }
func SupportedCategoryIcons() []string  { return sortedCategoryAppearance(supportedCategoryIcons) }
func sortedCategoryAppearance(values map[string]struct{}) []string {
	result := make([]string, 0, len(values))
	for value := range values {
		result = append(result, value)
	}
	sort.Strings(result)
	return result
}
func categoryMetadata(name, color, icon string) (domain.CategoryMetadata, error) {
	parsed, err := domain.NewCategoryName(name)
	if err != nil {
		return domain.CategoryMetadata{}, lifecycleValidation("name", "invalid")
	}
	if _, ok := supportedCategoryColors[color]; !ok {
		return domain.CategoryMetadata{}, lifecycleValidation("color", "invalid")
	}
	if _, ok := supportedCategoryIcons[icon]; !ok {
		return domain.CategoryMetadata{}, lifecycleValidation("icon", "invalid")
	}
	return domain.CategoryMetadata{Name: parsed, Color: domain.CategoryColor(color), Icon: domain.CategoryIcon(icon)}, nil
}
func (s *CategoryLifecycleService) CreateCategory(ctx context.Context, user, kind, name, color, icon string) (ManagedCategory, error) {
	owner, err := validatedOwnerID(user)
	if err != nil {
		return ManagedCategory{}, err
	}
	categoryType, err := domain.ParseCategoryType(kind)
	if err != nil {
		return ManagedCategory{}, lifecycleValidation("type", "invalid")
	}
	metadata, err := categoryMetadata(name, color, icon)
	if err != nil {
		return ManagedCategory{}, err
	}
	var result ManagedCategory
	err = s.store.WithinCategoryLifecycle(ctx, func(tx CategoryLifecycleTransaction) error {
		if err := tx.LockCategoryNames(ctx, owner, categoryType); err != nil {
			return err
		}
		prepared, err := tx.HasPreparedCategories(ctx, owner)
		if err != nil {
			return err
		}
		if !prepared {
			return ErrOnboardingRequired
		}
		category, err := tx.InsertCategory(ctx, owner, categoryType, metadata)
		if err != nil {
			return err
		}
		result = ManagedCategoryFrom(category)
		return nil
	})
	if err != nil {
		return ManagedCategory{}, err
	}
	return result, nil
}
func (s *CategoryLifecycleService) ListManagedCategories(ctx context.Context, user string) ([]ManagedCategory, error) {
	owner, err := validatedOwnerID(user)
	if err != nil {
		return nil, err
	}
	return s.store.ListManagedCategories(ctx, owner)
}
func categoryTarget(user, rawID string) (domain.UserID, domain.CategoryID, error) {
	owner, err := validatedOwnerID(user)
	if err != nil {
		return "", "", err
	}
	id, err := domain.NewCategoryID(rawID)
	if err != nil {
		return "", "", ErrCategoryNotFound
	}
	return owner, id, nil
}
func (s *CategoryLifecycleService) ReadManagedCategory(ctx context.Context, user, id string) (ManagedCategory, error) {
	owner, target, err := categoryTarget(user, id)
	if err != nil {
		return ManagedCategory{}, err
	}
	return s.store.ReadManagedCategory(ctx, owner, target)
}
func (s *CategoryLifecycleService) EditCategory(ctx context.Context, user, id string, version int32, name, color, icon string) (ManagedCategory, error) {
	metadata, err := categoryMetadata(name, color, icon)
	if err != nil {
		return ManagedCategory{}, err
	}
	return s.mutateCategory(ctx, user, id, version, true, func(tx CategoryLifecycleTransaction, c domain.Category, v domain.Version) (domain.Category, error) {
		return c.EditMetadata(v, metadata)
	})
}
func (s *CategoryLifecycleService) ArchiveCategory(ctx context.Context, user, id string, version int32) (ManagedCategory, error) {
	return s.mutateCategory(ctx, user, id, version, false, func(tx CategoryLifecycleTransaction, c domain.Category, v domain.Version) (domain.Category, error) {
		return c.Archive(v, s.now().UTC())
	})
}
func (s *CategoryLifecycleService) UnarchiveCategory(ctx context.Context, user, id string, version int32) (ManagedCategory, error) {
	return s.mutateCategory(ctx, user, id, version, true, func(tx CategoryLifecycleTransaction, c domain.Category, v domain.Version) (domain.Category, error) {
		return c.Unarchive(v)
	})
}
func (s *CategoryLifecycleService) DeleteCategory(ctx context.Context, user, id string, version int32) error {
	_, err := s.mutateCategory(ctx, user, id, version, false, func(tx CategoryLifecycleTransaction, c domain.Category, v domain.Version) (domain.Category, error) {
		if err := c.CheckDeletion(v); err != nil {
			return domain.Category{}, err
		}
		used, err := tx.HasCategoryReferences(ctx, c.OwnerID(), c.ID())
		if err != nil {
			return domain.Category{}, err
		}
		if used {
			return domain.Category{}, domain.ErrCategoryHasBeenUsed
		}
		return c, tx.DeleteCategory(ctx, c.OwnerID(), c.ID(), v)
	})
	return err
}
func (s *CategoryLifecycleService) mutateCategory(ctx context.Context, user, rawID string, rawVersion int32, claimsName bool, change func(CategoryLifecycleTransaction, domain.Category, domain.Version) (domain.Category, error)) (ManagedCategory, error) {
	owner, id, err := categoryTarget(user, rawID)
	if err != nil {
		return ManagedCategory{}, err
	}
	version, err := domain.NewVersion(rawVersion)
	if err != nil {
		return ManagedCategory{}, lifecycleValidation("version", "invalid")
	}
	var result ManagedCategory
	err = s.store.WithinCategoryLifecycle(ctx, func(tx CategoryLifecycleTransaction) error {
		if claimsName {
			kind, err := tx.CategoryType(ctx, owner, id)
			if err != nil {
				return err
			}
			if err := tx.LockCategoryNames(ctx, owner, kind); err != nil {
				return err
			}
		}
		current, err := tx.LockEditCategory(ctx, owner, id)
		if err != nil {
			return err
		}
		if err := current.CheckVersion(version); err != nil {
			return &ManagedCategoryConflictError{Current: ManagedCategoryFrom(current)}
		}
		updated, err := change(tx, current, version)
		if err != nil {
			return err
		}
		if updated.Version() != current.Version() {
			if err := tx.SaveCategoryLifecycle(ctx, updated, version); err != nil {
				return err
			}
		}
		result = ManagedCategoryFrom(updated)
		return nil
	})
	switch {
	case errors.Is(err, domain.ErrCategoryProtected):
		err = lifecycleValidation("categoryId", "protected")
	case errors.Is(err, domain.ErrCategoryHasBeenUsed):
		err = lifecycleValidation("categoryId", "used")
	case errors.Is(err, domain.ErrInvalidVersion):
		err = lifecycleValidation("version", "invalid")
	}
	if err != nil {
		return ManagedCategory{}, err
	}
	return result, nil
}
