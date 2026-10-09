import { assertCleanupOnlyChanges } from "./transaction-list-snapshot";
import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { AccountSummaryResponse, TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import type { CurrentSessionResponse } from "@/lib/api/generated/auth";
import { readAccounts } from "./account-validation-fixture";
import { FT12FixtureScope, openFT12Database, type FixtureRow } from "./transaction-list-database-fixture";
import { resolveAPIRequestTarget } from "./request-target";
import { chooseDateRange, chooseOption } from "./controls";

async function read<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error(`Fixture read failed: ${response.status}`);
    return response.json();
  }, path);
}
async function post(page: Page, path: string, body: unknown, key?: string) {
  return page.evaluate(async ({ path, body, key }) => {
    const csrf = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json();
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token, ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
    return { status: response.status, payload: response.status === 204 ? null : await response.json() };
  }, { path, body, key });
}
function sorted(rows: FixtureRow[], sort: string) {
  return [...rows].sort((a, b) => {
    const money = sort.startsWith("amount") ? Number(BigInt(a.amountMinor) - BigInt(b.amountMinor)) : 0;
    const time = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
    const ids = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    return (money || time || ids) * (sort === "oldest" || sort === "amount-asc" ? 1 : -1);
  });
}

type CreatedAccount = { owner: string; account: string };

