import { expect, it } from "vitest";
import type { ManagedCategoryResponse, CreateCategoryRequest } from "@/lib/api/generated/ledger";
import { validate as response } from "@/lib/api/generated/validators/managed-category.mjs";
import { validate as conflict } from "@/lib/api/generated/validators/managed-category-conflict.mjs";
import { validate as create } from "@/lib/api/generated/validators/create-category-request.mjs";
import { validate as edit } from "@/lib/api/generated/validators/edit-category-request.mjs";
import { validate as version } from "@/lib/api/generated/validators/category-version-request.mjs";
const category = { id: "category", type: "income", name: "Category", color: "legacy-color", icon: "old-icon", version: 2, archived: true, systemDefault: false, hasBeenUsed: true } satisfies ManagedCategoryResponse;
const metadata = { type: "income", name: "Category", color: "#16A34A", icon: "gift" } satisfies CreateCategoryRequest;
it("preserves historical appearance in management and conflict while admitting only supported new writes", () => {
 expect(response(category)).toBe(true);
 expect(conflict({ code: "RESOURCE_CONFLICT", message: "Conflict", fieldErrors: {}, requestId: "request", currentVersion: 2, currentCategory: category })).toBe(true);
 expect(create(metadata)).toBe(true);
 for (const mutation of [{ color: "legacy-color" }, { icon: "old-icon" }, { type: "transfer" }, { ownerId: "foreign" }, { version: 1 }]) expect(create({ ...metadata, ...mutation })).toBe(false);
 expect(edit({ version: 1, name: metadata.name, color: metadata.color, icon: metadata.icon })).toBe(true);
 expect(edit({ version: 2147483648, name: metadata.name, color: metadata.color, icon: metadata.icon })).toBe(false);
 for (const invalid of [0, -1, 1.5, "1", 2147483648]) expect(version({ version: invalid })).toBe(false);
 expect(version({ version: 2147483647 })).toBe(true);
});
