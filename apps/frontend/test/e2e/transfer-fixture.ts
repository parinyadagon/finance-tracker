import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { expect, type Page, type Response, type Route, type TestInfo } from "@playwright/test";
import type { CreateAccountRequest, UpdateTransactionRequest } from "@/lib/api/generated/ledger";
import { isAccountList, isAccountSummary } from "@/lib/api/account";
import { isTransactionDetail } from "@/lib/api/transaction";
import { isIncomeCategoryList, isExpenseCategoryList, isTransactionPage, isTransferResponse } from "@/features/transactions/api/contract";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";
import { checkBaseUICSP, type BaseUICSPReceipt } from "./base-ui-csp-fixture";

export type TransferFixtureIdentity = { identifier: string; password: string; register: boolean };
type MoneyExpectation = { a: string; b: string; total: string };
type Receipt = { step: string; expected: MoneyExpectation; actual: MoneyExpectation; id?: string; version?: number; rows: number; allRowsExpected: string; allRowsActual: string };
type WireEvidence = { step: string; requests: number; sameKey?: boolean; sameBody?: boolean; sameResult?: boolean; status?: number };
type ConsoleMessage = { type: () => string; text: () => string };
type WireAttempt = { key: string | undefined; body: string | null; status: number; result: unknown };
type FailedResponse = { method: string; path: string; status: number; resourceType: string };
type NavigationReceipt = { width: number; sixSlots: boolean; availableLinks: boolean; plannedDisabled: boolean; keyboardSkipsPlanned: boolean; noOverflow: boolean; activationStayedOnPage: boolean };

