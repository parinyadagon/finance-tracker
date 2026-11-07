package application

import (
	"context"
	"errors"
	"reflect"
	"testing"

	"finance-tracker/apps/api/internal/ledger/domain"
)

type categoryTestStore struct {
	CategoryLifecycleStore
	category domain.Category
	events   []string
	writes   int
}

func (s *categoryTestStore) WithinCategoryLifecycle(ctx context.Context, fn func(CategoryLifecycleTransaction) error) error {
	s.events = append(s.events, "begin")
	return fn(s)
}
func (s *categoryTestStore) CategoryType(context.Context, domain.UserID, domain.CategoryID) (domain.CategoryType, error) {
	s.events = append(s.events, "type")
	return s.category.Type(), nil
}
func (s *categoryTestStore) LockCategoryNames(context.Context, domain.UserID, domain.CategoryType) error {
	s.events = append(s.events, "names")
	return nil
}
func (s *categoryTestStore) LockEditCategory(context.Context, domain.UserID, domain.CategoryID) (domain.Category, error) {
	s.events = append(s.events, "row")
	return s.category, nil
}
func (s *categoryTestStore) SaveCategoryLifecycle(_ context.Context, c domain.Category, v domain.Version) error {
	s.writes++
	s.category = c
	return nil
}
func (s *categoryTestStore) InsertCategory(context.Context, domain.UserID, domain.CategoryType, domain.CategoryMetadata) (domain.Category, error) {
	panic("unused")
}
func (s *categoryTestStore) DeleteCategory(context.Context, domain.UserID, domain.CategoryID, domain.Version) error {
	s.writes++
	return nil
}
func (s *categoryTestStore) HasCategoryReferences(context.Context, domain.UserID, domain.CategoryID) (bool, error) {
	return false, nil
}
func TestCategoryLifecycleApplicationNameAdmissionAndStaleIntent(t *testing.T) {
	owner := "10000000-0000-0000-0000-000000000001"
	id := "20000000-0000-0000-0000-000000000001"
	n, _ := domain.NewCategoryName("Name")
	c, _ := domain.NewCategory(domain.CategoryID(id), domain.UserID(owner), domain.CategoryTypeIncome, n, "legacy", "legacy", false)
	s := &categoryTestStore{category: c}
	service := NewCategoryLifecycleService(s)
	result, e := service.EditCategory(context.Background(), owner, id, 1, " Name ", "#16A34A", "gift")
	if e != nil || result.Version != 2 || !reflect.DeepEqual(s.events, []string{"begin", "type", "names", "row"}) {
		t.Fatal(result, e, s.events)
	}
	var conflict *ManagedCategoryConflictError
	_, e = service.UnarchiveCategory(context.Background(), owner, id, 1)
	if !errors.As(e, &conflict) || conflict.Current.Version != 2 || s.writes != 1 {
		t.Fatal(e)
	}
	_, e = service.EditCategory(context.Background(), owner, id, 2, "Name", "#ffffff", "gift")
	var validation *ValidationError
	if !errors.As(e, &validation) || s.writes != 1 {
		t.Fatal(e)
	}
	if len(SupportedCategoryColors()) != 14 || len(SupportedCategoryIcons()) != 17 {
		t.Fatal("catalog set drift")
	}
}

func (s *categoryTestStore) HasPreparedCategories(context.Context, domain.UserID) (bool, error) {
	return true, nil
}
