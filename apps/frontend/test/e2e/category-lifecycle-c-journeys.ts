import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Browser, type Page, type Route } from "@playwright/test";
import { z } from "zod";
import { isManagedCategorySnapshot } from "@/lib/api/category";
import { isTransactionDetail } from "@/lib/api/transaction";
import { CategoryFixture, categoryUI, ensure } from "./category-lifecycle-fixture";
import { categoryPage, editMetadata } from "./category-lifecycle-journeys";
import { chooseOption } from "./controls";
import { awaitProof, proofSignal } from "./account-lifecycle-await";
import { resolveAPIRequestTarget } from "./request-target";

type ExpectedTransaction = { id: string; type: "income" | "expense" | "transfer"; version: number; amount: string; source: string | null; destination: string | null; category: string | null; occurredAt: string; note: string };
type Owner = { f: CategoryFixture; p: Page };
type Scope = { first: CategoryFixture; second: CategoryFixture; page: Page; otherPage: Page; browser: Browser; primaryAccountId: string };
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const idSchema = z.object({ id: z.uuid(), version: z.number() });
async function fresh({ f, p }: Owner, id: string) { const c = (await f.categories(p)).find((c) => c.id === id); ensure(c, "C category exists"); return c; }
function whole(f: CategoryFixture) { ensure(f.owner, "C owner"); return f.sql(`SELECT jsonb_build_object('accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${q(f.owner)}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${q(f.owner)}),'transactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${q(f.owner)}),'claims',(SELECT COALESCE(jsonb_agg(to_jsonb(i) ORDER BY operation,idempotency_key),'[]') FROM idempotency_records i WHERE user_id=${q(f.owner)}));`); }
async function forward(f: CategoryFixture, route: Route) {
  const target = resolveAPIRequestTarget(f.target.origin), request = route.request(), url = new URL(request.url());
  try { return await route.fetch({ url: `${target.baseURL}${url.pathname}${url.search}`, headers: { ...await request.allHeaders(), Host: target.host }, timeout: 10_000 }); }
  catch (error) { writeFileSync(resolve(f.output, "private-forward-failure.json"), JSON.stringify({ message: error instanceof Error ? error.message : "forward failed" }), { mode: 0o600 }); throw new Error("FT19C controlled forwarding failed; local private-forward-failure.json has diagnostics"); }
}
async function getWire(p: Page, path: string) { return p.evaluate(async (path) => { const r = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(10_000) }); return { status: r.status, payload: await r.json() as unknown }; }, path); }
function response(p: Page, method: string, path: string) { return p.waitForResponse((r) => new URL(r.url()).pathname === path && r.request().method() === method); }
function safeCategory(payload: unknown) { ensure(isManagedCategorySnapshot(payload), "C public category contract"); expect(Object.keys(payload).sort()).toEqual(["category"]); expect(Object.keys(payload.category).sort()).toEqual(["archived", "color", "hasBeenUsed", "icon", "id", "name", "systemDefault", "type", "version"]); return payload.category; }

async function crud(owner: Owner, label: string) {
  const { f, p } = owner;
  for (const type of ["income", "expense"] as const) {
    await categoryPage(p); await p.getByRole("tab", { name: type === "income" ? "รายรับ" : "รายจ่าย", exact: true }).click();
    await p.getByRole("button", { name: "เพิ่มหมวดใหม่", exact: true }).click(); const name = `${f.marker} ${type} CRUD`;
    await p.getByLabel("ชื่อหมวด", { exact: true }).fill(name); const creating = response(p, "POST", "/api/categories");
    await p.getByRole("button", { name: "เพิ่มหมวด", exact: true }).click(); const r = await creating; expect(r.status()).toBe(201); let c = safeCategory(await r.json());
    expect(c).toMatchObject({ name, type, version: 1, archived: false, hasBeenUsed: false, systemDefault: false });
    await editMetadata(p, c, `${name} edited`, "#2563EB", "house"); c = await fresh(owner, c.id); expect(c).toMatchObject({ name: `${name} edited`, color: "#2563EB", icon: "house", version: 2 });
    await p.reload(); await p.getByRole("tab", { name: type === "income" ? "รายรับ" : "รายจ่าย", exact: true }).click(); await expect(p.getByRole("heading", { name: c.name, exact: true })).toBeVisible();
    await categoryUI(p, c, "archive"); c = await fresh(owner, c.id); expect(c).toMatchObject({ version: 3, archived: true });
    await categoryUI(p, c, "unarchive"); c = await fresh(owner, c.id); expect(c).toMatchObject({ version: 4, archived: false });
    expect(f.sql(`SELECT count(*) FROM categories WHERE user_id=${q(f.owner ?? "")} AND id=${q(c.id)} AND name=${q(c.name)} AND color='#2563EB' AND icon='house' AND version=4 AND archived_at IS NULL AND first_used_at IS NULL;`)).toBe("1");
    await categoryUI(p, c, "delete", 204); expect((await getWire(p, `/api/categories/${c.id}`)).status).toBe(404);
    f.record(`TC-C01.${label}.${type}`, { browserCRUD: true, versions: "1,2,3,4,missing", reload: true, exactSQLMetadata: true });
  }
}