async function checkNavigationAvailability(page: Page, receipts: NavigationReceipt[]) {
  const navigation = page.getByRole("navigation", { name: "เมนูหลัก" });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(navigation.getByRole("listitem")).toHaveCount(6);
    await expect(navigation.getByRole("link")).toHaveCount(4);
    expect(await navigation.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href")))).toEqual(["/", "/transactions", "/transactions/new", "/settings"]);
    const originalURL = page.url();
    for (const label of ["งบประมาณ", "รายงาน"]) {
      const planned = navigation.getByRole("button", { name: `${label} ยังไม่พร้อมใช้งาน`, exact: true });
      await expect(planned).toBeDisabled();
      await expect(planned).not.toHaveAttribute("href");
      await planned.hover();
      const box = await planned.boundingBox();
      if (!box) throw new Error("Planned navigation item is not visible");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      expect(page.url()).toBe(originalURL);
    }
    await navigation.getByRole("link", { name: "เพิ่มรายการ", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(navigation.getByRole("link", { name: "ตั้งค่า", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const bounds = await navigation.boundingBox();
    if (!bounds) throw new Error("Main navigation is not visible");
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    receipts.push({ width, sixSlots: true, availableLinks: true, plannedDisabled: true, keyboardSkipsPlanned: true, noOverflow: true, activationStayedOnPage: true });
  }
}

async function hydrate(page: Page, button: string, field: string) {
  await expect.poll(async () => {
    await page.getByRole("button", { name: button, exact: true }).click();
    return page.getByLabel(field, { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
}

export async function signInTransferFixture(page: Page, identity: TransferFixtureIdentity) {
  if (identity.register) {
    await page.goto("/sign-up");
    await hydrate(page, "สร้างบัญชี", "ชื่อผู้ใช้");
    await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(identity.identifier);
    await page.getByLabel("อีเมล", { exact: true }).fill(`${identity.identifier}@example.com`);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(identity.password);
    await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(identity.password);
    const response = page.waitForResponse(value => value.url().endsWith("/api/auth/sign-up") && value.request().method() === "POST");
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
    expect((await response).status()).toBe(201);
    await expect(page).toHaveURL(/\/onboarding$/);
  } else {
    await page.goto("/login");
    await hydrate(page, "เข้าสู่ระบบ", "อีเมลหรือชื่อผู้ใช้");
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้", { exact: true }).fill(identity.identifier);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(identity.password);
    const response = page.waitForResponse(value => value.url().endsWith("/api/auth/login") && value.request().method() === "POST");
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    expect((await response).status()).toBe(200);
    await expect(page).not.toHaveURL(/\/login$/);
  }
  const onboarding = page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true });
  await expect(onboarding.or(page.getByRole("heading", { name: /ภาพรวมเดือน/ }))).toBeVisible();
  if (await onboarding.isVisible()) {
    await hydrate(page, "สร้างบัญชีแรก", "ชื่อบัญชี");
    await page.getByLabel("ชื่อบัญชี", { exact: true }).fill("FT16 fixture base");
    await page.getByRole("button", { name: "เงินสด", exact: true }).click();
    await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("0");
    const response = page.waitForResponse(value => value.url().endsWith("/api/onboarding/complete") && value.request().method() === "POST");
    await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
    expect((await response).status()).toBe(201);
  }
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
}

async function read(page: Page, path: string): Promise<unknown> {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`FT16 read status ${response.status}`);
    return response.json();
  }, path);
}
async function mutate(page: Page, path: string, method: string, body: unknown, key?: string) {
  return page.evaluate(async ({ path, method, body, key }) => {
    const bootstrap = await fetch("/api/auth/csrf", { cache: "no-store" });
    if (!bootstrap.ok) throw new Error("FT16 CSRF bootstrap failed");
    const { token } = await bootstrap.json();
    const response = await fetch(path, { method, headers: { "Content-Type": "application/json", "X-CSRF-Token": token, ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
    const payload: unknown = await response.json();
    return { status: response.status, payload };
  }, { path, method, body, key });
}
async function accounts(page: Page) {
  const result = await read(page, "/api/accounts");
  if (!isAccountList(result)) throw new Error("FT16 invalid account response");
  return result;
}
async function detail(page: Page, id: string) {
  const result = await read(page, `/api/transactions/${id}`);
  if (!isTransactionDetail(result)) throw new Error("FT16 invalid detail response");
  expect(result.id).toBe(id);
  return result;
}
async function addAccount(page: Page, name: string, openingBalanceMinor: string) {
  const trackingStartDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const body: CreateAccountRequest = { name, type: "cash", openingBalanceMinor, trackingStartDate };
  const result = await mutate(page, "/api/accounts", "POST", body);
  expect(result.status).toBe(201);
  if (!isAccountSummary(result.payload)) throw new Error("FT16 invalid created account");
  return result.payload;
}
function gate() {
  let release = () => {};
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
async function holdCommit(page: Page, path: string, method: "POST" | "PATCH", status: number, finish: "abort" | "fulfill" = "abort") {
  const release = gate(), completed = gate();
  const attempts: WireAttempt[] = [];
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  const pattern = `**${path}`;
  const handler = async (route: Route) => {
    if (route.request().method() !== method) { await route.continue(); return; }
    const headers = await route.request().allHeaders();
    const response = await route.fetch({ url: `${target.baseURL}${path}`, headers: { ...headers, Host: target.host } });
    const result: unknown = await response.json();
    expect(response.status()).toBe(status);
    attempts.push({ key: headers["idempotency-key"], body: route.request().postData(), status: response.status(), result });
    if (attempts.length === 1) {
      await release.promise;
      try { if (finish === "fulfill") await route.fulfill({ response }); else await route.abort("failed"); }
      catch (error) { if (finish !== "fulfill" || new URL(page.url()).pathname !== "/login") throw error; }
      finally { completed.release(); }
    } else await route.fulfill({ response });
  };
  await page.route(pattern, handler);
  return {
    attempts,
    committed: () => expect.poll(() => attempts.length, { message: `FT16 ${method} ${path} committed exactly once` }).toBe(1),
    release: release.release, completed: completed.promise, remove: () => page.unroute(pattern, handler),
  };
}

async function fillTransfer(page: Page, source: string, destination: string, amount: string, note: string) {
  await chooseOption(page, page.getByLabel("บัญชีต้นทาง", { exact: true }), source);
  await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), destination);
  await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).fill(amount);
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)", { exact: true }).fill(note);
  await expect(page.getByLabel(/หมวด/)).toHaveCount(0);
}

export async function runTransferOracle(page: Page, foreignPage: Page, owner: TransferFixtureIdentity, info: TestInfo) {
  const marker = `FT16-${randomUUID()}`;
  const receipts: Receipt[] = [], consoleErrors: string[] = [], pageErrors: string[] = [];
  const failedResponses: FailedResponse[] = [];
  const wireEvidence: WireEvidence[] = [];
  const cspReceipts: BaseUICSPReceipt[] = [];
  const navigationReceipts: NavigationReceipt[] = [];
  const captureConsole = (message: ConsoleMessage) => {
    if (message.type() === "error") consoleErrors.push(message.text().replace(/https?:\/\/[^\s]+/g, value => { try { return new URL(value).pathname; } catch { return "[url]"; } }));
  };
  const captureResponse = (response: Response) => {
    if (response.status() >= 400) failedResponses.push({ method: response.request().method(), path: new URL(response.url()).pathname, status: response.status(), resourceType: response.request().resourceType() });
  };
  page.on("console", captureConsole); page.on("pageerror", error => pageErrors.push(error.name));
  page.on("response", captureResponse);
  const unrelatedAccounts = await accounts(page);
  const unrelatedTotal = unrelatedAccounts.reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0));
  const baselinePage = await read(page, "/api/transactions?pageSize=20");
  if (!isTransactionPage(baselinePage)) throw new Error("FT16 initial owner list invalid");
  const baselineCount = BigInt(baselinePage.total);
  const a = await addAccount(page, `${marker} A`, "100000"), b = await addAccount(page, `${marker} B`, "200000");
  const scope = `search=${encodeURIComponent(marker)}&pageSize=20`;
  async function check(step: string, expected: MoneyExpectation, rows: number, id?: string, version?: number) {
    const current = await accounts(page);
    const av = current.find(value => value.id === a.id), bv = current.find(value => value.id === b.id);
    if (!av || !bv) throw new Error("FT16 oracle account disappeared");
    const actual = { a: av.balanceMinor, b: bv.balanceMinor, total: (BigInt(av.balanceMinor) + BigInt(bv.balanceMinor)).toString() };
    expect(actual, step).toEqual(expected);
    const list = await read(page, `/api/transactions?${scope}`);
    if (!isTransactionPage(list)) throw new Error("FT16 invalid oracle list");
    expect(list.items).toHaveLength(rows); expect(list.total).toBe(String(rows));
    if (id && version !== undefined) expect(await detail(page, id)).toMatchObject({ id, version });
    const allRows = await read(page, "/api/transactions?pageSize=20");
    if (!isTransactionPage(allRows)) throw new Error("FT16 unfiltered owner list invalid");
    const allRowsExpected = (baselineCount + BigInt(rows)).toString();
    expect(allRows.total, `${step} has no opening Income, fee or extra row`).toBe(allRowsExpected);
    receipts.push({ step, expected, actual, id, version, rows, allRowsExpected, allRowsActual: allRows.total });
  }
  async function capture(name: string) {
    await expect(page.locator("nextjs-portal")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 1440);
    const path = info.outputPath(`${name}.png`);
    await page.getByRole("main").screenshot({ path });
    await info.attach(name, { path, contentType: "image/png" });
  }
  try {
    await check("opening balances via public API", { a: "100000", b: "200000", total: "300000" }, 0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/transactions/new?type=transfer");
    await expect(page.getByRole("heading", { name: "โอนเงิน", exact: true })).toBeVisible();
    await checkNavigationAvailability(page, navigationReceipts);
    await checkBaseUICSP(page, cspReceipts);
    await fillTransfer(page, a.id, b.id, "100.00", `${marker} T1`);
    const create = await holdCommit(page, "/api/transactions/transfer", "POST", 201);
    try {
      await page.getByLabel("จำนวนเงิน (บาท)", { exact: true }).focus();
      await page.keyboard.press("ControlOrMeta+A"); await page.keyboard.type("100.00");
      await page.getByRole("button", { name: "บันทึกการโอนเงิน", exact: true }).focus();
      await page.keyboard.press("Enter");
      await page.locator("form").evaluate(form => { if (!(form instanceof HTMLFormElement)) throw new Error("Transfer form missing"); form.requestSubmit(); });
      await create.committed();
      expect(create.attempts).toHaveLength(1);
      await page.getByRole("tab", { name: "รายรับ", exact: true }).click();
      create.release(); await create.completed;
      await page.getByRole("tab", { name: "โอนเงิน", exact: true }).click();
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("100.00");
      await expect(page.getByLabel("บัญชีปลายทาง", { exact: true })).toBeDisabled();
      await capture("ft16-desktop-frozen-transfer");
      await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
      await expect(page.getByText("บันทึกการโอนเงินแล้ว", { exact: true })).toBeVisible();
      expect(create.attempts).toHaveLength(2);
      expect(create.attempts[1]).toEqual(create.attempts[0]);
      wireEvidence.push({ step: "real committed201 aborted, double-submit and remount replay", requests: 2, sameKey: true, sameBody: true, sameResult: true });
    } finally { create.release(); await create.remove(); }
    const first = create.attempts[0];
    if (!isTransferResponse(first.result) || !first.body || !first.key) throw new Error("FT16 create receipt invalid");
    const id = first.result.id;
    expect(first.result.version).toBe(1);
    await check("T1 A to B100", { a: "90000", b: "210000", total: "300000" }, 1, id, 1);
    const committedDetail = await detail(page, id);
    const changed = { sourceAccountId: a.id, destinationAccountId: b.id, amountMinor: "10000", occurredAt: committedDetail.occurredAt, note: committedDetail.note ?? undefined };
    const conflict = await mutate(page, "/api/transactions/transfer", "POST", { ...changed, amountMinor: "10001" }, first.key);
    expect(conflict.status).toBe(409);
    await check("changed body same key unchanged", { a: "90000", b: "210000", total: "300000" }, 1, id, 1);
    await fillTransfer(page, b.id, a.id, "40", `${marker} T2`);
    const secondCreated = page.waitForResponse(value => value.url().endsWith("/api/transactions/transfer") && value.request().method() === "POST");
    await page.getByRole("button", { name: "บันทึกการโอนเงิน", exact: true }).click();
    expect((await secondCreated).status()).toBe(201);
    await expect(page.getByText("บันทึกการโอนเงินแล้ว", { exact: true })).toBeVisible();
    await check("T2 B to A40", { a: "94000", b: "206000", total: "300000" }, 2, id, 1);

    await page.goto(`/transactions/${id}/edit`);
    const editAmount = page.getByLabel("จำนวนเงิน (บาท)", { exact: true });
    await expect(editAmount).toHaveValue("100.00");
    await editAmount.focus();
    await editAmount.press("ControlOrMeta+A");
    await editAmount.pressSequentially("150");
    await expect(editAmount).toHaveValue("150");
    const edit = await holdCommit(page, `/api/transactions/${id}`, "PATCH", 200);
    try {
      await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      await edit.committed(); edit.release(); await edit.completed;
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      await page.getByRole("button", { name: "ตรวจผล / โหลดข้อมูลล่าสุด", exact: true }).click();
      await page.getByRole("button", { name: "ใช้ผลล่าสุดและกลับรายการ", exact: true }).click();
      await expect(page).toHaveURL(/\/transactions$/);
      expect(edit.attempts).toHaveLength(1);
      wireEvidence.push({ step: "real committed PATCH150 aborted, latest-read resolves without replay", requests: 1 });
    } finally { edit.release(); await edit.remove(); }
    await check("T1 amount150", { a: "89000", b: "211000", total: "300000" }, 2, id, 2);

    const income = await read(page, "/api/categories/income"), expense = await read(page, "/api/categories/expense");
    if (!isIncomeCategoryList(income) || !isExpenseCategoryList(expense) || !income[0] || !expense[0]) throw new Error("FT16 active default categories missing");
    const conversions = [
      { type: "income", label: "รายรับ", expected: { a: "104000", b: "211000", total: "315000" } },
      { type: "expense", label: "รายจ่าย", expected: { a: "89000", b: "196000", total: "285000" } },
      { type: "transfer", label: "โอนเงิน", expected: { a: "89000", b: "211000", total: "300000" } },
      { type: "expense", label: "รายจ่าย", expected: { a: "89000", b: "196000", total: "285000" } },
      { type: "income", label: "รายรับ", expected: { a: "104000", b: "211000", total: "315000" } },
      { type: "transfer", label: "โอนเงิน", expected: { a: "89000", b: "211000", total: "300000" } },
    ] as const;
    let version = 2;
    for (const conversion of conversions) {
      const before = await detail(page, id);
      await page.goto(`/transactions/${id}/edit`);
      await expect(editAmount).toHaveValue("150.00");
      await page.getByRole("button", { name: conversion.label, exact: true }).click();
      if (conversion.type !== "income") await chooseOption(page, page.getByLabel("บัญชีต้นทาง", { exact: true }), a.id);
      if (conversion.type !== "expense") await chooseOption(page, page.getByLabel("บัญชีปลายทาง", { exact: true }), b.id);
      if (conversion.type !== "transfer") await chooseOption(page, page.getByLabel(conversion.type === "income" ? "หมวดรายรับ" : "หมวดรายจ่าย", { exact: true }), conversion.type === "income" ? income[0].id : expense[0].id);
      const response = page.waitForResponse(value => value.url().endsWith(`/api/transactions/${id}`) && value.request().method() === "PATCH");
      await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      const saved = await response;
      expect(saved.status()).toBe(200);
      const body: unknown = await saved.json();
      if (!isTransactionDetail(body)) throw new Error("FT16 conversion detail invalid");
      version++;
      expect(body).toMatchObject({ id, version, type: conversion.type, occurredAt: before.occurredAt });
      expect(body.sourceAccountId).toBe(conversion.type === "income" ? null : a.id);
      expect(body.destinationAccountId).toBe(conversion.type === "expense" ? null : b.id);
      expect(body.categoryId).toBe(conversion.type === "transfer" ? null : conversion.type === "income" ? income[0].id : expense[0].id);
      await expect(page).toHaveURL(/\/transactions$/);
      await check(`${before.type} to ${conversion.type}`, conversion.expected, 2, id, version);
    }
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(`/transactions/${id}/edit`);
    await expect(page.getByLabel("บัญชีต้นทาง", { exact: true })).toBeVisible();
    await capture("ft16-320px-transfer-editor");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/transactions?${scope}`);
    await capture("ft16-mobile-two-logical-transactions");
    const row = page.getByRole("listitem").filter({ hasText: `${marker} T1` });
    await row.getByRole("button", { name: /^ลบรายการ/ }).click();
    const deletion = page.waitForResponse(value => value.url().endsWith(`/api/transactions/${id}`) && value.request().method() === "DELETE");
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    expect((await deletion).status()).toBe(200);
    const undo = page.locator(`button[aria-describedby="undo-summary-${id}"]`);
    await expect(undo).toBeVisible();
    await expect(undo).toBeEnabled();
    await expect(row).toHaveCount(0);
    await check("Delete whole T1", { a: "104000", b: "196000", total: "300000" }, 1);
    const restoration = page.waitForResponse(value => value.url().endsWith("/api/transactions/undo") && value.request().method() === "POST");
    await undo.click();
    expect((await restoration).status()).toBe(200);
    await expect(row).toHaveCount(1);
    await check("Undo restores both roles", { a: "89000", b: "211000", total: "300000" }, 2, id, version + 2);
    await page.reload();
    await check("durable reload same two logical rows", { a: "89000", b: "211000", total: "300000" }, 2, id, version + 2);
    await page.goto("/transactions/new?type=transfer");
    await expect(page.getByLabel("บัญชีต้นทาง", { exact: true })).toContainText(b.name);
    await expect(page.getByLabel("บัญชีปลายทาง", { exact: true })).toContainText("เลือกบัญชีปลายทาง");
    await page.goto("/settings/accounts");
    await expect(page.getByText(a.name, { exact: true })).toBeVisible();
    await expect(page.getByText(b.name, { exact: true })).toBeVisible();
    const accountSection = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: a.name, exact: true }) });
    await expect(accountSection).toContainText("฿890.00");
    const destinationSection = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: b.name, exact: true }) });
    await expect(destinationSection).toContainText("฿2,110.00");
    await capture("ft16-mobile-current-account-balances");
    await page.goto("/");
    const total = unrelatedTotal + BigInt(300000);
    const whole = new Intl.NumberFormat("th-TH", { numberingSystem: "latn" }).format((total < BigInt(0) ? -total : total) / BigInt(100));
    const totalText = `${total < BigInt(0) ? "−" : ""}฿${whole}.${((total < BigInt(0) ? -total : total) % BigInt(100)).toString().padStart(2, "0")}`;
    await expect(page.getByLabel(`ยอดเงินรวม ${totalText}`, { exact: true })).toBeVisible();
    await capture("ft16-mobile-dashboard-total");

    const foreignBefore = await accounts(foreignPage), ownerBefore = await accounts(page);
    const own = foreignBefore[0];
    const ownCategories = await read(foreignPage, "/api/categories/income");
    if (!own || !isIncomeCategoryList(ownCategories) || !ownCategories[0]) throw new Error("FT16 foreign own references missing");
    const forbiddenRead = await foreignPage.evaluate(async id => (await fetch(`/api/transactions/${id}`)).status, id);
    expect(forbiddenRead).toBe(404);
    const foreignCommand: UpdateTransactionRequest = { type: "income", destinationAccountId: own.id, categoryId: ownCategories[0].id, amountMinor: "100", occurredAt: new Date().toISOString(), version: version + 2 };
    expect((await mutate(foreignPage, `/api/transactions/${id}`, "PATCH", foreignCommand)).status).toBe(404);
    expect((await mutate(foreignPage, `/api/transactions/${id}`, "DELETE", { version: version + 2 })).status).toBe(404);
    expect(await accounts(page)).toEqual(ownerBefore); expect(await accounts(foreignPage)).toEqual(foreignBefore);
    const foreignList = await read(foreignPage, `/api/transactions?${scope}`);
    if (!isTransactionPage(foreignList)) throw new Error("FT16 foreign list invalid");
    expect(foreignList.items).toEqual([]);
    wireEvidence.push({ step: "foreign GET PATCH DELETE denied with valid own references and unchanged both owners", requests: 3, status: 404 });
    await lateSessionProbe(page, owner, marker, wireEvidence);
    expect(pageErrors).toEqual([]);
    expect(failedResponses.filter(response => response.path === "/budget" || response.path === "/reports")).toEqual([]);
    expect(consoleErrors.filter(value => !value.includes("net::ERR_FAILED") && !value.includes("409"))).toEqual([]);
  } finally {
    page.off("console", captureConsole);
    page.off("response", captureResponse);
    const path = info.outputPath("ft16-receipts.json");
    await writeFile(path, JSON.stringify({ scope: "isolated public-API-seeded A/B pair; unrelated accounts excluded", receipts, wireEvidence, cspReceipts, navigationReceipts, pageErrors, consoleErrors, failedResponses, ownerAcceptance: "PENDING" }, null, 2));
    await info.attach("ft16-redacted-receipts", { path, contentType: "application/json" });
  }
}

async function lateSessionProbe(page: Page, owner: TransferFixtureIdentity, marker: string, evidence: WireEvidence[]) {
  const c = await addAccount(page, `${marker} session C`, "0"), d = await addAccount(page, `${marker} session D`, "0");
  await page.goto("/transactions/new?type=transfer");
  await fillTransfer(page, c.id, d.id, "1", `${marker} session-only`);
  const held = await holdCommit(page, "/api/transactions/transfer", "POST", 201, "fulfill");
  let logoutDialogs = 0;
  const onDialog = async (dialog: import("@playwright/test").Dialog) => { logoutDialogs++; await dialog.dismiss(); };
  page.on("dialog", onDialog);
  try {
    await page.getByRole("button", { name: "บันทึกการโอนเงิน", exact: true }).click();
    await held.committed();
    const response = held.attempts[0].result;
    if (!isTransferResponse(response)) throw new Error("FT16 late commit response invalid");
    const logout = page.waitForResponse(value => value.url().endsWith("/api/auth/logout") && value.request().method() === "POST");
    await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
    expect((await logout).status()).toBe(204);
    await expect(page).toHaveURL(/\/login$/);
    expect(logoutDialogs).toBe(0);
    held.release(); await held.completed;
    await signInTransferFixture(page, { ...owner, register: false });
    await page.goto("/transactions/new?type=transfer");
    await expect(page.getByLabel("จำนวนเงิน (บาท)", { exact: true })).toHaveValue("");
    await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true })).toHaveCount(0);
    expect(held.attempts).toHaveLength(1);
    expect(held.attempts[0].status).toBe(201);
    await expect(page.getByText("บันทึกการโอนเงินแล้ว", { exact: true })).toHaveCount(0);
    expect(await detail(page, response.id)).toMatchObject({ id: response.id, version: 1, sourceAccountId: c.id, destinationAccountId: d.id });
    const current = await accounts(page);
    expect(current.find(value => value.id === c.id)?.balanceMinor).toBe("-100");
    expect(current.find(value => value.id === d.id)?.balanceMinor).toBe("100");
    evidence.push({ step: "separate zero-account actual201 fulfilled after logout reset without dialog, fresh login has no stale success or intent", requests: 1 });
  } finally { held.release(); await held.remove(); page.off("dialog", onDialog); }
}
