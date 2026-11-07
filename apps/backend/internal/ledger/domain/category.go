package domain

import (
	"errors"
	"math"
	"strings"
	"time"
)

type CategoryColor string
type CategoryIcon string

func NewCategoryColor(raw string) (CategoryColor, error) {
	value := CategoryColor(raw)
	if !value.Valid() {
		return "", ErrInvalidCategoryColor
	}
	return value, nil
}

func (c CategoryColor) Valid() bool {
	return c != "" && strings.TrimSpace(string(c)) == string(c)
}

func NewCategoryIcon(raw string) (CategoryIcon, error) {
	value := CategoryIcon(raw)
	if !value.Valid() {
		return "", ErrInvalidCategoryIcon
	}
	return value, nil
}

func (i CategoryIcon) Valid() bool {
	return i != "" && strings.TrimSpace(string(i)) == string(i)
}

type Category struct {
	id            CategoryID
	ownerID       UserID
	categoryType  CategoryType
	name          CategoryName
	color         CategoryColor
	icon          CategoryIcon
	systemDefault bool
	firstUsedAt   *time.Time
	archivedAt    *time.Time
	version       Version
}

func NewCategory(
	id CategoryID,
	ownerID UserID,
	categoryType CategoryType,
	name CategoryName,
	color CategoryColor,
	icon CategoryIcon,
	systemDefault bool,
) (Category, error) {
	return ReconstituteCategory(
		id, ownerID, categoryType, name, color, icon, systemDefault,
		nil, nil, InitialVersion,
	)
}

func ReconstituteCategory(
	id CategoryID,
	ownerID UserID,
	categoryType CategoryType,
	name CategoryName,
	color CategoryColor,
	icon CategoryIcon,
	systemDefault bool,
	firstUsedAt *time.Time,
	archivedAt *time.Time,
	version Version,
) (Category, error) {
	if !validID(string(id)) || !validID(string(ownerID)) || !categoryType.Valid() ||
		!name.Valid() || !color.Valid() || !icon.Valid() || !version.Valid() {
		return Category{}, ErrInvalidCategory
	}
	return Category{
		id:            id,
		ownerID:       ownerID,
		categoryType:  categoryType,
		name:          name,
		color:         color,
		icon:          icon,
		systemDefault: systemDefault,
		firstUsedAt:   cloneTime(firstUsedAt),
		archivedAt:    cloneTime(archivedAt),
		version:       version,
	}, nil
}

func (c Category) ID() CategoryID        { return c.id }
func (c Category) OwnerID() UserID       { return c.ownerID }
func (c Category) Type() CategoryType    { return c.categoryType }
func (c Category) Name() CategoryName    { return c.name }
func (c Category) Color() CategoryColor  { return c.color }
func (c Category) Icon() CategoryIcon    { return c.icon }
func (c Category) IsSystemDefault() bool { return c.systemDefault }
func (c Category) Version() Version      { return c.version }
func (c Category) IsActive() bool        { return c.archivedAt == nil }
func (c Category) HasBeenUsed() bool     { return c.firstUsedAt != nil }

var (
	ErrCategoryVersionConflict = errors.New("category version conflict")
	ErrCategoryProtected       = errors.New("system category is protected")
	ErrCategoryHasBeenUsed     = errors.New("category has been used")
)

type CategoryMetadata struct {
	Name  CategoryName
	Color CategoryColor
	Icon  CategoryIcon
}

func (c Category) ArchivedAt() *time.Time { return cloneTime(c.archivedAt) }

func (c Category) CheckVersion(expected Version) error {
	if !expected.Valid() || c.version != expected {
		return ErrCategoryVersionConflict
	}
	return nil
}

func (c Category) EditMetadata(expected Version, metadata CategoryMetadata) (Category, error) {
	if err := c.CheckVersion(expected); err != nil {
		return Category{}, err
	}
	if !metadata.Name.Valid() || !metadata.Color.Valid() || !metadata.Icon.Valid() {
		return Category{}, ErrInvalidCategory
	}
	if c.systemDefault && metadata.Name.Value() != c.name.Value() {
		return Category{}, ErrCategoryProtected
	}
	if c.version == math.MaxInt32 {
		return Category{}, ErrInvalidVersion
	}
	c.name, c.color, c.icon = metadata.Name, metadata.Color, metadata.Icon
	c.version++
	return c, nil
}

func (c Category) Archive(expected Version, at time.Time) (Category, error) {
	if err := c.CheckVersion(expected); err != nil {
		return Category{}, err
	}
	if c.systemDefault {
		return Category{}, ErrCategoryProtected
	}
	if !c.IsActive() {
		return c, nil
	}
	if at.IsZero() || c.version == math.MaxInt32 {
		return Category{}, ErrInvalidVersion
	}
	c.archivedAt = cloneTime(&at)
	c.version++
	return c, nil
}

func (c Category) Unarchive(expected Version) (Category, error) {
	if err := c.CheckVersion(expected); err != nil {
		return Category{}, err
	}
	if c.IsActive() {
		return c, nil
	}
	if c.version == math.MaxInt32 {
		return Category{}, ErrInvalidVersion
	}
	c.archivedAt = nil
	c.version++
	return c, nil
}

func (c Category) CheckDeletion(expected Version) error {
	if err := c.CheckVersion(expected); err != nil {
		return err
	}
	if c.systemDefault {
		return ErrCategoryProtected
	}
	if c.HasBeenUsed() {
		return ErrCategoryHasBeenUsed
	}
	return nil
}
