import type { ManagedCategoryResponse, ManagedCategoriesResponse } from "@/lib/api/generated/ledger";
import { validate as isManagedCategory } from "@/lib/api/generated/validators/managed-category.mjs";
import { validate as isManagedCategories } from "@/lib/api/generated/validators/managed-categories.mjs";
import { validate as isManagedCategorySnapshot } from "@/lib/api/generated/validators/managed-category-snapshot.mjs";

export { isManagedCategory, isManagedCategories, isManagedCategorySnapshot };

export function safeCategory(category: ManagedCategoryResponse): ManagedCategoryResponse {
  return { id: category.id, type: category.type, name: category.name, color: category.color, icon: category.icon,
    version: category.version, archived: category.archived, systemDefault: category.systemDefault, hasBeenUsed: category.hasBeenUsed };
}

export function safeCategories(snapshot: ManagedCategoriesResponse): ManagedCategoriesResponse {
  return { categories: snapshot.categories.map(safeCategory) };
}