async function boundaries(a: Owner, b: Owner) {
  const { f, p } = a;
  const occupied = new Set([...(await f.categories(p)), ...(await b.f.categories(b.p))].map((c) => c.name.toLowerCase()));
  const one = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find((c) => !occupied.has(c.toLowerCase())); ensure(one, "unused one-codepoint boundary");
  const fifty = `${f.marker} ${"ก".repeat(50 - [...f.marker].length - 1)}`;
  for (const [raw, normalized] of [[one, one], [fifty, fifty], [` ${f.marker} Cafe\u0301 `, `${f.marker} Café`]]) {
    const r = await f.send(p, { method: "POST", path: "/api/categories", body: { type: "income", name: raw, color: "#16A34A", icon: "gift" } }); expect(r.status).toBe(201); expect(safeCategory(r.payload).name).toBe(normalized);
    const duplicate = { type: "income", name: normalized.toUpperCase(), color: "#16A34A", icon: "gift" };
    const before = whole(f); expect((await f.send(p, { method: "POST", path: "/api/categories", body: duplicate })).status).toBe(422); expect(whole(f)).toBe(before);
    expect((await f.send(p, { method: "POST", path: "/api/categories", body: { ...duplicate, type: "expense" } })).status).toBe(201);
    expect((await b.f.send(b.p, { method: "POST", path: "/api/categories", body: duplicate })).status).toBe(201);
  }
  for (const body of [ { type: "income", name: " ", color: "#16A34A", icon: "gift" }, { type: "income", name: "ก".repeat(51), color: "#16A34A", icon: "gift" }, { type: "other", name: "bad", color: "#16A34A", icon: "gift" }, { type: "income", name: "bad", color: "#ffffff", icon: "gift" }, { type: "income", name: "bad", color: "#16A34A", icon: "invalid" }, { type: "income", name: "bad", color: "#16A34A", icon: "gift", userId: b.f.owner }, { type: "income", name: 123, color: "#16A34A", icon: "gift" } ]) {
    const before = whole(f); const r = await f.send(p, { method: "POST", path: "/api/categories", body }); expect([400, 422]).toContain(r.status); expect(whole(f)).toBe(before); expect(Object.keys(z.record(z.string(), z.unknown()).parse(r.payload)).sort()).toEqual(["code", "fieldErrors", "message", "requestId"]);
  }
  await categoryPage(p); await p.getByRole("button", { name: "เพิ่มหมวดใหม่", exact: true }).click(); const name = p.getByLabel("ชื่อหมวด", { exact: true }); await name.fill(" "); await p.getByRole("button", { name: "เพิ่มหมวด", exact: true }).click(); await expect(name).toHaveAttribute("aria-invalid", "true");
  const described = await name.getAttribute("aria-describedby"); ensure(described, "validation describedby"); await expect(p.locator(`[id=${JSON.stringify(described.split(" ")[0])}]`)).not.toBeEmpty(); await expect(p.locator("#category-name-error")).toHaveAttribute("role", "alert");
  await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab"); await expect(name).toBeFocused();
  const visibleFocus = await name.evaluate((element) => { const style = getComputedStyle(element); return style.boxShadow !== "none" || (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0); }); expect(visibleFocus).toBe(true);
  await f.screenshot(p, "TC-C10-validation-visible-focus");
  await p.keyboard.press("Escape"); await expect(p.getByRole("alertdialog", { name: "ทิ้งข้อมูลที่กรอกไว้?", exact: true })).toBeVisible(); await p.getByRole("button", { name: "ทิ้งข้อมูล", exact: true }).click(); await expect(p.getByRole("dialog")).toHaveCount(0); await expect(p.getByRole("alertdialog")).toHaveCount(0);
  f.record("TC-C10.validation-focus", { keyboardVisibleFocus: visibleFocus, labelledField: true, ariaInvalid: true, describedValidationRoleAlert: true, explicitDiscard: true });
  await p.route("**/api/categories/management", async (route) => { const r = await forward(f, route); const json: unknown = await r.json(); ensure(typeof json === "object" && json !== null && "categories" in json, "wire list"); await route.fulfill({ response: r, json: { categories: [{ id: "bad", ownerSecret: "controlled" }] } }); });
  await p.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await expect(p.getByText(/โหลดหมวดไม่ได้/)).toBeVisible(); await expect(p.getByText("controlled", { exact: true })).toHaveCount(0); await p.unroute("**/api/categories/management"); await p.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click();
  f.record("TC-C02.boundaries", { oneAndFifty: true, fiftyOneAndBlankRejected: true, trimNFC: true, casefoldUnique: true, sameNameOtherOwnerAndType: true, appearanceValidated: true, strictRequestKeys: true, publicResponseAllowlist: true });
  f.record("TC-C02.controlled-malformed-response", { actualForwardedReadThenMalformedResponse: true, displayedFailure: true, privateProbeNotRendered: true, validationDescribed: true }, "controlled-network");
}

async function system(owner: Owner) {
  const { f, p } = owner;
  for (const c of (await f.categories(p)).filter((c) => c.systemDefault)) {
    const before = whole(f);
    for (const command of [{ method: "PATCH", path: `/api/categories/${c.id}`, body: { version: c.version, name: "renamed", color: c.color, icon: c.icon } }, { method: "POST", path: `/api/categories/${c.id}/archive`, body: { version: c.version } }, { method: "DELETE", path: `/api/categories/${c.id}`, body: { version: c.version } }] satisfies Parameters<CategoryFixture["send"]>[1][]) { expect((await f.send(p, command)).status).toBe(422); expect(whole(f)).toBe(before); }
    await editMetadata(p, c, c.name, "#2563EB", "sparkles"); const changed = await fresh(owner, c.id); expect(changed).toMatchObject({ name: "อื่น ๆ", archived: false, version: c.version + 1, color: "#2563EB", icon: "sparkles" });
    const snapshot = whole(f); for (let i = 0; i < 2; i++) expect((await f.send(p, { method: "POST", path: "/api/onboarding/prepare", body: undefined })).status).toBe(204); expect(whole(f)).toBe(snapshot);
    await categoryPage(p, changed); await expect(p.getByRole("button", { name: `เก็บหมวด ${c.name}`, exact: true })).toHaveCount(0); await expect(p.getByRole("button", { name: `ลบถาวร ${c.name}`, exact: true })).toHaveCount(0);
  }
  f.record("TC-C03.both-system-types", { directRenameArchiveDeleteRejected: true, browserCustomization: true, repeatedPrepareExactNoReset: true, protectedControlsAbsent: true });
}

