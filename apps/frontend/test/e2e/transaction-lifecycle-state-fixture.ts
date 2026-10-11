import { randomUUID } from "node:crypto";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { AccountSummaryResponse, IncomeCategoryResponse, TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { resolveAPIRequestTarget } from "./request-target";

type FixtureTransaction = { id: string; note: string };
type FixtureMutation = { path: string; method: string; body: unknown; key?: string };

async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (path) => {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Lifecycle fixture read failed: ${response.status}`);
    return response.json();
  }, path);
}

async function mutate(page: Page, input: FixtureMutation) {
  return page.evaluate(async ({ path, method, body, key }) => {
    const csrf = await fetch("/api/auth/csrf", { cache: "no-store" });
    const { token } = await csrf.json();
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", "X-CSRF-Token": token, ...(key ? { "Idempotency-Key": key } : {}) },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }, input);
}

export async function verifyTransactionLifecycleState(page: Page, info: TestInfo) {
  const marker = `REF03-${randomUUID()}`;
  const account = (await read<AccountSummaryResponse[]>(page, "/api/accounts"))[0];
  const category = (await read<IncomeCategoryResponse[]>(page, "/api/categories/income"))[0];
  const ids: string[] = [];
  const evidence: string[] = [];
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  async function create(): Promise<FixtureTransaction> {
    const note = `${marker}-${ids.length}`;
    const result = await mutate(page, { path: "/api/transactions/income", method: "POST", key: randomUUID(), body: {
      destinationAccountId: account.id, categoryId: category.id, amountMinor: "12345", occurredAt: new Date().toISOString(), note,
    } });
    expect(result.status).toBe(201);
    const item: TransactionDetailResponse = result.body;
    ids.push(item.id);
    return { id: item.id, note };
  }
  async function open(item: FixtureTransaction) {
    await page.goto(`/transactions?search=${encodeURIComponent(item.note)}`);
    const row = page.getByRole("listitem").filter({ hasText: item.note });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: /^ลบรายการ/ }).click();
    return row;
  }
  const undoFor = (item: FixtureTransaction) => page.locator(`button[aria-describedby="undo-summary-${item.id}"]`);
  async function doubleClick(name: string) {
    await page.getByRole("button", { name, exact: true }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  }
  try {
    const duplicate = await create();
    const row = await open(duplicate);
    let deletes = 0, restores = 0;
    const deletePattern = `**/api/transactions/${duplicate.id}`;
    await page.route(deletePattern, async (route) => {
      if (route.request().method() === "DELETE") deletes++;
      await route.continue();
    });
    await page.route("**/api/transactions/undo", async (route) => { restores++; await route.continue(); });
    try {
      await doubleClick("ยืนยันลบ");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(row).toHaveCount(0);
      await expect(undoFor(duplicate)).toBeVisible();
      await undoFor(duplicate).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
      await expect(row).toHaveCount(1);
      expect(deletes).toBe(1); expect(restores).toBe(1);
      expect((await read<TransactionDetailResponse>(page, `/api/transactions/${duplicate.id}`)).version).toBe(3);
      evidence.push("duplicate Delete/Undo events: one mutation each, hidden/restored row, version 3");
    } finally { await page.unroute(deletePattern); await page.unroute("**/api/transactions/undo"); }

    const conflict = await create();
    await open(conflict);
    const latest = await read<TransactionDetailResponse>(page, `/api/transactions/${conflict.id}`);
    expect((await mutate(page, { path: `/api/transactions/${conflict.id}`, method: "PATCH", body: {
      type: "income", destinationAccountId: account.id, categoryId: category.id,
      amountMinor: "12345", occurredAt: latest.occurredAt, note: latest.note, version: latest.version,
    } })).status).toBe(200);
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "ยืนยันลบ", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click();
    await expect(page.getByRole("button", { name: "ยืนยันลบ", exact: true })).toBeEnabled();
    expect((await read<TransactionDetailResponse>(page, `/api/transactions/${conflict.id}`)).version).toBe(2);
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(undoFor(conflict)).toBeVisible();
    await undoFor(conflict).click();
    await expect(undoFor(conflict)).toHaveCount(0);
    expect((await read<TransactionDetailResponse>(page, `/api/transactions/${conflict.id}`)).version).toBe(4);
    evidence.push("real Delete 409: fresh read keeps version 2 active until explicit confirmation; Undo restores version 4");

    const lostDelete = await create();
    await open(lostDelete);
    let deleteAttempts = 0;
    const lostPattern = `**/api/transactions/${lostDelete.id}`;
    await page.route(lostPattern, async (route) => {
      if (route.request().method() !== "DELETE") { await route.continue(); return; }
      deleteAttempts++;
      const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${lostDelete.id}`, headers: { ...route.request().headers(), Host: target.host } });
      expect(response.status()).toBe(200);
      await route.abort("failed");
    });
    try {
      await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
      await expect(page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click();
      await expect(page.getByRole("button", { name: "กลับรายการล่าสุด", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ยืนยันลบ", exact: true })).toHaveCount(0);
      await expect(undoFor(lostDelete)).toHaveCount(0);
      expect(deleteAttempts).toBe(1);
      await page.getByRole("button", { name: "กลับรายการล่าสุด", exact: true }).click();
      evidence.push("lost Delete response after real commit: read confirms missing row, no repeat Delete or recovered token");
    } finally { await page.unroute(lostPattern); }

    for (const committed of [true, false]) {
      const item = await create();
      const itemRow = await open(item);
      await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
      let mutations = 0, detailReads = 0;
      await page.route("**/api/transactions/undo", async (route) => {
        mutations++;
        if (mutations > 1) { await route.continue(); return; }
        if (committed) {
          const response = await route.fetch({ url: `${target.baseURL}/api/transactions/undo`, headers: { ...route.request().headers(), Host: target.host } });
          expect(response.status()).toBe(200);
        }
        await route.abort("failed");
      });
      try {
        await undoFor(item).click();
        await expect(undoFor(item)).toHaveText("ตรวจข้อมูลล่าสุด");
        await page.screenshot({ path: info.outputPath(`ref03-undo-unknown-${committed ? "committed" : "not-sent"}.png`) });
        await page.route(`**/api/transactions/${item.id}`, async (route) => {
          if (route.request().method() === "GET") detailReads++;
          await route.continue();
        });
        await undoFor(item).click();
        if (committed) {
          await expect(undoFor(item)).toHaveCount(0);
          await expect(itemRow).toHaveCount(1);
          expect(mutations).toBe(1);
        } else {
          await expect(undoFor(item)).toHaveText("Undo");
          expect(mutations).toBe(1);
          await undoFor(item).click();
          await expect(itemRow).toHaveCount(1);
          expect(mutations).toBe(2);
        }
        expect(detailReads).toBeGreaterThanOrEqual(1);
        expect((await read<TransactionDetailResponse>(page, `/api/transactions/${item.id}`)).version).toBe(3);
        evidence.push(committed ? "lost Undo response after real commit: read confirms version 3, no mutation replay" : "unsent Undo: 404 read precedes explicit retry, version 3");
      } finally { await page.unroute("**/api/transactions/undo"); await page.unroute(`**/api/transactions/${item.id}`); }
    }

    const expired = await create();
    await open(expired);
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(undoFor(expired)).toBeVisible();
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let expiryStatus = 0;
    await page.route("**/api/transactions/undo", async (route) => {
      await held;
      const response = await route.fetch({ url: `${target.baseURL}/api/transactions/undo`, headers: { ...route.request().headers(), Host: target.host } });
      expiryStatus = response.status();
      await route.fulfill({ response });
    });
    try {
      await undoFor(expired).click();
      await expect(page.getByText("Undo ได้อีก 0 วินาที")).toBeVisible({ timeout: 12000 });
      await expect(undoFor(expired)).toBeDisabled();
      release();
      await expect(page.getByText("Undo ใช้ไม่ได้แล้ว กรุณาตรวจรายการล่าสุด")).toBeVisible();
      await expect(undoFor(expired)).toHaveCount(0);
      expect(expiryStatus).toBe(410);
      evidence.push("expiry during pending Undo: disabled at zero, real API 410 clears notice");
    } finally { release(); await page.unroute("**/api/transactions/undo"); }

    const first = await create(), second = await create();
    await page.goto(`/transactions?search=${encodeURIComponent(marker)}`);
    for (const item of [first, second]) {
      await page.getByRole("listitem").filter({ hasText: item.note }).getByRole("button", { name: /^ลบรายการ/ }).click();
      await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
      await expect(undoFor(item)).toBeVisible();
    }
    await expect(undoFor(first)).toBeVisible(); await expect(undoFor(second)).toBeVisible();
    await undoFor(first).click();
    await expect(undoFor(first)).toHaveCount(0); await expect(undoFor(second)).toBeEnabled();
    await undoFor(second).focus(); await page.keyboard.press("Enter");
    await expect(undoFor(second)).toHaveCount(0);
    for (const item of [first, second]) expect((await read<TransactionDetailResponse>(page, `/api/transactions/${item.id}`)).version).toBe(3);
    evidence.push("independent capabilities: one Undo leaves the other usable, keyboard restores second");
    await info.attach("ref03-browser-evidence", { body: JSON.stringify(evidence, null, 2), contentType: "application/json" });
  } finally {
    for (const id of ids) {
      const current = await page.evaluate(async (id) => {
        const response = await fetch(`/api/transactions/${id}`, { cache: "no-store" });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Lifecycle fixture cleanup read failed: ${response.status}`);
        return response.json();
      }, id);
      if (current) {
        expect(current.note.startsWith(marker)).toBe(true);
        expect((await mutate(page, { path: `/api/transactions/${id}`, method: "DELETE", body: { version: current.version } })).status).toBe(200);
      }
    }
  }
}

export async function verifyLifecycleSessionReset(page: Page, info: TestInfo) {
  const account = (await read<AccountSummaryResponse[]>(page, "/api/accounts"))[0];
  const category = (await read<IncomeCategoryResponse[]>(page, "/api/categories/income"))[0];
  const note = `REF03-reset-${randomUUID()}`;
  const created = await mutate(page, { path: "/api/transactions/income", method: "POST", key: randomUUID(), body: {
    destinationAccountId: account.id, categoryId: category.id, amountMinor: "12345", occurredAt: new Date().toISOString(), note,
  } });
  expect(created.status).toBe(201);
  const item: TransactionDetailResponse = created.body;
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  const undo = page.locator(`button[aria-describedby="undo-summary-${item.id}"]`);
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let reads = 0, unauthorized = 0, deletionConfirmed = false;
  try {
    await page.goto(`/transactions?search=${encodeURIComponent(note)}`);
    await page.getByRole("listitem").filter({ hasText: note }).getByRole("button", { name: /^ลบรายการ/ }).click();
    await page.getByRole("button", { name: "ยืนยันลบ", exact: true }).click();
    await expect(undo).toBeVisible();
    deletionConfirmed = true;
    await page.route("**/api/transactions/undo", (route) => route.abort("failed"));
    await undo.click();
    await expect(undo).toHaveText("ตรวจข้อมูลล่าสุด");
    await page.route(`**/api/transactions/${item.id}`, async (route) => {
      reads++;
      await held;
      const response = await route.fetch({ url: `${target.baseURL}/api/transactions/${item.id}`, headers: { ...route.request().headers(), Host: target.host } });
      unauthorized = response.status();
      await route.fulfill({ response });
    });
    await undo.click();
    await expect(undo).toBeDisabled();
    const logoutStatus = await page.evaluate(async () => {
      const { token } = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json();
      return (await fetch("/api/auth/logout", { method: "POST", headers: { "X-CSRF-Token": token } })).status;
    });
    expect(logoutStatus).toBe(204);
    release();
    await expect(page).toHaveURL(/\/login$/);
    expect(reads).toBe(1); expect(unauthorized).toBe(401);
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "ตรวจข้อมูลล่าสุด", exact: true })).toHaveCount(0);
    await expect(page.getByText("ตรวจแล้วรายการกลับมาใช้งานได้")).toHaveCount(0);
    await info.attach("ref03-session-reset-evidence", { body: "Real logout revoked session during pending recovery read; API 401 triggered document reset; no stale Undo/recovery/success remains.", contentType: "text/plain" });
  } finally {
    release();
    await page.unroute("**/api/transactions/undo");
    await page.unroute(`**/api/transactions/${item.id}`);
    if (!deletionConfirmed) {
      const current: TransactionDetailResponse | null = await page.evaluate(async (id) => {
        const response = await fetch(`/api/transactions/${id}`, { cache: "no-store" });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Reset fixture cleanup read failed: ${response.status}`);
        return response.json();
      }, item.id);
      if (current) {
        expect(current.note).toBe(note);
        expect((await mutate(page, { path: `/api/transactions/${item.id}`, method: "DELETE", body: { version: current.version } })).status).toBe(200);
      }
    }
  }
}
