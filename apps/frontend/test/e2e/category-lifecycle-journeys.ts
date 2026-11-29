import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import { z } from "zod";
import { isManagedCategorySnapshot } from "@/lib/api/category";
import type { ManagedCategoryResponse } from "@/lib/api/generated/ledger";
import { CategoryFixture, categoryUI, ensure } from "./category-lifecycle-fixture";
import { chooseOption } from "./controls";

export async function categoryPage(page: Page, category?: ManagedCategoryResponse) {
  await page.goto("/settings/categories");
  if (category) {
    await page.getByRole("tab", { name: category.type === "income" ? "รายรับ" : "รายจ่าย", exact: true }).click();
    await page.getByRole("tab", { name: category.archived ? "เก็บไว้" : "ใช้งาน", exact: true }).click();
  }
}
export async function editMetadata(page: Page, base: ManagedCategoryResponse, name: string, color = base.color, icon = base.icon) {
  await categoryPage(page, base); await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click();
  if (!base.systemDefault) await page.getByLabel("ชื่อหมวด", { exact: true }).fill(name);
  await chooseOption(page, page.getByLabel("สีหมวด", { exact: true }), color); await chooseOption(page, page.getByLabel("ไอคอนหมวด", { exact: true }), icon);
  const response = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${base.id}` && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await response).status()).toBe(200); await expect(page.getByRole("dialog")).toHaveCount(0);
}
async function fresh(fixture: CategoryFixture, page: Page, id: string) { const category = (await fixture.categories(page)).find((item) => item.id === id); ensure(category, "category expected"); return category; }
async function transaction(fixture: CategoryFixture, page: Page, accountId: string, category: ManagedCategoryResponse, alias: string) {
  const income = category.type === "income";
  const result = await fixture.send(page, { method: "POST", path: `/api/transactions/${income ? "income" : "expense"}`, key: randomUUID(), body: { [income ? "destinationAccountId" : "sourceAccountId"]: accountId, categoryId: category.id, amountMinor: "100", occurredAt: new Date().toISOString(), note: `${fixture.marker} ${alias}` } });
  expect(result.status).toBe(201); return z.object({ id: z.string() }).parse(result.payload).id;
}
export async function runCategoryJourneys(fixture: CategoryFixture, page: Page, browser: Browser) {
  await fixture.register(page); const account = await fixture.account(page, "หลัก", fixture.needsFirstAccount()); await fixture.account(page, "สำรอง");
  await page.goto("/settings"); await page.getByRole("link", { name: "จัดการหมวดหมู่", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/categories$/); await expect(page.getByRole("heading", { name: "จัดการหมวดหมู่", exact: true })).toBeVisible();
  await expect(page).toHaveTitle(/Finance Tracker/); await expect(page.locator("nextjs-portal")).toHaveCount(0);
  const initial = await fixture.categories(page); expect(initial.filter((item) => item.systemDefault)).toHaveLength(2);
  fixture.record("TC-B01.settings-groups", { linked: true, protectedOtherTypes: 2, identityByID: true });
  await page.getByRole("button", { name: "เพิ่มหมวดใหม่", exact: true }).click(); await page.getByLabel("ชื่อหมวด", { exact: true }).fill(`${fixture.marker} สร้าง`);
  const createdResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/categories" && response.request().method() === "POST");
  await page.getByRole("button", { name: "เพิ่มหมวด", exact: true }).click(); const createdWire = await createdResponse; expect(createdWire.status()).toBe(201);
  const createdPayload: unknown = await createdWire.json(); ensure(isManagedCategorySnapshot(createdPayload), "created UI contract"); let created = createdPayload.category;
  await expect(page.getByRole("dialog")).toHaveCount(0); await editMetadata(page, created, `${fixture.marker} แก้แล้ว`, "#DC2626", "utensils"); created = await fresh(fixture, page, created.id);
  await page.reload(); await expect(page.getByRole("heading", { name: created.name, exact: true })).toBeVisible(); expect(created).toMatchObject({ color: "#DC2626", icon: "utensils", version: 2 });
  fixture.record("TC-B02.create-edit-reload", { create: 201, edit: 200, version: 2, appearancePersisted: true });
  for (const system of initial.filter((item) => item.systemDefault)) {
    await editMetadata(page, system, system.name, "#2563EB", "sparkles"); const customized = await fresh(fixture, page, system.id);
    expect(customized).toMatchObject({ name: system.name, color: "#2563EB", icon: "sparkles" });
    const prep = await fixture.send(page, { method: "POST", path: "/api/onboarding/prepare", body: undefined }); expect(prep.status).toBe(204);
    expect(await fresh(fixture, page, system.id)).toMatchObject({ color: "#2563EB", icon: "sparkles", version: customized.version });
    await categoryPage(page, customized); expect(await page.getByRole("button", { name: "เก็บหมวด อื่น ๆ", exact: true }).count()).toBe(0); expect(await page.getByRole("button", { name: "ลบถาวร อื่น ๆ", exact: true }).count()).toBe(0);
  }
  let ordinary = initial.find((item) => !item.systemDefault && item.type === "income" && item.name === "เงินเดือน"); ensure(ordinary, "ordinary default");
  if (ordinary.archived) { await categoryUI(page, ordinary, "unarchive"); ordinary = await fresh(fixture, page, ordinary.id); expect(ordinary.archived).toBe(false); fixture.record("fixture.interrupted-seed-preparation", { exactCanonicalOwnedSeed: true, explicitUnarchive: true, freshStateRead: true }, "fixture-isolation"); }
  await categoryUI(page, ordinary, "archive"); await categoryUI(page, await fresh(fixture, page, ordinary.id), "unarchive");
  fixture.record("TC-B03.system-and-seeded", { bothOtherCustomized: true, reentryPreserves: true, ordinarySeededArchiveUnarchive: true });
  const used = await fixture.category(page, "ใช้แล้ว"), unused = await fixture.category(page, "ไม่ใช้");
  const transactionID = await transaction(fixture, page, account.id, used, "history");
  const beforeArchive = fixture.financialFingerprint();
  await categoryUI(page, await fresh(fixture, page, used.id), "archive"); await categoryUI(page, unused, "archive");
  expect(fixture.financialFingerprint()).toBe(beforeArchive);
  const active = z.array(z.object({ id: z.string() })).parse(await fixture.read(page, "/api/categories/income")); expect(active.some((item) => item.id === used.id || item.id === unused.id)).toBe(false);
  const preferences = z.object({ categoryIds: z.array(z.string()) }).parse(await fixture.read(page, "/api/transactions/form-preferences?type=income")); expect(preferences.categoryIds).not.toContain(used.id);
  const detail = z.object({ categoryId: z.string(), categoryName: z.string(), categoryArchived: z.boolean() }).parse(await fixture.read(page, `/api/transactions/${transactionID}`)); expect(detail).toMatchObject({ categoryId: used.id, categoryName: used.name, categoryArchived: true });
  const filters = z.object({ categories: z.array(z.object({ id: z.string(), archived: z.boolean() })) }).parse(await fixture.read(page, "/api/transactions/filter-options")); expect(filters.categories.find((item) => item.id === used.id)?.archived).toBe(true);
  await page.goto(`/transactions?categoryId=${used.id}`); await expect(page.getByRole("listitem").filter({ hasText: `${fixture.marker} history` })).toHaveCount(1);
  fixture.record("TC-B04.archive-history", { usedAndUnusedArchive: true, activeChoicesAbsent: true, preferencesAbsent: true, detailAndFilterArchived: true, financialRowsBalancesUnchanged: true });
  const collision = await fixture.category(page, "ใช้แล้ว"); await categoryUI(page, await fresh(fixture, page, used.id), "unarchive", 422);
  await expect(page.getByRole("alertdialog")).toContainText("ชื่อชนกับหมวด"); await page.getByRole("button", { name: "เปลี่ยนชื่อหมวดที่เก็บไว้", exact: true }).click();
  const renamed = `${fixture.marker} คืนกลับ`; await page.getByLabel("ชื่อหมวด", { exact: true }).fill(renamed);
  const renameResponse = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${used.id}` && response.request().method() === "PATCH"); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await renameResponse).status()).toBe(200); await expect(page.getByRole("dialog")).toHaveCount(0);
  await categoryUI(page, await fresh(fixture, page, used.id), "unarchive"); expect((await fresh(fixture, page, used.id)).archived).toBe(false);
  expect((await fresh(fixture, page, collision.id)).archived).toBe(false); fixture.record("TC-B05.collision-rename-unarchive", { collision: 422, archivedRename: 200, separateUnarchive: 200 });
  await categoryUI(page, await fresh(fixture, page, unused.id), "delete", 204); expect((await fixture.categories(page)).some((item) => item.id === unused.id)).toBe(false);
  const changed = await fixture.category(page, "ก".repeat(50 - [...fixture.marker].length - 1)); expect([...changed.name]).toHaveLength(50); await categoryPage(page); await page.getByRole("button", { name: `ลบถาวร ${changed.name}`, exact: true }).click();
  await transaction(fixture, page, account.id, changed, "eligibility changed");
  const deleted = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${changed.id}` && response.request().method() === "DELETE"); await page.getByRole("button", { name: "ยืนยันลบหมวดถาวร", exact: true }).click(); expect((await deleted).status()).toBe(422);
  await expect(page.getByRole("alertdialog")).toContainText("จึงลบถาวรไม่ได้"); await page.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click(); await page.getByRole("button", { name: "ยกเลิก", exact: true }).click(); expect((await fresh(fixture, page, changed.id)).hasBeenUsed).toBe(true);
  await expect(page.getByRole("heading", { name: changed.name, exact: true })).toBeVisible(); fixture.record("TC-B06.delete-eligibility", { unusedDelete: 204, eligibilityChangedInDialog: 422, rowRetained: true, latestReadable: true });
  const remote = await fixture.remote(browser); await verifyConflictAndUnknown(fixture, page, remote, created);
  await verifyArchivedDrafts(fixture, page, remote, account.id, transactionID, used);
  await verifyPresentation(fixture, page, await fresh(fixture, page, changed.id));
}

async function verifyConflictAndUnknown(fixture: CategoryFixture, page: Page, remote: Page, base: ManagedCategoryResponse) {
  await categoryPage(page, base); await page.getByRole("button", { name: `แก้ไข ${base.name}`, exact: true }).click(); const draft = `${fixture.marker} ค่าของฉัน`; await page.getByLabel("ชื่อหมวด", { exact: true }).fill(draft);
  const latestName = `${fixture.marker} อีกเครื่อง`; const edited = await fixture.send(remote, { method: "PATCH", path: `/api/categories/${base.id}`, body: { version: base.version, name: latestName, color: base.color, icon: base.icon } }); expect(edited.status).toBe(200);
  const conflict = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${base.id}` && response.request().method() === "PATCH"); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await conflict).status()).toBe(409);
  await expect(page.getByLabel("ชื่อหมวด", { exact: true })).toHaveValue(draft);
  await page.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click(); await expect(page.getByText(new RegExp(`${latestName} · ใช้งาน · เวอร์ชัน 3`))).toBeVisible();
  await expect(page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeDisabled();
  await fixture.screenshot(page, "TC-B07-conflict-retained-draft"); await page.getByRole("button", { name: "ใช้เวอร์ชันล่าสุดและคงค่าที่กรอก", exact: true }).click(); await expect(page.getByLabel("ชื่อหมวด", { exact: true })).toHaveValue(draft);
  expect((await fresh(fixture, remote, base.id)).name).toBe(latestName);
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/categories/${base.id}` && response.request().method() === "PATCH"); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await saved).status()).toBe(200); await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await fresh(fixture, remote, base.id)).name).toBe(draft); fixture.record("TC-B07.two-context-conflict", { independentLoginSession: true, conflict: 409, retainedDraft: true, readAdoptSubmitSeparate: true, finalVersion: 4 });
  await categoryPage(page); let reads = 0;
  await page.route("**/api/categories/management", async (route) => { reads++; await route.abort("failed"); }); await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await expect(page.getByText(/โหลดหมวดไม่ได้/)).toBeVisible();
  await page.unroute("**/api/categories/management"); await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click(); await expect(page.getByRole("heading", { name: draft, exact: true })).toBeVisible(); fixture.record("TC-B08.read-only-retry", { failedReadCount: reads, noMutationReplay: true }, "controlled-network");
  const lostName = `${fixture.marker} ผลไม่แน่ชัด`; const lostCreate = await fixture.loss(page, "/api/categories", "POST");
  try {
    await page.getByRole("button", { name: "เพิ่มหมวดใหม่", exact: true }).click(); await page.getByLabel("ชื่อหมวด", { exact: true }).fill(lostName); await page.getByRole("button", { name: "เพิ่มหมวด", exact: true }).click(); expect((await lostCreate.committed).status).toBe(201); await lostCreate.delivered;
    await expect(page.getByText(/ยังยืนยันผลคำขอไม่ได้/)).toBeVisible(); await expect(page.getByLabel("ชื่อหมวด", { exact: true })).toHaveValue(lostName); await page.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click();
    await expect(page.getByRole("button", { name: "ตัดสินใจเริ่มคำขอสร้างใหม่", exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "เพิ่มหมวด", exact: true })).toBeDisabled();
    expect((await fixture.categories(remote)).filter((item) => item.name === lostName)).toHaveLength(1); expect(lostCreate.count()).toBe(1); await fixture.screenshot(page, "TC-B08-unknown-create-read");
    await page.getByRole("button", { name: "ปิด", exact: true }).click(); await page.getByRole("button", { name: "ทิ้งข้อมูล", exact: true }).click();
  } finally { await lostCreate.close(); }
  const lostTarget = (await fixture.categories(remote)).find((item) => item.name === lostName); ensure(lostTarget, "lost-create actual committed row"); const lostDelete = await fixture.loss(page, `/api/categories/${lostTarget.id}`, "DELETE");
  try {
    await page.getByRole("button", { name: `ลบถาวร ${lostName}`, exact: true }).click(); await page.getByRole("button", { name: "ยืนยันลบหมวดถาวร", exact: true }).click(); expect((await lostDelete.committed).status).toBe(204); await lostDelete.delivered;
    await expect(page.getByText(/ยังยืนยันผลคำขอไม่ได้/)).toBeVisible(); await page.getByRole("button", { name: "อ่านข้อมูลล่าสุด", exact: true }).click(); await page.getByRole("button", { name: "รับทราบข้อมูลล่าสุด", exact: true }).click();
    await expect(page.getByText(/ผลนี้ไม่พิสูจน์ว่าคำขอก่อนหน้าลบสำเร็จ/)).toBeVisible(); expect(lostDelete.count()).toBe(1); expect((await fixture.categories(remote)).some((item) => item.id === lostTarget.id)).toBe(false);
  } finally { await lostDelete.close(); }
  fixture.record("TC-B08.commit-then-loss", { actualCreateCommit: 201, createTruncatedJSON: true, actualDeleteCommit: 204, deleteResponseLost: true, oneAttemptEach: true, noReceiptOrReplayClaim: true }, "controlled-network");
}

async function verifyArchivedDrafts(fixture: CategoryFixture, page: Page, remote: Page, accountID: string, originalID: string, used: ManagedCategoryResponse) {
  const createCategory = await fixture.category(remote, "external create"); await page.goto("/transactions/new");
  await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), accountID); await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), createCategory.id); await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill("1.23"); const note = `${fixture.marker} retained create`; await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note);
  expect((await fixture.send(remote, { method: "POST", path: `/api/categories/${createCategory.id}/archive`, body: { version: createCategory.version } })).status).toBe(200);
  const create = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/transactions/income" && response.request().method() === "POST"); await page.getByRole("button", { name: "บันทึกรายรับ", exact: true }).click(); expect((await create).status()).toBe(422); await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("1.23"); await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(note); await expect(page.locator("#income-category-error")).not.toBeEmpty();
  const editCategory = await fixture.category(remote, "external edit"); await page.goto(`/transactions/${originalID}/edit?returnTo=%2Ftransactions`); await chooseOption(page, page.getByLabel("หมวดรายรับ", { exact: true }), editCategory.id); const editNote = `${fixture.marker} retained edit`; await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(editNote);
  expect((await fixture.send(remote, { method: "POST", path: `/api/categories/${editCategory.id}/archive`, body: { version: editCategory.version } })).status).toBe(200);
  const edit = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/transactions/${originalID}` && response.request().method() === "PATCH"); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await edit).status()).toBe(422); await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true })).toHaveValue(editNote); await expect(page.locator("#edit-category-error")).not.toBeEmpty();
  const currentUsed = await fresh(fixture, remote, used.id); expect((await fixture.send(remote, { method: "POST", path: `/api/categories/${used.id}/archive`, body: { version: currentUsed.version } })).status).toBe(200);
  await page.goto(`/transactions/${originalID}/edit?returnTo=%2Ftransactions`); await expect(page.getByLabel("หมวดรายรับ", { exact: true })).toContainText("เก็บถาวร");
  await page.getByLabel("หมวดรายรับ", { exact: true }).click(); await expect(page.getByRole("option").and(page.locator(`[data-value="${used.id}"]`))).toBeVisible(); await expect(page.getByRole("option").and(page.locator(`[data-value="${editCategory.id}"]`))).toHaveCount(0); await page.keyboard.press("Escape");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(`${fixture.marker} archived original edit`);
  const keep = page.waitForResponse((response) => new URL(response.url()).pathname === `/api/transactions/${originalID}` && response.request().method() === "PATCH"); await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click(); expect((await keep).status()).toBe(200);
  fixture.record("TC-B10.remote-archive-transaction-draft", { createCategoryRejected: 422, createDraftRetained: true, replacementEditRejected: 422, editDraftRetained: true, originalArchivedEdit: 200, otherArchivedNotSelectable: true, existingIntentProviders: true });
  await page.goto("/transactions/new?type=transfer"); await expect(page.getByRole("heading", { name: "โอนเงิน", exact: true })).toBeVisible(); expect(await page.locator('label[for*="category"]').count()).toBe(0);
  await page.goto(`/reconciliation?accountId=${accountID}`); expect(await page.locator('label[for*="category"]').count()).toBe(0);
  const reconciliation = await fixture.send(remote, { method: "POST", path: `/api/accounts/${accountID}/reconciliations`, key: randomUUID(), body: { actualBalanceMinor: "999", occurredAt: new Date().toISOString(), reason: `${fixture.marker} category-free adjustment` } }); expect(reconciliation.status).toBe(201);
  const receipt = z.object({ adjustment: z.object({ id: z.string() }) }).parse(reconciliation.payload);
  await page.goto(`/transactions/${receipt.adjustment.id}/edit?returnTo=%2Ftransactions`); await expect(page.getByRole("heading", { name: "แก้เหตุผล Adjustment", exact: true })).toBeVisible(); expect(await page.locator('label[for*="category"]').count()).toBe(0);
  const expense = await fixture.category(remote, "รายจ่าย", "expense"); await page.goto("/transactions/new?type=expense"); await page.getByLabel("หมวดรายจ่าย", { exact: true }).click(); await expect(page.getByRole("option").and(page.locator(`[data-value="${expense.id}"]`))).toBeVisible(); await expect(page.getByRole("option").and(page.locator(`[data-value="${used.id}"]`))).toHaveCount(0); await page.keyboard.press("Escape");
  fixture.record("TC-B11.transfer-adjustment-controls", { transferNoCategory: true, reconciliationNoCategory: true, adjustmentEditNoCategory: true, expenseChoicesCorrectType: true, detailedRegressionEvidence: "full Vitest suite" });
}

