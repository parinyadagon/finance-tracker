import { chooseAccountType, chooseDate, dateText } from "./controls";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import type { AccountSummaryResponse } from "@/lib/api/generated/ledger";
import { formatMinorBaht } from "@/features/accounts/adapters";

import { resolveAPIRequestTarget } from "./request-target";

export async function readAccounts(page: Page): Promise<AccountSummaryResponse[]> {
  return page.evaluate(async () => {
    const response = await fetch("/api/accounts", { cache: "no-store" });
    if (!response.ok) throw new Error(`Account read failed: ${response.status}`);
    return response.json();
  });
}

async function mutateAccount(page: Page, path: string, method: "POST" | "PATCH", body: unknown) {
  return page.evaluate(async ({ path, method, body }) => {
    const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
    const csrf = await csrfResponse.json();
    const response = await fetch(path, {
      method, headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token },
      body: JSON.stringify(body),
    });
    return { status: response.status, payload: await response.json() };
  }, { path, method, body });
}

export async function verifyAccountEdits(page: Page, context: BrowserContext) {
  await test.step("edits all account fields, persists version and refreshes Dashboard balance", async () => {
    const before = await readAccounts(page);
    const bank = before.find((account) => account.name === "ธนาคารทดสอบ")!;
    expect(bank).toBeDefined();
    await page.goto("/settings/accounts");
    await page.getByRole("button", { name: "แก้ไข ธนาคารทดสอบ", exact: true }).click();
    await page.getByLabel("ชื่อบัญชี").fill("ธนาคารแก้ไขแล้ว");
    await chooseAccountType(page, "เงินสด");
    await page.getByLabel("ยอดตั้งต้น (บาท)").fill("2,000.25");
    await chooseDate(page, page.getByLabel("วันที่เริ่มติดตาม", { exact: true }), "2026-09-25");
    const responsePromise = page.waitForResponse((response) =>
      response.url().endsWith(`/api/accounts/${bank.id}`) && response.request().method() === "PATCH",
    );
    await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    expect(response.request().postDataJSON()).toEqual({
      name: "ธนาคารแก้ไขแล้ว", type: "cash", openingBalanceMinor: "200025",
      trackingStartDate: "2026-09-25", version: bank.version,
    });
    expect(await response.json()).toMatchObject({
      id: bank.id, name: "ธนาคารแก้ไขแล้ว", type: "cash", openingBalanceMinor: "200025",
      balanceMinor: "200025", trackingStartDate: "2026-09-25", version: bank.version + 1,
    });
    await expect(page.getByText("บันทึกการแก้ไขแล้ว", { exact: true })).toBeVisible();
    await page.reload();
    const card = page.locator('[data-slot="card"]').filter({
      has: page.getByRole("heading", { name: "ธนาคารแก้ไขแล้ว", exact: true }),
    });
    await expect(card.getByText("เงินสด", { exact: true })).toBeVisible();
    await expect(card.getByText("ยอดตั้งต้น: ฿2,000.25", { exact: true })).toBeVisible();
    await expect(card.getByText("ยอดคงเหลือ: ฿2,000.25", { exact: true })).toBeVisible();
    await expect(card.getByText("วันที่เริ่มติดตาม: 25/09/2026", { exact: true })).toBeVisible();
    const after = await readAccounts(page);
    expect(after).toHaveLength(before.length);
    expect(after.filter((account) => account.id !== bank.id)).toEqual(before.filter((account) => account.id !== bank.id));
    await page.goto("/");
    await expect(page.getByLabel("ยอดเงินรวม ฿749.50", { exact: true })).toBeVisible();
    await expect(page.getByText("ธนาคารแก้ไขแล้ว", { exact: true })).toBeVisible();
    // Dashboard currently exposes balances only; no Income metric is implemented.
    await expect(page.getByText(/^(รายรับ|Income)$/)).toHaveCount(0);
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/$/);
  });
  await test.step("keeps the stale device draft on 409 and saves only after loading the latest version", async () => {
    // A separate browser context models a second device with the same valid session,
    // without consuming another Login attempt in the Auth rate-limit fixture.
    const secondContext = await context.browser()!.newContext({
      baseURL: new URL(page.url()).origin, ignoreHTTPSErrors: true,
      storageState: await context.storageState(),
    });
    try {
      const secondPage = await secondContext.newPage();
      await page.goto("/settings/accounts");
      await secondPage.goto("/settings/accounts");
      for (const device of [page, secondPage]) {
        await device.getByRole("button", { name: "แก้ไข ธนาคารแก้ไขแล้ว", exact: true }).click();
      }
      const account = (await readAccounts(page)).find((item) => item.name === "ธนาคารแก้ไขแล้ว")!;
      await page.getByLabel("ชื่อบัญชี").fill("ชื่อจากอุปกรณ์แรก");
      const savedResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/accounts/${account.id}`) && response.request().method() === "PATCH",
      );
      await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      const saved = await savedResponse;
      expect(saved.status()).toBe(200);
      expect(saved.request().postDataJSON().version).toBe(account.version);
      const latest = await saved.json();
      expect(latest.version).toBe(account.version + 1);

      await secondPage.getByLabel("ชื่อบัญชี").fill("draft จากอุปกรณ์ที่สอง");
      const conflictResponse = secondPage.waitForResponse((response) =>
        response.url().endsWith(`/api/accounts/${account.id}`) && response.request().method() === "PATCH",
      );
      await secondPage.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      const conflict = await conflictResponse;
      expect(conflict.request().postDataJSON().version).toBe(account.version);
      expect(conflict.status()).toBe(409);
      expect(await conflict.json()).toMatchObject({
        code: "RESOURCE_CONFLICT", currentVersion: latest.version, currentAccount: latest,
      });
      await expect(secondPage.getByText(/ข้อมูลถูกแก้จากอุปกรณ์อื่น/)).toBeVisible();
      await expect(secondPage.getByLabel("ชื่อบัญชี")).toHaveValue("draft จากอุปกรณ์ที่สอง");
      await expect(secondPage.getByText(/ชื่อจากอุปกรณ์แรก · เงินสด · ฿2,000.25/)).toBeVisible();
      await expect(secondPage.getByRole("button", { name: "บันทึกการแก้ไข", exact: true })).toBeDisabled();
      expect((await readAccounts(page)).find((item) => item.id === account.id)).toEqual(latest);
      await secondPage.getByRole("button", { name: "โหลดข้อมูลล่าสุด", exact: true }).click();
      await expect(secondPage.getByLabel("ชื่อบัญชี")).toHaveValue(latest.name);
      await secondPage.getByLabel("ชื่อบัญชี").fill("ชื่อยืนยันหลังโหลดล่าสุด");
      const retryResponse = secondPage.waitForResponse((response) =>
        response.url().endsWith(`/api/accounts/${account.id}`) && response.request().method() === "PATCH",
      );
      await secondPage.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
      const retried = await retryResponse;
      expect(retried.status()).toBe(200);
      expect(retried.request().postDataJSON().version).toBe(latest.version);
      expect(await retried.json()).toMatchObject({ id: account.id, name: "ชื่อยืนยันหลังโหลดล่าสุด", version: latest.version + 1 });
      await page.reload();
      await expect(page.getByRole("heading", { name: "ชื่อยืนยันหลังโหลดล่าสุด", exact: true })).toBeVisible();
    } finally {
      await secondContext.close();
    }
  });
  await test.step("rejects duplicate and invalid account mutations without losing draft or changing stored fields", async () => {
    const before = await readAccounts(page);
    if (await page.locator('[data-slot="dialog-content"]').isVisible()) await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
    await page.getByLabel("ชื่อบัญชี").fill("  บัญชีทดสอบ  ");
    await chooseAccountType(page, "ธนาคาร");
    await page.getByLabel("ยอดตั้งต้น (บาท)").fill("99.99");
    await chooseDate(page, page.getByLabel("วันที่เริ่มติดตาม", { exact: true }), "2026-09-25");
    const responsePromise = page.waitForResponse((response) =>
      response.url().endsWith("/api/accounts") && response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(422);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: { name: ["duplicate"] } });
    await expect(page.getByText("ชื่อบัญชีนี้ถูกใช้แล้ว", { exact: true })).toBeVisible();
    await expect(page.getByLabel("ชื่อบัญชี")).toBeFocused();
    await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("  บัญชีทดสอบ  ");
    await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toHaveValue("99.99");
    await expect(page.getByLabel("วันที่เริ่มติดตาม", { exact: true })).toContainText(dateText("2026-09-25"));
    const account = before.find((item) => item.name === "ชื่อยืนยันหลังโหลดล่าสุด")!;
    const values = { name: account.name, type: account.type, openingBalanceMinor: account.openingBalanceMinor, trackingStartDate: account.trackingStartDate, version: account.version };
    const duplicateEdit = await mutateAccount(page, `/api/accounts/${account.id}`, "PATCH", { ...values, name: "บัญชีทดสอบ" });
    expect(duplicateEdit).toMatchObject({ status: 422, payload: { code: "VALIDATION_ERROR", fieldErrors: { name: ["duplicate"] } } });
    const invalidCreate = await mutateAccount(page, "/api/accounts", "POST", { ...values, version: undefined, name: "วันที่ไม่ถูกต้อง", trackingStartDate: "2026-02-30" });
    expect(invalidCreate).toMatchObject({ status: 422, payload: { code: "VALIDATION_ERROR", fieldErrors: { trackingStartDate: ["invalid"] } } });
    const invalidEdit = await mutateAccount(page, `/api/accounts/${account.id}`, "PATCH", { ...values, openingBalanceMinor: "1.25" });
    expect(invalidEdit).toMatchObject({ status: 422, payload: { code: "VALIDATION_ERROR", fieldErrors: { openingBalanceMinor: ["invalid"] } } });
    expect(await readAccounts(page)).toEqual(before);
  });
  await test.step("checks persisted state after a lost create response and retries only a confirmed unsent intent", async () => {
    const before = await readAccounts(page);
    if (await page.locator('[data-slot="dialog-content"]').isVisible()) await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
    await page.getByLabel("ชื่อบัญชี").fill("บัญชี response สูญหาย");
    await chooseAccountType(page, "ธนาคาร");
    await page.getByLabel("ยอดตั้งต้น (บาท)").fill("0.00");
    let committed: AccountSummaryResponse | undefined;
    let attempts = 0;
    const target = resolveAPIRequestTarget(new URL(page.url()).origin);
    await page.route("**/api/accounts", async (route) => {
      if (route.request().method() !== "POST") { await route.continue(); return; }
      attempts++;
      const response = await route.fetch({
        url: `${target.baseURL}/api/accounts`,
        headers: { ...await route.request().allHeaders(), Host: target.host },
      });
      expect(response.status()).toBe(201);
      committed = await response.json();
      // The real API has committed; only delivery to the browser is interrupted.
      await route.abort("failed");
    });
    try {
      await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("บัญชี response สูญหาย");
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeEnabled();
      await expect(page.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" }).getByRole("status")).toHaveText("รายการบัญชีเป็นข้อมูลล่าสุดแล้ว ตรวจสอบก่อนส่งอีกครั้ง");
      const after = await readAccounts(page);
      expect(after).toHaveLength(before.length + 1);
      expect(after.filter((item) => item.name === "บัญชี response สูญหาย")).toEqual([committed]);
      expect(after.filter((item) => item.id !== committed!.id)).toEqual(before);
      expect(attempts).toBe(1);
    } finally {
      await page.unroute("**/api/accounts");
    }

    if (await page.locator('[data-slot="dialog-content"]').isVisible()) await page.getByRole("button", { name: "ปิด", exact: true }).click();
    await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
    await page.getByLabel("ชื่อบัญชี").fill("บัญชีลองใหม่หลังตรวจ");
    await chooseAccountType(page, "กระเป๋าเงิน");
    await page.route("**/api/accounts", async (route) => {
      if (route.request().method() === "POST") await route.abort("failed");
      else await route.continue();
    });
    try {
      await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
      await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeDisabled();
      const refreshFailure = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "GET");
      await page.route("**/api/accounts", async (route) => {
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "SERVICE_NOT_READY", message: "unavailable" }) });
      }, { times: 1 });
      await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
      expect((await refreshFailure).status()).toBe(503);
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "ตรวจสถานะบัญชี", exact: true }).click();
      await expect(page.getByRole("button", { name: "เพิ่มบัญชี", exact: true })).toBeEnabled();
      await expect(page.getByRole("dialog", { name: "เพิ่มบัญชีการเงิน" }).getByRole("status")).toHaveText("รายการบัญชีเป็นข้อมูลล่าสุดแล้ว ตรวจสอบก่อนส่งอีกครั้ง");
      expect((await readAccounts(page)).filter((item) => item.name === "บัญชีลองใหม่หลังตรวจ")).toEqual([]);
      await expect(page.getByLabel("ชื่อบัญชี")).toHaveValue("บัญชีลองใหม่หลังตรวจ");
    } finally {
      await page.unroute("**/api/accounts");
    }
    const retryResponse = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "POST");
    await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
    expect((await retryResponse).status()).toBe(201);
    await page.reload();
    expect((await readAccounts(page)).filter((item) => item.name === "บัญชีลองใหม่หลังตรวจ")).toHaveLength(1);
  });
  await page.goto("/");
  return readAccounts(page);
}

export async function verifyAccountOwnership(page: Page, ownerAccounts: AccountSummaryResponse[]) {
  await test.step("isolates two owners, denies cross-owner edits and preserves the accountless gate", async () => {
    expect(ownerAccounts.length).toBeGreaterThan(0);
    expect(await readAccounts(page)).toEqual([]);
    await page.goto("/settings/accounts");
    await expect(page).toHaveURL(/\/onboarding$/);
    const creation = await mutateAccount(page, "/api/accounts", "POST", {
      name: "ยังไม่ผ่าน Onboarding", type: "cash", openingBalanceMinor: "0", trackingStartDate: "2026-09-25",
    });
    expect(creation).toMatchObject({ status: 409, payload: { code: "ONBOARDING_REQUIRED" } });
    for (const account of ownerAccounts) {
      const result = await mutateAccount(page, `/api/accounts/${account.id}`, "PATCH", {
        name: "พยายามแก้บัญชีผู้อื่น", type: account.type, openingBalanceMinor: account.openingBalanceMinor,
        trackingStartDate: account.trackingStartDate, version: account.version,
      });
      expect(result).toMatchObject({ status: 404, payload: { code: "NOT_FOUND" } });
      expect(result.payload).not.toHaveProperty("currentAccount");
      expect(result.payload).not.toHaveProperty("currentVersion");
    }
    // Both users may use the same normalized name; uniqueness is scoped to owner.
    const firstAccount = await mutateAccount(page, "/api/onboarding/complete", "POST", {
      name: "บัญชีทดสอบ", type: "cash", openingBalanceMinor: "50", trackingStartDate: "2026-09-25",
    });
    expect(firstAccount.status).toBe(201);
    expect(await readAccounts(page)).toEqual([firstAccount.payload]);
    expect(ownerAccounts.map((item) => item.id)).not.toContain(firstAccount.payload.id);
    await page.goto("/settings/accounts");
    await expect(page).toHaveURL(/\/settings\/accounts$/);
    const list = page.getByRole("region", { name: "บัญชีที่ใช้งาน", exact: true });
    await expect(list.getByRole("heading", { level: 3 })).toHaveCount(1);
    await expect(list.getByRole("heading", { name: "บัญชีทดสอบ", exact: true })).toBeVisible();
  });
}

// Both pages already have authenticated, onboarded users. No Sign Up or successful
// mutations are needed, so this can also run against existing Preview sessions.
type AccountBalanceRow = { name: string; balance: string };

export async function verifyEstablishedAccountOwnership(firstPage: Page, secondPage: Page) {
  expect(firstPage.context()).not.toBe(secondPage.context());
  const pages = [firstPage, secondPage];
  const snapshots = await Promise.all(pages.map(readAccounts));
  for (const accounts of snapshots) expect(accounts.length).toBeGreaterThan(0);
  const firstIds = new Set(snapshots[0].map(({ id }) => id));
  expect(snapshots[1].filter(({ id }) => firstIds.has(id))).toEqual([]);

  const sorted = (rows: AccountBalanceRow[]) =>
    rows.map((row) => JSON.stringify(row)).sort();
  async function verifyPresentation(page: Page, accounts: AccountSummaryResponse[]) {
    const expected = sorted(accounts.map((account) => ({
      name: account.name, balance: formatMinorBaht(account.balanceMinor),
    })));
    for (const path of ["/", "/settings/accounts"]) {
      await page.goto(path);
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(page).toHaveURL(new RegExp(`${path === "/" ? "/" : "/settings/accounts"}$`));
        const region = page.getByRole("region", { name: "บัญชีที่ใช้งาน", exact: true });
        await expect(region).toBeVisible();
        if (path === "/") {
          const rows = region.getByRole("listitem");
          await expect(rows).toHaveCount(accounts.length);
          const actual = await Promise.all((await rows.all()).map(async (row) => ({
            name: (await row.locator("p").nth(0).innerText()).trim(),
            balance: (await row.locator("p").nth(2).innerText()).trim(),
          })));
          expect(sorted(actual)).toEqual(expected);
          const total = accounts.reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0));
          await expect(page.getByLabel(`ยอดเงินรวม ${formatMinorBaht(total.toString())}`, { exact: true })).toBeVisible();
        } else {
          const cards = region.locator('[data-slot="card"]');
          await expect(cards).toHaveCount(accounts.length);
          const actual = await Promise.all((await cards.all()).map(async (card) => ({
            name: (await card.getByRole("heading", { level: 3 }).innerText()).trim(),
            balance: (await card.locator("p").filter({ hasText: /^ยอดคงเหลือ:/ }).innerText()).replace(/^ยอดคงเหลือ:\s*/, ""),
          })));
          // Compare complete rows as a multiset: different owners may share names.
          expect(sorted(actual)).toEqual(expected);
        }
        expect(await readAccounts(page)).toEqual(accounts);
      }
    }
  }

  await test.step("both owners see only their own API snapshot on Dashboard and Accounts, including reload", async () => {
    for (let index = 0; index < pages.length; index++) await verifyPresentation(pages[index], snapshots[index]);
  });
  await test.step("valid cross-owner PATCH requests return safe 404s in both directions without changing either owner", async () => {
    for (let index = 0; index < pages.length; index++) {
      for (const account of snapshots[1 - index]) {
        const result = await mutateAccount(pages[index], `/api/accounts/${account.id}`, "PATCH", {
          name: "ตรวจ ownership ข้ามผู้ใช้", type: account.type,
          openingBalanceMinor: account.openingBalanceMinor,
          trackingStartDate: account.trackingStartDate, version: account.version,
        });
        expect(result).toMatchObject({ status: 404, payload: { code: "NOT_FOUND" } });
        for (const field of ["currentAccount", "currentVersion", "ownerId", "userId", "user_id"]) {
          expect(result.payload).not.toHaveProperty(field);
        }
        expect(JSON.stringify(result.payload)).not.toContain(account.id);
      }
    }
    for (let index = 0; index < pages.length; index++) {
      expect(await readAccounts(pages[index])).toEqual(snapshots[index]);
      await verifyPresentation(pages[index], snapshots[index]);
    }
  });
}
