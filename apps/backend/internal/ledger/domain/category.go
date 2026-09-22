package domain

import (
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