export async function verifyPresentation(fixture: CategoryFixture, page: Page, category: ManagedCategoryResponse) {
  await categoryPage(page, category);
  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) for (const theme of ["light", "dark"] as const) {
    await page.setViewportSize(viewport); await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
    for (const action of ["แก้ไข", "เก็บหมวด", "ลบถาวร"]) {
      const button = page.getByRole("button", { name: `${action} ${category.name}`, exact: true }); await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox(); ensure(box, "long-name action visible"); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(box.height).toBeGreaterThanOrEqual(viewport.width < 768 ? 44 : 36); expect(await button.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    }
    const trigger = page.getByRole("button", { name: `เก็บหมวด ${category.name}`, exact: true }); await trigger.focus(); await page.keyboard.press("Enter"); const dialog = page.getByRole("alertdialog"); await expect(dialog).toBeVisible(); const cancel = dialog.getByRole("button", { name: "ยกเลิก", exact: true }); await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "ยืนยันเก็บหมวด", exact: true })).toBeFocused(); await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width); expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    for (const button of await dialog.getByRole("button").all()) { await button.scrollIntoViewIfNeeded(); const box = await button.boundingBox(); ensure(box, "visible dialog action"); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewport.width); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(viewport.height); expect(box.height).toBeGreaterThanOrEqual(viewport.width < 768 ? 44 : 36); }
    await fixture.screenshot(page, `TC-B12-confirm-${theme}-${viewport.width}x${viewport.height}`); await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
    await fixture.screenshot(page, `TC-B12-list-${theme}-${viewport.width}x${viewport.height}`);
    await page.getByRole("button", { name: `แก้ไข ${category.name}`, exact: true }).click(); await expect(page.getByLabel("ชื่อหมวด", { exact: true })).toBeFocused(); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width); expect(await page.getByRole("dialog").evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1); await fixture.screenshot(page, `TC-B12-editor-${theme}-${viewport.width}x${viewport.height}`); await page.keyboard.press("Escape");
    fixture.record(`TC-B12.${theme}.${viewport.width}x${viewport.height}`, { overflow: false, keyboardTrap: true, focusReturned: true, labelledEditor: true, nameCodepoints: [...category.name].length, longNameActionsNotClipped: true });
  }
}
