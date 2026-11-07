import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { APIError, readAPIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";
import { archiveCategory, createCategory, deleteCategory, readBrowserManagedCategories, unarchiveCategory, updateCategory } from "./browser";
const base = { id: "11111111-1111-4111-8111-111111111111", type: "income", name: "หมวด", color: "#0891B2", icon: "gift", version: 1, archived: false, systemDefault: false, hasBeenUsed: false };
const transport = () => createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
const csrf = () => server.use(http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })));
describe("Category generated and semantic response boundary", () => {
  it("safe-copies management and permits historical appearance", async () => {
    server.use(http.get("http://localhost/api/categories/management", () => HttpResponse.json({ categories: [{ ...base, color: "legacy", icon: "legacy", secret: "drop" }], secret: "drop" })));
    expect(await readBrowserManagedCategories(transport())).toEqual({ categories: [{ ...base, color: "legacy", icon: "legacy" }] });
  });
  it("sends correct generated bodies for lifecycle with no financial or replay policy", async () => {
    csrf(); const requests: unknown[] = [];
    server.use(http.post("http://localhost/api/categories", async ({ request }) => { requests.push(await request.json()); return HttpResponse.json({ category: { ...base, extra: "drop" } }, { status: 201 }); }),
      http.patch(`http://localhost/api/categories/${base.id}`, async ({ request }) => { requests.push(await request.json()); return HttpResponse.json({ category: { ...base, version: 2 } }); }),
      http.post(`http://localhost/api/categories/${base.id}/archive`, async ({ request }) => { requests.push(await request.json()); return HttpResponse.json({ category: { ...base, archived: true, version: 2 } }); }),
      http.delete(`http://localhost/api/categories/${base.id}`, async ({ request }) => { requests.push(await request.json()); return new HttpResponse(null, { status: 204 }); }));
    const client = transport(), values = { type: base.type, name: base.name, color: base.color, icon: base.icon };
    expect(await createCategory(values, client)).toEqual(base); await updateCategory(base, values, client); await archiveCategory(base, client); await deleteCategory(base, client);
    expect(requests).toEqual([values, { name: base.name, color: base.color, icon: base.icon, version: 1 }, { version: 1 }, { version: 1 }]);
  });
  it.each([{ type: "expense" }, { version: 2 }, { archived: true }, { systemDefault: true }, { hasBeenUsed: true }])("rejects impossible create postcondition %j", async (change) => {
    csrf(); server.use(http.post("http://localhost/api/categories", () => HttpResponse.json({ category: { ...base, ...change } }, { status: 201 })));
    await expect(createCategory({ type: base.type, name: base.name, color: base.color, icon: base.icon }, transport())).rejects.toMatchObject({ kind: "protocol" });
  });
  it.each([{ id: "other" }, { type: "expense" }, { archived: true }, { version: 1 }, { version: 3 }, { version: 2147483648 }])("rejects wrong edit target/state/version %j", async (change) => {
    csrf(); server.use(http.patch(`http://localhost/api/categories/${base.id}`, () => HttpResponse.json({ category: { ...base, version: 2, ...change } })));
    await expect(updateCategory(base, base, transport())).rejects.toMatchObject({ kind: "protocol" });
  });
  it("requires exact transition version and accepts current-version no-op", async () => {
    csrf(); server.use(http.post(`http://localhost/api/categories/${base.id}/archive`, () => HttpResponse.json({ category: { ...base, archived: true, version: 1 } })), http.post(`http://localhost/api/categories/${base.id}/unarchive`, () => HttpResponse.json({ category: base })));
    await expect(archiveCategory(base, transport())).rejects.toMatchObject({ kind: "protocol" });
    await expect(archiveCategory({ ...base, archived: true }, transport())).resolves.toMatchObject({ archived: true, version: 1 });
    await expect(unarchiveCategory(base, transport())).resolves.toEqual(base);
  });
  it("projects validated conflict and discards extra response fields", async () => {
    const payload = { code: "RESOURCE_CONFLICT", message: "Conflict", fieldErrors: {}, requestId: "req", currentVersion: 2, currentCategory: { ...base, version: 2, secret: "drop" }, secret: "drop" };
    const error = await readAPIError(HttpResponse.json(payload, { status: 409, headers: { "X-Request-ID": "req" } }));
    expect(error).toMatchObject({ kind: "http", managedCategoryConflict: { currentVersion: 2, currentCategory: { ...base, version: 2 } } });
    expect(JSON.stringify(error)).not.toContain("secret");
  });
  it.each(["version", "header", "status", "category", "mixed"])("rejects malformed conflict %s", async (variant) => {
    const payload = { code: "RESOURCE_CONFLICT", message: "Conflict", fieldErrors: {}, requestId: "req", currentVersion: variant === "version" ? 3 : 2, currentCategory: variant === "category" ? null : { ...base, version: 2 }, ...(variant === "mixed" ? { reason: "unknown" } : {}) };
    const error = await readAPIError(HttpResponse.json(payload, { status: variant === "status" ? 422 : 409, headers: { "X-Request-ID": variant === "header" ? "wrong" : "req" } }));
    expect(error).toMatchObject({ kind: "protocol" });
  });
  it("rejects conflict for another identity or type", async () => {
    csrf(); server.use(http.patch(`http://localhost/api/categories/${base.id}`, () => HttpResponse.json({ code: "RESOURCE_CONFLICT", message: "Conflict", fieldErrors: {}, requestId: "req", currentVersion: 2, currentCategory: { ...base, type: "expense", version: 2 } }, { status: 409, headers: { "X-Request-ID": "req" } })));
    await expect(updateCategory(base, base, transport())).rejects.toEqual(APIError.protocol(409));
  });
});