async function createTransaction(owner: Owner, kind: "income" | "expense", account: string, category: string, note: string) {
  const { f, p } = owner; const occurredAt = new Date().toISOString(); const r = await f.send(p, { method: "POST", path: `/api/transactions/${kind}`, key: randomUUID(), body: { [kind === "income" ? "destinationAccountId" : "sourceAccountId"]: account, categoryId: category, amountMinor: "100", occurredAt, note } }); expect(r.status).toBe(201); return { ...idSchema.parse(r.payload), occurredAt };
}
async function historyAndPermanentUsage(owner: Owner, account: string) {
  const { f, p } = owner;
  for (const kind of ["income", "expense"] as const) {
    let used = await f.category(p, `${kind} used`, kind); const replacement = await f.category(p, `${kind} moved`, kind); const unused = await f.category(p, `${kind} unused`, kind);
    const tx = await createTransaction(owner, kind, account, used.id, `${f.marker} ${kind} permanent`); const marker = f.sql(`SELECT first_used_at::text FROM categories WHERE id=${q(used.id)} AND user_id=${q(f.owner ?? "")};`); ensure(marker, "first usage marker");
    const financial = f.financialFingerprint(); await categoryUI(p, await fresh(owner, used.id), "archive"); await categoryUI(p, unused, "archive"); expect(f.financialFingerprint()).toBe(financial); used = await fresh(owner, used.id);
    const active = z.array(z.object({ id: z.uuid() })).parse(await f.read(p, `/api/categories/${kind}`)); expect(active.map((x) => x.id)).not.toContain(used.id); expect(active.map((x) => x.id)).not.toContain(unused.id);
    expect(z.object({ categoryIds: z.array(z.uuid()) }).parse(await f.read(p, `/api/transactions/form-preferences?type=${kind}`)).categoryIds).not.toContain(used.id);
    const detail = await f.read(p, `/api/transactions/${tx.id}`); ensure(isTransactionDetail(detail), "history detail"); expect(detail).toMatchObject({ categoryId: used.id, categoryArchived: true, version: 1, amountMinor: "100" });
    await p.goto(`/transactions?search=${encodeURIComponent(`${f.marker} ${kind} permanent`)}&categoryId=${used.id}`); await expect(p.getByRole("listitem").filter({ hasText: `${f.marker} ${kind} permanent` })).toHaveCount(1);
    await p.goto(`/transactions/${tx.id}/edit?returnTo=%2Ftransactions`); await expect(p.getByLabel(kind === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true })).toContainText("เก็บถาวร");
    await p.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${f.marker} ${kind} retained edit`); const keep = response(p, "PATCH", `/api/transactions/${tx.id}`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await keep).status()).toBe(200);
    const collision = await f.category(p, `${kind} used`, kind); expect((await f.send(p, { method: "POST", path: `/api/categories/${used.id}/unarchive`, body: { version: used.version } })).status).toBe(422); await editMetadata(p, used, `${used.name} renamed`); used = await fresh(owner, used.id); await categoryUI(p, used, "unarchive"); used = await fresh(owner, used.id); expect((await fresh(owner, collision.id)).archived).toBe(false);
    const moved = await f.send(p, { method: "PATCH", path: `/api/transactions/${tx.id}`, body: { type: kind, [kind === "income" ? "destinationAccountId" : "sourceAccountId"]: account, categoryId: replacement.id, amountMinor: "100", occurredAt: tx.occurredAt, note: `${f.marker} ${kind} moved`, version: 2 } }); expect(moved.status).toBe(200);
    const assertMarker = () => expect(f.sql(`SELECT (first_used_at=${q(marker)}::timestamptz)::text FROM categories WHERE user_id=${q(f.owner ?? "")} AND id=${q(used.id)};`)).toBe("true");
    const refuse = async () => { const before = whole(f); expect((await f.send(p, { method: "DELETE", path: `/api/categories/${used.id}`, body: { version: used.version } })).status).toBe(422); expect(whole(f)).toBe(before); assertMarker(); };
    await refuse(); const deleted = await f.send(p, { method: "DELETE", path: `/api/transactions/${tx.id}`, body: { version: 3 } }); expect(deleted.status).toBe(200); const token = z.object({ undoToken: z.string() }).parse(deleted.payload).undoToken; await refuse();
    expect((await f.send(p, { method: "POST", path: "/api/transactions/undo", body: { undoToken: token } })).status).toBe(200); await refuse();
    expect((await f.send(p, { method: "DELETE", path: `/api/transactions/${tx.id}`, body: { version: 5 } })).status).toBe(200);
    expect(f.sql(`WITH owned AS (UPDATE transactions SET deleted_at=clock_timestamp()-interval '11 seconds',undo_expires_at=clock_timestamp()-interval '1 second' WHERE id=${q(tx.id)} AND user_id=${q(f.owner ?? "")} AND category_id=${q(replacement.id)} AND version=6 AND deleted_at IS NOT NULL AND note=${q(`${f.marker} ${kind} moved`)} RETURNING id) SELECT count(*) FROM owned;`)).toBe("1");
    await expect.poll(() => f.sql(`SELECT count(*) FROM transactions WHERE id=${q(tx.id)} AND user_id=${q(f.owner ?? "")};`), { timeout: 85_000, intervals: [500, 1000, 2000] }).toBe("0"); await refuse();
    await categoryUI(p, await fresh(owner, unused.id), "delete", 204);
    f.record(`TC-C04.${kind}.history`, { usedUnusedFinancialSnapshotUnchanged: true, choicesPreferencesExcluded: true, searchFilterDetailRetained: true, historicalBrowserEdit: 200, collisionRenameUnarchive: true });
    f.record(`TC-C05.${kind}.permanent`, { movedDeleteUndoPhysicalWorkerCleanup: true, exactOriginalFirstUsedAt: true, usedDeleteAlways422: true, noManualGlobalCleanup: true, unusedDelete: 204 });
  }
  const retained = await f.category(p, "retained legacy", "income");
  const id = randomUUID(); f.sql(`INSERT INTO transactions(id,user_id,type,amount_minor,destination_account_id,category_id,occurred_at,note,deleted_at,undo_expires_at,undo_token_hash) VALUES(${q(id)},${q(f.owner ?? "")},'income',100,${q(account)},${q(retained.id)},clock_timestamp(),${q(`${f.marker} retained legacy`)},clock_timestamp(),clock_timestamp()+interval '10 minutes',decode(repeat('11',32),'hex'));`);
  const before = whole(f); expect((await f.send(p, { method: "DELETE", path: `/api/categories/${retained.id}`, body: { version: 1 } })).status).toBe(422); expect(whole(f)).toBe(before); expect((await fresh(owner, retained.id)).hasBeenUsed).toBe(false);
  await categoryUI(p, retained, "delete", 422); await expect(p.getByRole("alertdialog")).toContainText("จึงลบถาวรไม่ได้"); expect(whole(f)).toBe(before); await p.getByRole("button", { name: "ยกเลิก", exact: true }).click(); await expect(p.getByRole("alertdialog")).toHaveCount(0);
  f.sql(`DELETE FROM transactions WHERE id=${q(id)} AND user_id=${q(f.owner ?? "")} AND note=${q(`${f.marker} retained legacy`)} AND deleted_at IS NOT NULL;`);
  f.record("TC-C05.retained-soft-deleted-reference", { controlledLegacyRowWithoutMarker: true, directAndBrowserDelete422: true, exactNoWrite: true, retainedReferenceGuardIndependentOfMarker: true });
}

async function conflicts(owner: Owner, other: Owner, browser: Browser) {
  const { f, p } = owner; const peer = await f.remote(browser);
  for (const op of ["edit", "archive", "unarchive", "delete"] as const) {
    let c = await f.category(p, `stale ${op}`); if (op === "unarchive") { expect((await f.send(p, { method: "POST", path: `/api/categories/${c.id}/archive`, body: { version: c.version } })).status).toBe(200); c = await fresh(owner, c.id); }
    await categoryPage(p, c);
    if (op === "edit") { await p.getByRole("button", { name: `แก้ไข ${c.name}`, exact: true }).click(); await p.getByLabel("ชื่อหมวด", { exact: true }).fill(`${c.name} draft`); }
    else await p.getByRole("button", { name: `${op === "archive" ? "เก็บหมวด" : op === "unarchive" ? "นำกลับมาใช้งาน" : "ลบถาวร"} ${c.name}`, exact: true }).click();
    const updated = await f.send(peer, { method: "PATCH", path: `/api/categories/${c.id}`, body: { version: c.version, name: `${c.name} remote`, color: c.color, icon: c.icon } }); expect(updated.status).toBe(200); const before = whole(f);
    const r = await f.send(p, { method: op === "edit" ? "PATCH" : op === "delete" ? "DELETE" : "POST", path: `/api/categories/${c.id}${op === "archive" || op === "unarchive" ? `/${op}` : ""}`, body: op === "edit" ? { version: c.version, name: `${c.name} draft`, color: c.color, icon: c.icon } : { version: c.version } });
    expect(r.status).toBe(409); expect(whole(f)).toBe(before); expect(z.object({ currentVersion: z.number() }).parse(r.payload).currentVersion).toBe(c.version + 1);
    const method = op === "edit" ? "PATCH" : op === "delete" ? "DELETE" : "POST", path = `/api/categories/${c.id}${op === "archive" || op === "unarchive" ? `/${op}` : ""}`;
    const saving = response(p, method, path); await p.getByRole("button", { name: op === "edit" ? "บันทึกการแก้ไข" : op === "archive" ? "ยืนยันเก็บหมวด" : op === "unarchive" ? "ยืนยันนำหมวดกลับมาใช้งาน" : "ยืนยันลบหมวดถาวร", exact: true }).click(); expect((await saving).status()).toBe(409);
    if (op === "edit") await expect(p.getByLabel("ชื่อหมวด", { exact: true })).toHaveValue(`${c.name} draft`);
    await expect(p.getByText(/ค่าที่กรอกยังอยู่/).first()).toBeVisible(); expect(whole(f)).toBe(before); await p.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click(); expect(whole(f)).toBe(before);
    await p.getByRole("button", { name: op === "edit" ? "ปิด" : "ยกเลิก", exact: true }).click(); await p.getByRole("button", { name: "ทิ้งข้อมูล", exact: true }).click(); await expect(p.getByRole("dialog")).toHaveCount(0); await expect(p.getByRole("alertdialog")).toHaveCount(0);
    f.record(`TC-C06.two-sessions.${op}`, { independentLogin: true, sameVersionRead: true, directAndBrowserStale: 409, exactNoPartialWrite: true, retainedIntentAndDraft: true, explicitReadThenDiscard: true });
  }
  for (const [actor, foreign] of [[owner, other], [other, owner]]) {
    const c = await foreign.f.category(foreign.p, "private reference");
    for (const id of [c.id, randomUUID()]) {
      const before = whole(actor.f), foreignBefore = whole(foreign.f);
      const missing = await getWire(actor.p, `/api/categories/${id}`); expect(missing.status).toBe(404);
      expect(Object.keys(z.record(z.string(), z.unknown()).parse(missing.payload)).sort()).toEqual(["code", "fieldErrors", "message", "requestId"]);
      for (const op of ["edit", "archive", "unarchive", "delete"] as const) expect((await actor.f.send(actor.p, { method: op === "edit" ? "PATCH" : op === "delete" ? "DELETE" : "POST", path: `/api/categories/${id}${op === "archive" || op === "unarchive" ? `/${op}` : ""}`, body: op === "edit" ? { version: 1, name: "private draft", color: "#16A34A", icon: "gift" } : { version: 1 } })).status).toBe(404);
      expect(whole(actor.f)).toBe(before); expect(whole(foreign.f)).toBe(foreignBefore);
    }
  }
  f.record("TC-C06.owner-missing-both-directions", { readAndAllMutations404: true, errorKeysAllowlist: true, bothOwnersExactNoWrite: true });
}

async function failures(owner: Owner) {
  const { f, p } = owner;
  for (const action of ["edit", "archive", "unarchive"] as const) {
    let c = await f.category(p, `unknown ${action}`); if (action === "unarchive") { await categoryUI(p, c, "archive"); c = await fresh(owner, c.id); }
    const path = `/api/categories/${c.id}${action === "edit" ? "" : `/${action}`}`, loss = await f.loss(p, path, action === "edit" ? "PATCH" : "POST");
    try {
      if (action === "edit") {
        await categoryPage(p, c); await p.getByRole("button", { name: `แก้ไข ${c.name}`, exact: true }).click(); await p.getByLabel("ชื่อหมวด", { exact: true }).fill(`${c.name} candidate`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      } else {
        await categoryPage(p, c); await p.getByRole("button", { name: `${action === "archive" ? "เก็บหมวด" : "นำกลับมาใช้งาน"} ${c.name}`, exact: true }).click(); await p.getByRole("button", { name: action === "archive" ? "ยืนยันเก็บหมวด" : "ยืนยันนำหมวดกลับมาใช้งาน", exact: true }).click();
      }
      expect((await loss.committed).status).toBe(200); await loss.delivered; await expect(p.getByText(/ยังยืนยันผลคำขอไม่ได้/)).toBeVisible(); expect(loss.count()).toBe(1); const actual = await fresh(owner, c.id); expect(actual.version).toBe(c.version + 1);
      await p.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click(); expect(loss.count()).toBe(1); expect((await fresh(owner, c.id)).version).toBe(c.version + 1);
      await p.getByRole("button", { name: action === "edit" ? "ปิด" : "ยกเลิก", exact: true }).click(); await expect(p.getByRole("alertdialog", { name: "ทิ้งข้อมูลที่กรอกไว้?", exact: true })).toBeVisible(); await p.getByRole("button", { name: "ทิ้งข้อมูล", exact: true }).click(); await expect(p.getByRole("dialog")).toHaveCount(0); await expect(p.getByRole("alertdialog")).toHaveCount(0);
      await p.goto("/settings/categories");
      f.record(`TC-C08.actual-forward-then-malformed.${action}`, { committed: 200, versionIncrementExactlyOne: true, actualDBReadAfterLoss: true, noAutomaticReplay: true, explicitRecoveryRead: true }, "controlled-network");
    } finally { await loss.close(); }
  }
}

async function lateResponses(owner: Owner) {
  const { f, p } = owner;
  const target = await f.category(p, "late target");
  await categoryPage(p);
  const observed = proofSignal<void>(), release = proofSignal<void>(), settled = proofSignal<void>(); let reads = 0;
  await p.route("**/api/categories/management", (route) => f.track((async () => {
    reads++; const actual = await forward(f, route); observed.resolve(); await release.promise;
    try { await route.fulfill({ response: actual }); } catch { ensure(new URL(p.url()).pathname !== "/settings/categories", "held read failed while still on its page"); }
    finally { settled.resolve(); }
  })()));
  try {
    await p.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await awaitProof(observed.promise, "late management observed");
    await p.goto("/settings");
    const renamed = await f.send(p, { method: "PATCH", path: `/api/categories/${target.id}`, body: { version: target.version, name: `${target.name} newer`, color: target.color, icon: target.icon } }); expect(renamed.status).toBe(200);
    release.resolve(); await awaitProof(settled.promise, "late read settled"); await p.unroute("**/api/categories/management");
    await categoryPage(p); await expect(p.getByRole("heading", { name: `${target.name} newer`, exact: true })).toBeVisible(); await expect(p.getByRole("heading", { name: target.name, exact: true })).toHaveCount(0);
    f.record("TC-C08.held-read-navigation", { actualReadForwardedBeforeNavigation: true, heldReadRequests: reads, newReadShowsPersistedVersion: 2, staleHeadingAbsent: true }, "controlled-network");
  } finally { release.resolve(); await p.unroute("**/api/categories/management"); }
  const c = await fresh(owner, target.id); expect([...`${c.name} late committed`].length).toBeLessThanOrEqual(50); const committed = proofSignal<void>(), deliver = proofSignal<void>(), done = proofSignal<void>(); let writes = 0;
  await p.route(`**/api/categories/${c.id}`, (route) => f.track((async () => {
    if (route.request().method() !== "PATCH") return route.fallback(); writes++;
    const actual = await forward(f, route); expect(actual.status()).toBe(200); f.confirmForwarded(route.request(), actual.status()); committed.resolve(); await deliver.promise;
    try { await route.fulfill({ response: actual }); } catch { ensure(new URL(p.url()).pathname !== "/settings/categories", "held write delivery failed on its original page"); }
    finally { done.resolve(); }
  })()));
  try {
    await categoryPage(p, c); await p.getByRole("button", { name: `แก้ไข ${c.name}`, exact: true }).click(); await p.getByLabel("ชื่อหมวด", { exact: true }).fill(`${c.name} late committed`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); await awaitProof(committed.promise, "held mutation committed");
    await p.keyboard.press("Escape"); await expect(p.getByRole("dialog")).toBeVisible(); await expect(p.getByLabel("ชื่อหมวด", { exact: true })).toBeDisabled();
    p.once("dialog", (dialog) => void dialog.accept()); await p.goto("/settings"); deliver.resolve(); await awaitProof(done.promise, "held mutation settled after navigation"); await p.unroute(`**/api/categories/${c.id}`);
    await categoryPage(p); await expect(p.getByRole("dialog")).toHaveCount(0); await expect(p.getByRole("heading", { name: `${c.name} late committed`, exact: true })).toBeVisible(); expect(writes).toBe(1); expect((await fresh(owner, c.id)).version).toBe(3);
    f.record("TC-C08.held-mutation-dialog-navigation", { actualCommitBeforeDelivery: true, escapeKeepsPendingDialog: true, navigationDisposesDraft: true, oneWrite: true, freshReadPersistedVersion: 3, lateResponseDoesNotReopenDialog: true }, "controlled-network");
  } finally { deliver.resolve(); await p.unroute(`**/api/categories/${c.id}`); }
}

async function returnedToTransactions(p: Page) { await p.waitForURL(/\/transactions$/, { waitUntil: "domcontentloaded" }); await expect(p.getByRole("heading", { name: "รายการธุรกรรม", exact: true })).toBeVisible(); }
async function financialRegression(owner: Owner) {
  const { f, p } = owner;
  const preserved = (accounts: string[] = [], categories: string[] = [], transactions: string[] = []) => {
    const except = (ids: string[]) => ids.length ? ` AND id NOT IN (${ids.map(q).join(",")})` : "";
    return f.sql(`SELECT jsonb_build_object('accounts',(SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY id),'[]') FROM accounts a WHERE user_id=${q(f.owner ?? "")}${except(accounts)}),'categories',(SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY id),'[]') FROM categories c WHERE user_id=${q(f.owner ?? "")}${except(categories)}),'liveTransactions',(SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM transactions t WHERE user_id=${q(f.owner ?? "")} AND deleted_at IS NULL${except(transactions)}));`);
  };
  const before = preserved();
  const primary = await f.account(p, "Regression primary"), account = primary.id;
  const reserve = await f.account(p, "Regression reserve"); const categories = { income: await f.category(p, "Regression income"), expense: await f.category(p, "Regression expense", "expense") };
  expect(f.sql(`SELECT count(*) FROM transactions WHERE user_id=${q(f.owner ?? "")} AND (source_account_id IN (${q(account)},${q(reserve.id)}) OR destination_account_id IN (${q(account)},${q(reserve.id)}));`)).toBe("0");
  expect(f.sql(`SELECT count(*) FROM accounts WHERE user_id=${q(f.owner ?? "")} AND id IN (${q(account)},${q(reserve.id)}) AND opening_balance_minor=0 AND first_used_at IS NULL AND version=1;`)).toBe("2");
  const balances = (a: string, b: string) => expect(JSON.parse(f.sql(`SELECT jsonb_agg(jsonb_build_array(id::text,(opening_balance_minor+COALESCE((SELECT SUM(CASE WHEN t.destination_account_id=a.id THEN t.amount_minor ELSE -t.amount_minor END) FROM transactions t WHERE t.user_id=a.user_id AND t.deleted_at IS NULL AND (t.source_account_id=a.id OR t.destination_account_id=a.id)),0))::text) ORDER BY id)::text FROM accounts a WHERE user_id=${q(f.owner ?? "")} AND id IN (${q(account)},${q(reserve.id)});`))).toEqual([[account, a], [reserve.id, b]].sort((x, y) => x[0].localeCompare(y[0])));
  const rows: ExpectedTransaction[] = [];
  const exact = () => {
    for (const row of rows) expect(f.sql(`SELECT count(*) FROM transactions WHERE id=${q(row.id)} AND user_id=${q(f.owner ?? "")} AND type=${q(row.type)} AND version=${row.version} AND amount_minor=${row.amount} AND source_account_id IS NOT DISTINCT FROM ${row.source ? q(row.source) : "NULL"}::uuid AND destination_account_id IS NOT DISTINCT FROM ${row.destination ? q(row.destination) : "NULL"}::uuid AND category_id IS NOT DISTINCT FROM ${row.category ? q(row.category) : "NULL"}::uuid AND occurred_at=${q(row.occurredAt)}::timestamptz AND note=${q(row.note)} AND deleted_at IS NULL;`)).toBe("1");
  };
  for (const kind of ["income", "expense", "transfer"] as const) {
    await p.goto(`/transactions/new?type=${kind}`); await p.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill(kind === "income" ? "10.00" : kind === "expense" ? "2.00" : "3.00");
    if (kind !== "income") await chooseOption(p, p.getByLabel("บัญชีต้นทาง", { exact: true }), account);
    if (kind !== "expense") await chooseOption(p, p.getByLabel("บัญชีปลายทาง", { exact: true }), kind === "transfer" ? reserve.id : account);
    if (kind !== "transfer") await chooseOption(p, p.getByLabel(kind === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true }), categories[kind].id);
    const note = `${f.marker} browser ${kind}`; await p.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note); const saving = response(p, "POST", `/api/transactions/${kind}`); await p.getByRole("button", { name: kind === "income" ? "บันทึกรายรับ" : kind === "expense" ? "บันทึกรายจ่าย" : "บันทึกการโอนเงิน", exact: true }).click(); const saved = await saving; expect(saved.status()).toBe(201);
    const data = idSchema.parse(await saved.json()); expect(data.version).toBe(1); const body = z.object({ occurredAt: z.string() }).parse(saved.request().postDataJSON()); rows.push({ id: data.id, version: 1, type: kind, amount: kind === "income" ? "1000" : kind === "expense" ? "200" : "300", source: kind === "income" ? null : account, destination: kind === "expense" ? null : kind === "transfer" ? reserve.id : account, category: kind === "transfer" ? null : categories[kind].id, occurredAt: body.occurredAt, note }); exact();
  }
  balances("500", "300");
  const target = rows[0]; ensure(target, "conversion target");
  for (const kind of ["expense", "transfer", "income"] as const) {
    await p.goto(`/transactions/${target.id}/edit?returnTo=%2Ftransactions`); await p.getByRole("group", { name: "ประเภทธุรกรรม", exact: true }).getByRole("button", { name: kind === "income" ? "รายรับ" : kind === "expense" ? "รายจ่าย" : "โอนเงิน", exact: true }).click();
    if (kind !== "income") await chooseOption(p, p.getByLabel("บัญชีต้นทาง", { exact: true }), account); if (kind !== "expense") await chooseOption(p, p.getByLabel("บัญชีปลายทาง", { exact: true }), kind === "transfer" ? reserve.id : account); if (kind !== "transfer") await chooseOption(p, p.getByLabel(kind === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true }), categories[kind].id);
    await p.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("4.00"); await expect(p.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("4.00"); await expect(p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeEnabled(); const saving = response(p, "PATCH", `/api/transactions/${target.id}`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await saving).status()).toBe(200); await returnedToTransactions(p); target.type = kind; target.amount = "400"; target.version++; target.source = kind === "income" ? null : account; target.destination = kind === "expense" ? null : kind === "transfer" ? reserve.id : account; target.category = kind === "transfer" ? null : categories[kind].id; exact(); balances(kind === "income" ? "-100" : "-900", kind === "transfer" ? "700" : "300");
  }
  const transfer = rows[2]; ensure(transfer, "Transfer target"); await p.goto(`/transactions/${transfer.id}/edit?returnTo=%2Ftransactions`); await expect(p.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("3.00"); await p.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.00"); await expect(p.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("1.00"); await expect(p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeEnabled(); const saving = response(p, "PATCH", `/api/transactions/${transfer.id}`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await saving).status()).toBe(200); await returnedToTransactions(p); transfer.amount = "100"; transfer.version++; exact(); balances("100", "100");
  const expense = rows[1]; ensure(expense, "Expense target"); await p.goto(`/transactions/${expense.id}/edit?returnTo=%2Ftransactions`); await expect(p.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("2.00"); await p.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.00"); await expect(p.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("1.00"); await expect(p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeEnabled(); const expenseSave = response(p, "PATCH", `/api/transactions/${expense.id}`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await expenseSave).status()).toBe(200); await returnedToTransactions(p); expense.amount = "100"; expense.version++; exact(); balances("200", "100");
  const adjustment = await f.send(p, { method: "POST", path: `/api/accounts/${account}/reconciliations`, key: randomUUID(), body: { actualBalanceMinor: "250", occurredAt: new Date().toISOString(), reason: `${f.marker} adjustment` } }); expect(adjustment.status).toBe(201); const adjusted = z.object({ differenceMinor: z.literal("50"), adjustment: idSchema }).parse(adjustment.payload); balances("250", "100");
  await p.goto(`/transactions/${adjusted.adjustment.id}/edit?returnTo=%2Ftransactions`); await expect(p.getByRole("combobox")).toHaveCount(0); await expect(p.getByLabel("เหตุผล", { exact: true })).toHaveValue(`${f.marker} adjustment`); await p.getByLabel("เหตุผล", { exact: true }).fill(`${f.marker} reason only`); await expect(p.getByLabel("เหตุผล", { exact: true })).toHaveValue(`${f.marker} reason only`); await expect(p.getByRole("button", { name: "บันทึกเหตุผล", exact: true })).toBeEnabled(); const reason = response(p, "PATCH", `/api/transactions/${adjusted.adjustment.id}/adjustment-reason`); await p.getByRole("button", { name: "บันทึกเหตุผล", exact: true }).click(); const reasonSaved = await reason; expect(reasonSaved.status()).toBe(200); expect(reasonSaved.request().postDataJSON()).toEqual({ version: 1, reason: `${f.marker} reason only` }); await returnedToTransactions(p);
  expect(f.sql(`SELECT count(*) FROM transactions WHERE id=${q(adjusted.adjustment.id)} AND type='adjustment' AND amount_minor=50 AND source_account_id IS NULL AND destination_account_id=${q(account)} AND category_id IS NULL AND version=2 AND note=${q(`${f.marker} reason only`)};`)).toBe("1"); balances("250", "100"); exact();
  await p.goto(`/transactions?search=${encodeURIComponent(`${f.marker} browser`)}&accountId=${account}`); await expect(p.getByRole("listitem").filter({ hasText: `${f.marker} browser` })).toHaveCount(3);
  expect((await f.send(p, { method: "POST", path: `/api/accounts/${account}/archive`, body: { version: 1, acknowledgedBalanceMinor: "250" } })).status).toBe(200);
  await categoryUI(p, await fresh(owner, categories.income.id), "archive"); exact(); balances("250", "100");
  await p.goto(`/transactions/${target.id}/edit?returnTo=%2Ftransactions`); await expect(p.getByLabel("บัญชีปลายทาง", { exact: true })).toContainText("เก็บถาวร"); await expect(p.getByLabel("หมวดรายรับ", { exact: true })).toContainText("เก็บถาวร");
  await expect(p.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(target.note); target.note += " archived originals"; await p.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(target.note); const retaining = response(p, "PATCH", `/api/transactions/${target.id}`); await p.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await retaining).status()).toBe(200); await returnedToTransactions(p); target.version++; exact(); balances("250", "100");
  const retained = await f.read(p, `/api/transactions/${target.id}`); ensure(isTransactionDetail(retained), "combined archived detail"); expect(retained).toMatchObject({ destinationAccountArchived: true, categoryArchived: true });
  await p.goto("/transactions/new?type=income"); await p.getByLabel("บัญชีปลายทาง", { exact: true }).click(); await expect(p.getByRole("option").and(p.locator(`[data-value="${account}"]`))).toHaveCount(0); await p.keyboard.press("Escape"); await p.getByLabel("หมวดรายรับ", { exact: true }).click(); await expect(p.getByRole("option").and(p.locator(`[data-value="${categories.income.id}"]`))).toHaveCount(0); await p.keyboard.press("Escape");
  for (const row of [...rows, { id: adjusted.adjustment.id, type: "adjustment", version: 2, amount: "50", source: null, destination: account, category: null, occurredAt: "", note: `${f.marker} reason only` }]) {
    await p.goto(`/transactions?search=${encodeURIComponent(row.note)}&accountId=${account}`); const item = p.getByRole("listitem").filter({ hasText: row.note }); await expect(item).toHaveCount(1); await expect(item).toContainText("เก็บถาวร");
    await item.getByRole("button", { name: /^ลบรายการ/ }).click(); const deleting = response(p, "DELETE", `/api/transactions/${row.id}`); await p.getByRole("button", { name: "ยืนยันลบ", exact: true }).click(); const deleted = await deleting; expect(deleted.status()).toBe(200); row.version++;
    expect(f.sql(`SELECT count(*) FROM transactions WHERE id=${q(row.id)} AND user_id=${q(f.owner ?? "")} AND type=${q(row.type)} AND amount_minor=${row.amount} AND version=${row.version} AND deleted_at IS NOT NULL AND undo_expires_at IS NOT NULL AND undo_token_hash IS NOT NULL;`)).toBe("1");
    balances(row.type === "income" ? "-150" : row.type === "adjustment" ? "200" : "350", row.type === "transfer" ? "0" : "100");
    const undoing = response(p, "POST", "/api/transactions/undo"); await p.locator(`button[aria-describedby="undo-summary-${row.id}"]`).click(); const undone = await undoing; expect(undone.status()).toBe(200); row.version++;
    expect(f.sql(`SELECT count(*) FROM transactions WHERE id=${q(row.id)} AND user_id=${q(f.owner ?? "")} AND amount_minor=${row.amount} AND version=${row.version} AND deleted_at IS NULL AND undo_expires_at IS NULL AND undo_token_hash IS NULL;`)).toBe("1"); balances("250", "100"); await expect(item).toHaveCount(1); exact();
  }
  expect(f.sql(`SELECT count(*) FROM transactions t LEFT JOIN categories c ON c.id=t.category_id AND c.user_id=t.user_id WHERE t.user_id=${q(f.owner ?? "")} AND t.category_id IS NOT NULL AND c.id IS NULL;`)).toBe("0");
  expect(preserved([account, reserve.id], [categories.income.id, categories.expense.id], [...rows.map((r) => r.id), adjusted.adjustment.id])).toBe(before);
  f.record("TC-C09.archived-account-category-delete-undo", { archivedOriginalAccountAndCategoryRetained: true, newChoicesExcludeBoth: true, fourTypesActualBrowserDeleteUndo: true, literalBalancesAtEveryStage: true, versionsIncrementTwice: true, priorOwnedRowsUnchanged: true, danglingCategoryReferences: 0 });
  f.record("TC-C09.actual-browser-ledger", { incomeExpenseTransferCreate: true, allThreeEdited: true, incomeExpenseTransferConversions: true, exactLiteralTuplesVersions: true, exactBalances: "250,100", actualAdjustmentReasonOnly: true, searchFilterList: true, dedicatedZeroOpeningAccounts: true });
}

export async function runCategoryCJourneys({ first, second, page, otherPage, browser, primaryAccountId }: Scope) {
  const a = { f: first, p: page }, b = { f: second, p: otherPage };
  await crud(a, "owner-a"); await crud(b, "owner-b"); await boundaries(b, a); await system(b);
  const account = primaryAccountId; expect(second.sql(`SELECT count(*) FROM accounts WHERE user_id=${q(second.owner ?? "")} AND id=${q(account)} AND name=${q(`${second.marker} Primary`)} AND archived_at IS NULL AND opening_balance_minor=0 AND first_used_at IS NULL AND version=1;`)).toBe("1");
  await historyAndPermanentUsage(b, account); await conflicts(b, a, browser); await failures(b); await lateResponses(b); await financialRegression(b);
  const c = await second.category(otherPage, "expired session guard"); const before = whole(second);
  await categoryPage(otherPage);
  const captured = proofSignal<void>(), release = proofSignal<void>(), settled = proofSignal<void>();
  await otherPage.route("**/api/categories/management", (route) => second.track((async () => {
    const authenticated = await forward(second, route); expect(authenticated.status()).toBe(200); captured.resolve(); await release.promise;
    try { await route.fulfill({ response: authenticated }); } catch { ensure(new URL(otherPage.url()).pathname === "/login", "late session read failed before logout"); } finally { settled.resolve(); }
  })()));
  try {
    await otherPage.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await awaitProof(captured.promise, "authenticated snapshot before session expiry");
    second.sql(`UPDATE sessions SET created_at=LEAST(created_at,clock_timestamp()-interval '1 hour'),last_seen_at=clock_timestamp()-interval '2 seconds',expires_at=clock_timestamp()-interval '1 second' WHERE user_id=${q(second.owner ?? "")};`);
    expect((await getWire(otherPage, `/api/categories/${c.id}`)).status).toBe(401); const rejected = await second.send(otherPage, { method: "DELETE", path: `/api/categories/${c.id}`, body: { version: c.version } }); expect(rejected.status).toBe(401); expect(whole(second)).toBe(before);
    await otherPage.getByRole("button", { name: "ออกจากระบบ", exact: true }).click(); await expect(otherPage).toHaveURL(/\/login$/);
    release.resolve(); await awaitProof(settled.promise, "late authenticated snapshot after logout"); await expect(otherPage.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true })).toBeVisible(); await expect(otherPage.getByRole("heading", { name: c.name, exact: true })).toHaveCount(0); await expect(otherPage.getByRole("dialog")).toHaveCount(0); expect(whole(second)).toBe(before);
    second.record("TC-C06.expired-session", { controlledExpiryOfOwnedSessions: true, actualReadMutation401: true, exactLedgerNoWrite: true });
    second.record("TC-C08.held-read-expiry-logout", { realAuthenticatedReadHeldBeforeExpiry: true, actualLogoutToLogin: true, sessionResetDiscardsLateWorkspace: true, noLedgerWrite: true }, "controlled-network");
  } finally { release.resolve(); await otherPage.unroute("**/api/categories/management"); }
  second.record("TC-C12.budget-handoff", { runtimeImplemented: false, budgetRuntimePass: false, ownerAcceptancePending: true }, "fixture-isolation");
}
