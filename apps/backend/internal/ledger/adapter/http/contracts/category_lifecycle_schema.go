package contracts

import (
	ledgerhttp "finance-tracker/apps/api/internal/ledger/adapter/http"
	"finance-tracker/apps/api/internal/ledger/application"
	"finance-tracker/apps/api/internal/platform/contractschema"

	"github.com/invopop/jsonschema"
)

func categoryKind(s *jsonschema.Schema) error {
	f, err := contractschema.Field(s, "type", "string")
	if err != nil {
		return err
	}
	f.Enum = []any{"income", "expense"}
	return nil
}
func refineManagedCategory(s *jsonschema.Schema) error {
	if err := refineCategory(s); err != nil {
		return err
	}
	if err := categoryVersion(s); err != nil {
		return err
	}
	return categoryKind(s)
}
func ManagedCategory() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedCategoryResponse]("managed-category", refineManagedCategory)
}
func ManagedCategorySnapshot() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedCategorySnapshotResponse]("managed-category-snapshot", func(s *jsonschema.Schema) error {
		f, err := contractschema.Field(s, "category", "object")
		if err != nil {
			return err
		}
		return refineManagedCategory(f)
	})
}
func ManagedCategories() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedCategoriesResponse]("managed-categories", func(s *jsonschema.Schema) error {
		f, err := contractschema.Field(s, "categories", "array")
		if err != nil {
			return err
		}
		return refineManagedCategory(f.Items)
	})
}
func ManagedCategoryConflict() contractschema.Entry {
	return contractschema.For[ledgerhttp.ManagedCategoryConflictResponse]("managed-category-conflict", func(s *jsonschema.Schema) error {
		code, err := contractschema.Field(s, "code", "string")
		if err != nil {
			return err
		}
		code.Const = "RESOURCE_CONFLICT"
		version, err := contractschema.Field(s, "currentVersion", "integer")
		if err != nil {
			return err
		}
		version.Minimum, version.Maximum = "1", "2147483647"
		f, err := contractschema.Field(s, "currentCategory", "object")
		if err != nil {
			return err
		}
		return refineManagedCategory(f)
	})
}
func refineCategoryMetadataRequest(s *jsonschema.Schema) error {
	s.AdditionalProperties = jsonschema.FalseSchema
	if err := nonempty(s, "name", "color", "icon"); err != nil {
		return err
	}
	color, err := contractschema.Field(s, "color", "string")
	if err != nil {
		return err
	}
	for _, value := range application.SupportedCategoryColors() {
		color.Enum = append(color.Enum, value)
	}
	icon, err := contractschema.Field(s, "icon", "string")
	if err != nil {
		return err
	}
	for _, value := range application.SupportedCategoryIcons() {
		icon.Enum = append(icon.Enum, value)
	}
	return nil
}
func CreateCategoryRequest() contractschema.Entry {
	return contractschema.For[ledgerhttp.CreateCategoryRequest]("create-category-request", func(s *jsonschema.Schema) error {
		if err := refineCategoryMetadataRequest(s); err != nil {
			return err
		}
		return categoryKind(s)
	})
}
func EditCategoryRequest() contractschema.Entry {
	return contractschema.For[ledgerhttp.EditCategoryRequest]("edit-category-request", func(s *jsonschema.Schema) error {
		if err := refineCategoryMetadataRequest(s); err != nil {
			return err
		}
		return categoryVersion(s)
	})
}
func CategoryVersionRequest() contractschema.Entry {
	return contractschema.For[ledgerhttp.CategoryVersionRequest]("category-version-request", func(s *jsonschema.Schema) error {
		s.AdditionalProperties = jsonschema.FalseSchema
		return categoryVersion(s)
	})
}

func categoryVersion(s *jsonschema.Schema) error {
	if err := safeVersion(s); err != nil {
		return err
	}
	f, err := contractschema.Field(s, "version", "integer")
	if err != nil {
		return err
	}
	f.Maximum = "2147483647"
	return nil
}