export async function verifyTransactionListFullStack(page: Page, foreignPage: Page) {
  const db = openFT12Database(new URL(page.url()).origin);
  const [ownSession, foreignSession] = await Promise.all([read<CurrentSessionResponse>(page, "/api/auth/session"), read<CurrentSessionResponse>(foreignPage, "/api/auth/session")]);
  const owners: [string, string] = [db.resolveOwner((await readAccounts(page))[0].id, ownSession.username), db.resolveOwner((await readAccounts(foreignPage))[0].id, foreignSession.username)];
  const original = db.cleanupAwareSnapshot(owners);
  const createdAccounts: CreatedAccount[] = [];
  let scope: FT12FixtureScope | undefined;
  const marker = `FT12C-${randomUUID()}`;
  try {
    for (const index of [0, 1, 2]) {
      const result = await post(index === 2 ? foreignPage : page, "/api/accounts", { name: `${marker} ${index}`, type: "cash", openingBalanceMinor: "0", trackingStartDate: "2026-09-01" });
      expect(result.status).toBe(201);
      createdAccounts.push({ owner: owners[index === 2 ? 1 : 0], account: (result.payload as AccountSummaryResponse).id });
    }
    scope = new FT12FixtureScope(db, owners, createdAccounts.map(entry => entry.account) as [string, string, string], marker);
    const sameName = scope.seedCategories();
    const ownRows: FixtureRow[] = [];
    async function create(kind: "income" | "expense", account: number, category: number, amount: string, occurredAt: string, suffix: string, foreign = false) {
      const note = `${marker} ${suffix}`;
      const result = await post(foreign ? foreignPage : page, `/api/transactions/${kind}`, { [kind === "income" ? "destinationAccountId" : "sourceAccountId"]: scope!.accounts[account], categoryId: scope!.categories[category], amountMinor: amount, occurredAt, note }, `ft12-${randomUUID()}`);
      expect(result.status).toBe(201);
      const row = { id: result.payload.id as string, type: kind, amountMinor: amount, occurredAt, note };
      scope!.remember(row);
      if (!foreign) ownRows.push(row);
      return row;
    }
    const middle = "2026-09-28T03:00:00.000Z";
    await create("income", 0, 0, "100", middle, "Café literal%_\\");
    await create("income", 0, 0, "100", middle, "tie-income");
    await create("expense", 0, 1, "300", middle, "expense");
    await create("income", 0, 0, "101", "2026-09-27T17:00:00.000Z", "day-start");
    await create("expense", 0, 1, "301", "2026-09-28T16:59:59.999Z", "day-end");
    const outsideBefore = await create("income", 0, 0, "102", "2026-09-27T16:59:59.999Z", "before-day");
    const outsideAfter = await create("income", 0, 0, "103", "2026-09-28T17:00:00.000Z", "after-day");
    await create("expense", 1, 2, "500", middle, "archived-history");
    const deleted = await create("expense", 0, 1, "999", middle, "deleted-undo");
    const foreign = await create("expense", 2, 3, "777", middle, "foreign-private", true);
    ownRows.push(scope.seedSpecial("transfer", "100", middle, "both", "transfer"));
    ownRows.push(scope.seedSpecial("adjustment", "200", middle, "minus", "adjustment-minus"));
    ownRows.push(scope.seedSpecial("adjustment", "200", middle, "plus", "adjustment-plus"));
    scope.archive(); scope.softDelete(deleted.id);
    const duringUndo = await read<TransactionPageResponse>(page, `/api/transactions?search=${marker}&pageSize=100`);
    expect(duringUndo.items.map(row => row.id)).not.toContain(deleted.id);
    expect(db.query(`SELECT undo_expires_at>now() FROM transactions WHERE id='${deleted.id}'::uuid;`)).toBe("t");
    const beforeReads = scope.cleanupAwareSnapshot();
    const params = new URLSearchParams({ search: marker, from: "2026-09-28", to: "2026-09-28", pageSize: "3" });
    const inside = ownRows.filter(row => ![outsideBefore.id, outsideAfter.id, deleted.id].includes(row.id));
    const rows = page.getByRole("region", { name: "ผลการค้นหา", exact: true }).getByRole("listitem");
    const listError = page.getByRole("alert").filter({ hasText: "โหลดรายการไม่ได้" });

    await test.step("compares all sorts and complete pages including timestamp/amount ties", async () => {
      for (const sort of ["newest", "oldest", "amount-desc", "amount-asc"]) {
        params.set("sort", sort);
        const expected = sorted(inside, sort);
        const seen: string[] = [];
        await page.goto(`/transactions?${params}`);
        for (let offset = 0; offset < expected.length; offset += 3) {
          const expectedPage = expected.slice(offset, offset + 3);
          await expect(rows).toHaveCount(expectedPage.length);
          for (const [index, row] of expectedPage.entries()) await expect(rows.nth(index)).toContainText(row.note);
          const query = new URL(page.url()).search;
          const api = await read<TransactionPageResponse>(page, `/api/transactions${query}`);
          expect(api.total).toBe(String(expected.length));
          expect(api.items.map(row => row.id)).toEqual(expectedPage.map(row => row.id));
          seen.push(...api.items.map(row => row.id));
          if (api.hasNextPage) await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).click();
        }
        expect(seen).toEqual(expected.map(row => row.id));
        expect(new Set(seen).size).toBe(seen.length);
        await expect(page.getByRole("button", { name: "หน้าถัดไป", exact: true })).toBeDisabled();
      }
    });
    await test.step("combines filters and literal Unicode search, preserves URL/reload/history and archived labels", async () => {
      params.set("sort", "newest"); params.set("pageSize", "20");
      await page.goto(`/transactions?${params}`);
      await expect(rows).toHaveCount(inside.length);
      await expect(rows.filter({ hasText: "archived-history" })).toContainText("(เก็บถาวร)");
      await expect(rows.filter({ hasText: "adjustment-minus" })).toContainText("−฿2.00");
      await expect(rows.filter({ hasText: "adjustment-plus" })).toContainText("+฿2.00");
      await expect(rows.filter({ hasText: "transfer" })).toContainText("→");
      const transfer = await read<TransactionPageResponse>(page, `/api/transactions?search=${marker}&type=transfer&accountId=${scope!.accounts[1]}`);
      expect(transfer.items.map(item => item.type)).toEqual(["transfer"]);
      expect(transfer.items[0].destinationAccountId).toBe(scope!.accounts[1]);
      await page.getByLabel("หมวดหมู่", { exact: true }).click();
      await expect(page.getByRole("option", { name: `${sameName} — รายรับ`, exact: true })).toHaveAttribute("data-value", scope!.categories[0]);
      await expect(page.getByRole("option", { name: `${sameName} — รายจ่าย`, exact: true })).toHaveAttribute("data-value", scope!.categories[1]);
      await page.keyboard.press("Escape");
      for (const range of [{ from: "2026-09-28", to: "" }, { from: "", to: "2026-09-28" }, { from: "2026-09-28", to: "2026-09-28" }]) {
        const draftURL = page.url();
        await chooseDateRange(page, page.getByLabel("ช่วงวันที่", { exact: true }), range);
        expect(page.url()).toBe(draftURL);
        await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
        const expected = ownRows.filter(row => row.id !== deleted.id && (!range.from || row.id !== outsideBefore.id) && (!range.to || row.id !== outsideAfter.id));
        await expect(rows).toHaveCount(expected.length);
        const query = new URL(page.url()).searchParams;
        expect(query.get("from")).toBe(range.from || null); expect(query.get("to")).toBe(range.to || null);
        const response = await read<TransactionPageResponse>(page, `/api/transactions?${query}`);
        expect(response.items.map(item => item.id)).toEqual(sorted(expected, "newest").map(row => row.id));
      }
      const firstURL = page.url();
      await chooseOption(page, page.getByLabel("ประเภท", { exact: true }), "expense");
      await chooseOption(page, page.getByLabel("บัญชี", { exact: true }), scope!.accounts[0]);
      await chooseOption(page, page.getByLabel("หมวดหมู่", { exact: true }), scope!.categories[1]);
      await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
      await expect(rows).toHaveCount(2);
      const filteredURL = page.url();
      await page.reload(); await expect(rows).toHaveCount(2);
      await page.goBack(); await expect(page).toHaveURL(firstURL); await expect(rows).toHaveCount(inside.length);
      await expect(page.getByRole("heading", { name: "ผลการค้นหา", exact: true })).toBeFocused();
      await page.goForward(); await expect(page).toHaveURL(filteredURL); await expect(rows).toHaveCount(2);
      await expect(page.getByRole("heading", { name: "ผลการค้นหา", exact: true })).toBeFocused();
      await page.getByLabel("ค้นหาในหมายเหตุ").fill(`${marker} Cafe\u0301 literal%_\\`);
      await chooseOption(page, page.getByLabel("ประเภท", { exact: true }), "income");
      await chooseOption(page, page.getByLabel("หมวดหมู่", { exact: true }), scope!.categories[0]);
      await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
      await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText("Café literal%_\\");
      expect(new URL(page.url()).searchParams.get("page")).toBeNull();
    });
    await test.step("isolates both owners and treats foreign/missing references equally", async () => {
      const missing = randomUUID();
      const ownOptions = await read<TransactionFilterOptionsResponse>(page, "/api/transactions/filter-options");
      const foreignOptions = await read<TransactionFilterOptionsResponse>(foreignPage, "/api/transactions/filter-options");
      expect(ownOptions.accounts.find(item => item.id === scope!.accounts[1])?.archived).toBe(true);
      expect(ownOptions.categories.find(item => item.id === scope!.categories[2])?.archived).toBe(true);
      for (const [device, account, category, otherAccount, otherCategory, privateId] of [
        [page, scope!.accounts[0], scope!.categories[1], scope!.accounts[2], scope!.categories[3], foreign.id],
        [foreignPage, scope!.accounts[2], scope!.categories[3], scope!.accounts[0], scope!.categories[1], ownRows[0].id],
      ] as const) {
        const options = device === page ? ownOptions : foreignOptions;
        expect(options.accounts.map(item => item.id)).toContain(account);
        expect(options.categories.map(item => item.id)).toContain(category);
        expect(options.accounts.map(item => item.id)).not.toContain(otherAccount);
        expect(options.categories.map(item => item.id)).not.toContain(otherCategory);
        const all = await read<TransactionPageResponse>(device, `/api/transactions?search=${marker}&pageSize=100`);
        expect(all.items.map(item => item.id)).toContain(device === page ? ownRows[0].id : foreign.id);
        expect(all.items.map(item => item.id)).not.toContain(privateId);
        expect(all.items.map(item => item.id)).not.toContain(deleted.id);
        for (const [field, other] of [["accountId", otherAccount], ["categoryId", otherCategory]]) {
          const absent = await read<TransactionPageResponse>(device, `/api/transactions?${field}=${missing}`);
          const crossOwner = await read<TransactionPageResponse>(device, `/api/transactions?${field}=${other}`);
          expect(crossOwner).toEqual(absent);
          expect(crossOwner.items).toEqual([]);
          await device.goto(`/transactions?${field}=${other}&search=${marker}`);
          await expect(device.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
          await expect(device.getByText("foreign-private", { exact: false })).toHaveCount(0);
        }
      }
    });
    await test.step("keeps URL through validation/network failures and explicit retry without ledger writes", async () => {
      const invalid = await page.evaluate(async () => {
        const response = await fetch("/api/transactions?page=0", { cache: "no-store" });
        return { status: response.status, body: await response.json(), id: response.headers.get("x-request-id") };
      });
      expect(invalid.status).toBe(422); expect(invalid.body.code).toBe("VALIDATION_ERROR"); expect(invalid.id).toBeTruthy();
      await page.goto(`/transactions?page=0&search=${marker}`);
      await expect(listError).toContainText("ตัวกรองใน URL ไม่ถูกต้อง");
      expect(new URL(page.url()).searchParams.get("page")).toBe("0");
      for (const mode of ["network", "503"]) {
        await page.goto(`/transactions?search=${marker}&pageSize=3`);
        await expect(rows).toHaveCount(3);
        let first = true;
        await page.route("**/api/transactions?*", async route => {
          if (!first) { await route.continue(); return; } first = false;
          if (mode === "network") await route.abort("failed");
          else await route.fulfill({ status: 503, contentType: "application/json", headers: { "X-Request-ID": "ft12c-unavailable" }, body: JSON.stringify({ code: "INTERNAL_ERROR", message: "private detail", fieldErrors: {}, requestId: "ft12c-unavailable" }) });
        });
        try {
          await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).click();
          await expect(listError).toBeVisible();
          await expect(listError).toBeFocused();
          if (mode === "503") await expect(listError).toContainText("ft12c-unavailable");
          await expect(page.getByText("private detail", { exact: true })).toHaveCount(0);
          const failedURL = page.url();
          await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
          await expect(rows).toHaveCount(3); expect(page.url()).toBe(failedURL);
        } finally { await page.unroute("**/api/transactions?*"); }
      }
      assertCleanupOnlyChanges(beforeReads, scope!.cleanupAwareSnapshot());
    });
    await test.step("ignores a held old real API response after a newer URL completes", async () => {
      await page.goto(`/transactions?search=${marker}&pageSize=3`);
      let release!: () => void; let started!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      const entered = new Promise<void>(resolve => { started = resolve; });
      let oldRequest = true;
      const target = resolveAPIRequestTarget(new URL(page.url()).origin);
      await page.route("**/api/transactions?*", async route => {
        if (!oldRequest) { await route.continue(); return; } oldRequest = false;
        const url = new URL(route.request().url());
        const response = await route.fetch({ url: `${target.baseURL}${url.pathname}${url.search}`, headers: { ...await route.request().allHeaders(), Host: target.host } });
        expect(response.status()).toBe(200); started(); await held;
        // The original browser read has intentionally been aborted by navigation.
        await route.fulfill({ response }).catch(() => undefined);
      });
      try {
        await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).click(); await entered;
        await expect(page.getByText("กำลังโหลดรายการ…", { exact: true })).toBeVisible();
        await expect(rows).toHaveCount(0);
        await page.getByLabel("ค้นหาในหมายเหตุ").fill(`${marker} absent`);
        await page.getByRole("button", { name: "ค้นหาและกรอง", exact: true }).click();
        await expect(page.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
        release();
      } finally { release(); await page.unrouteAll({ behavior: "wait" }); }
      await expect(rows).toHaveCount(0);
      await expect(page.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
      expect(new URL(page.url()).searchParams.get("search")).toBe(`${marker} absent`);
      assertCleanupOnlyChanges(beforeReads, scope!.cleanupAwareSnapshot());
    });
    await test.step("preserves read snapshots across actual worker purge and cleans orphaned fixture intents", async () => {
      await expect.poll(async () => {
        const current = await read<TransactionPageResponse>(page, `/api/transactions?search=${marker}&pageSize=100`);
        expect(current.items.map(item => item.id)).not.toContain(deleted.id);
        assertCleanupOnlyChanges(beforeReads, scope!.cleanupAwareSnapshot());
        return db.query(`SELECT count(*) FROM transactions WHERE user_id='${owners[0]}' AND id='${deleted.id}';`);
      }, { timeout: 70000, intervals: [1000] }).toBe("0");
      assertCleanupOnlyChanges(beforeReads, scope!.cleanupAwareSnapshot());
      expect(db.query(`SELECT count(*) FROM idempotency_records WHERE user_id='${owners[0]}' AND resource_id='${deleted.id}';`)).toBe("1");
    });
    await test.step("reads a new snapshot after fixture deletion between pages and recovers an empty page", async () => {
      await page.goto(`/transactions?search=${marker}&pageSize=3`); await expect(rows).toHaveCount(3);
      for (const row of ownRows.filter(row => row.id !== deleted.id)) scope!.softDelete(row.id);
      const afterMutation = scope!.cleanupAwareSnapshot();
      await page.getByRole("button", { name: "หน้าถัดไป", exact: true }).click();
      await expect(page.getByText("หน้านี้ไม่มีรายการ", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "กลับหน้าแรก", exact: true }).click();
      await expect(page.getByText("ไม่พบรายการที่ตรงกับตัวกรอง", { exact: true })).toBeVisible();
      const empty = await read<TransactionPageResponse>(page, `/api/transactions?search=${marker}`);
      expect(empty.total).toBe("0"); expect(empty.items).toEqual([]);
      assertCleanupOnlyChanges(afterMutation, scope!.cleanupAwareSnapshot());
    });
  } finally {
    try { if (scope) scope.cleanup(); else db.cleanupAccounts(createdAccounts); }
    finally { assertCleanupOnlyChanges(original, db.cleanupAwareSnapshot(owners)); }
  }
  await test.step("does not restore private list/options after actual Logout and history navigation", async () => {
    await page.goto("/transactions");
    await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goBack(); await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel("หมวดหมู่", { exact: true })).toHaveCount(0);
    const status = await page.evaluate(async () => (await fetch("/api/transactions", { cache: "no-store" })).status);
    expect(status).toBe(401);
  });
}
