import { requestBrowserJSON, requestBrowserVoid } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import { isManagedCategories, isManagedCategorySnapshot, safeCategories, safeCategory } from "@/lib/api/category";
import type { CreateCategoryRequest, EditCategoryRequest, CategoryVersionRequest } from "@/lib/api/generated/ledger";
import type { ManagedCategory } from "@/features/categories/model";

type Transport = { requestJSON: typeof requestBrowserJSON };
type VoidTransport = { requestVoid: typeof requestBrowserVoid };
const transport: Transport = { requestJSON: requestBrowserJSON };

export async function readBrowserManagedCategories(client: Transport = transport) {
  return safeCategories(await client.requestJSON("/api/categories/management", { method: "GET", session: "required", validate: isManagedCategories }));
}
function checkConflict(error: unknown, base: ManagedCategory): never {
  if (isAPIError(error) && error.kind === "http" && error.status === 409 && !error.managedCategoryConflict) throw APIError.protocol(error.status);
  if (isAPIError(error) && error.kind === "http" && error.managedCategoryConflict &&
    (error.managedCategoryConflict.currentCategory.id !== base.id || error.managedCategoryConflict.currentCategory.type !== base.type)) throw APIError.protocol(error.status);
  throw error;
}
export async function createCategory(values: CreateCategoryRequest, client: Transport = transport) {
  const body: CreateCategoryRequest = { type: values.type, name: values.name, color: values.color, icon: values.icon };
  const { category } = await client.requestJSON("/api/categories", { method: "POST", session: "required", body, validate: isManagedCategorySnapshot });
  if (category.type !== values.type || category.version !== 1 || category.archived || category.systemDefault || category.hasBeenUsed) throw APIError.protocol(201);
  return safeCategory(category);
}
export async function updateCategory(base: ManagedCategory, values: Omit<EditCategoryRequest, "version">, client: Transport = transport) {
  try {
    const body: EditCategoryRequest = { name: values.name, color: values.color, icon: values.icon, version: base.version };
    const { category } = await client.requestJSON(`/api/categories/${encodeURIComponent(base.id)}`, { method: "PATCH", session: "required", body, validate: isManagedCategorySnapshot });
    if (category.id !== base.id || category.type !== base.type || category.archived !== base.archived || category.systemDefault !== base.systemDefault || category.version !== base.version + 1) throw APIError.protocol(200);
    return safeCategory(category);
  } catch (error) { checkConflict(error, base); }
}
async function changeState(base: ManagedCategory, archived: boolean, client: Transport) {
  try {
    const body: CategoryVersionRequest = { version: base.version };
    const { category } = await client.requestJSON(`/api/categories/${encodeURIComponent(base.id)}/${archived ? "archive" : "unarchive"}`, { method: "POST", session: "required", body, validate: isManagedCategorySnapshot });
    const version = base.version + (base.archived === archived ? 0 : 1);
    if (category.id !== base.id || category.type !== base.type || category.archived !== archived || category.systemDefault !== base.systemDefault || category.version !== version) throw APIError.protocol(200);
    return safeCategory(category);
  } catch (error) { checkConflict(error, base); }
}
export function archiveCategory(base: ManagedCategory, client: Transport = transport) { return changeState(base, true, client); }
export function unarchiveCategory(base: ManagedCategory, client: Transport = transport) { return changeState(base, false, client); }
export async function deleteCategory(base: ManagedCategory, client: VoidTransport = { requestVoid: requestBrowserVoid }) {
  try { await client.requestVoid(`/api/categories/${encodeURIComponent(base.id)}`, { method: "DELETE", session: "required", body: { version: base.version } satisfies CategoryVersionRequest }); }
  catch (error) { checkConflict(error, base); }
}
