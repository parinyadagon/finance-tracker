import { expect, test, type Page, type Route } from "@playwright/test";
import { z } from "zod";
import { isAccountList } from "@/lib/api/account";
import { isIncomeResponse, isRecentTransactionList } from "@/features/transactions/api/contract";
import { formatTransactionMoney } from "@/features/transactions/recent/presentation";
import { chooseOption } from "./controls";
import { resolveAPIRequestTarget } from "./request-target";

type TransactionType = "income" | "expense";
type Attempt = { key: string; body: string; status: number; id: string };
type Draft = { account: string; category: string; amount: string; note: string; date: string; time: string };
type Evidence = { scenario: string; type: TransactionType; requests: number; statuses: number[]; passed: boolean };

const previewOrigin = "https://preview.finance-tracker.localhost";
const names = {
  income: { account: "บัญชีปลายทาง", category: "หมวดรายรับ", accountField: "destinationAccountId", tab: "รายรับ", submit: "บันทึกรายรับ", success: "บันทึกรายรับแล้ว" },
  expense: { account: "บัญชีต้นทาง", category: "หมวดรายจ่าย", accountField: "sourceAccountId", tab: "รายจ่าย", submit: "บันทึกรายจ่าย", success: "บันทึกรายจ่ายแล้ว" },
};
const amountLabel = "จำนวนเงิน (บาท)";
const noteLabel = "หมายเหตุ (ไม่บังคับ)";
const dateLabel = "วันที่ (Asia/Bangkok)";
const timeLabel = "เวลา (Asia/Bangkok)";
const fieldErrorSchema = z.object({ code: z.literal("VALIDATION_ERROR"), fieldErrors: z.record(z.string(), z.array(z.string())) });

async function register(page: Page, suffix: string) {
  await page.goto("/sign-up");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
    return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  const username = `ref04_${suffix}`;
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(username);
  await page.getByLabel("อีเมล", { exact: true }).fill(`${username}@example.com`);
  for (const label of ["รหัสผ่าน", "ยืนยันรหัสผ่าน"]) await page.getByLabel(label, { exact: true }).fill("ref04-fixture-password-1234");
  const signedUp = page.waitForResponse((response) => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await signedUp).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill(`บัญชี REF-04 ${suffix}`);
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1,000.00");
  const onboarded = page.waitForResponse((response) => response.url().endsWith("/api/onboarding/complete") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  expect((await onboarded).status()).toBe(201);
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
}

async function readLedger(page: Page) {
  const raw = await page.evaluate(async () => {
    const accountsResponse = await fetch("/api/accounts", { cache: "no-store" });
    const recentResponse = await fetch("/api/transactions/recent", { cache: "no-store" });
    if (!accountsResponse.ok || !recentResponse.ok) throw new Error("Ledger read failed");
    const accounts: unknown = await accountsResponse.json();
    const recent: unknown = await recentResponse.json();
    return { accounts, recent };
  });
  if (!isAccountList(raw.accounts) || !isRecentTransactionList(raw.recent)) throw new Error("Invalid ledger response");
  return { accounts: raw.accounts, recent: raw.recent };
}

async function draftSnapshot(page: Page, type: TransactionType): Promise<Draft> {
  return {
    account: await page.getByLabel(names[type].account, { exact: true }).innerText(),
    category: await page.getByLabel(names[type].category, { exact: true }).innerText(),
    amount: await page.getByLabel(amountLabel, { exact: true }).inputValue(),
    note: await page.getByLabel(noteLabel, { exact: true }).inputValue(),
    date: await page.getByLabel(dateLabel, { exact: true }).innerText(),
    time: await page.getByLabel(timeLabel, { exact: true }).inputValue(),
  };
}

async function expectFrozenDraft(page: Page, type: TransactionType, draft: Draft) {
  for (const label of [names[type].account, names[type].category, amountLabel, noteLabel, dateLabel, timeLabel]) {
    await expect(page.getByLabel(label, { exact: true })).toBeDisabled();
  }
  expect(JSON.stringify(await draftSnapshot(page, type)) === JSON.stringify(draft)).toBe(true);
  await expect(page.getByRole("button", { name: names[type].submit, exact: true })).toBeDisabled();
}

async function sendToAPI(route: Route, page: Page, type: TransactionType, postData?: string) {
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  return route.fetch({ url: `${target.baseURL}/api/transactions/${type}`, headers: { ...await route.request().allHeaders(), Host: target.host }, ...(postData ? { postData } : {}) });
}

test.use({ viewport: { width: 390, height: 844 }, screenshot: "off", trace: "off", video: "off" });

test.describe("REF-04 form orchestration on real HTTPS Preview", () => {
  test.describe.configure({ mode: "serial", retries: 0 });
  test.skip(process.env.REF04_E2E !== "1", "REF04_E2E=1 opts into one local fixture signup");

  test("keeps mapped focus, frozen drafts and read recovery for Income and Expense", async ({ page, baseURL }, info) => {
    test.setTimeout(180_000);
    if (new URL(baseURL ?? previewOrigin).origin !== previewOrigin) throw new Error("REF-04 E2E requires the local HTTPS Preview origin");
    const suffix = Date.now().toString(36);
    const evidence: Evidence[] = [];
    await register(page, suffix);
    const initial = await readLedger(page);
    const account = initial.accounts[0];
    if (!account || initial.accounts.length !== 1) throw new Error("Expected one onboarding account");
    expect(initial.recent.length).toBe(0);
    expect(account.balanceMinor === "100000").toBe(true);
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();

    try {
      for (const type of ["income", "expense"] as const) {
        if (type === "expense") await page.getByRole("tab", { name: names[type].tab, exact: true }).click();
        await expect(page.getByRole("heading", { name: type === "income" ? "เพิ่มรายรับ" : "เพิ่มรายจ่าย", exact: true })).toBeVisible();
        await expect(page.getByLabel(amountLabel, { exact: true })).toBeFocused();
        await page.getByLabel(amountLabel, { exact: true }).fill("10.25");
        await chooseOption(page, page.getByLabel(names[type].account, { exact: true }), account.id);
        await chooseOption(page, page.getByLabel(names[type].category, { exact: true }), { index: 1 });
        const note = `REF-04 ${type} ${suffix}`;
        await page.getByLabel(noteLabel, { exact: true }).fill(note);
        const draft = await draftSnapshot(page, type);
        const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        expect(noOverflow).toBe(true);
        evidence.push({ scenario: "hydrated mobile amount focus and no horizontal overflow", type, requests: 0, statuses: [], passed: noOverflow });

        const endpoint = `**/api/transactions/${type}`;
        const validations = [
          { wireField: names[type].accountField, invalid: "", focus: names[type].account },
          { wireField: "categoryId", invalid: "", focus: names[type].category },
          { wireField: "amountMinor", invalid: "0", focus: amountLabel },
          { wireField: "occurredAt", invalid: "9999-01-01T00:00:00Z", focus: timeLabel },
          { wireField: "note", invalid: "\0", focus: noteLabel },
        ];
        for (const validation of validations) {
          const before = await readLedger(page);
          let requests = 0;
          const reject = async (route: Route) => {
            const body = z.record(z.string(), z.unknown()).parse(route.request().postDataJSON());
            const response = await sendToAPI(route, page, type, JSON.stringify({ ...body, [validation.wireField]: validation.invalid }));
            expect(response.status()).toBe(422);
            const raw: unknown = await response.json();
            const failure = fieldErrorSchema.parse(raw);
            expect(failure.fieldErrors[validation.wireField]?.includes("invalid")).toBe(true);
            requests++;
            await route.fulfill({ response });
          };
          await page.route(endpoint, reject);
          try {
            await page.getByRole("button", { name: names[type].submit, exact: true }).click();
            await expect(page.getByLabel(validation.focus, { exact: true })).toHaveAttribute("aria-invalid", "true");
            await expect(page.getByLabel(validation.focus, { exact: true })).toBeFocused();
            expect(JSON.stringify(await draftSnapshot(page, type)) === JSON.stringify(draft)).toBe(true);
            expect(requests).toBe(1);
            const unchanged = JSON.stringify(await readLedger(page)) === JSON.stringify(before);
            expect(unchanged).toBe(true);
            await expect(page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true })).toHaveCount(0);
            evidence.push({ scenario: `real server ${validation.wireField} validation maps focus and leaves ledger unchanged`, type, requests, statuses: [422], passed: unchanged });
          } finally { await page.unroute(endpoint, reject); }
        }

        let failReads = false;
        let failedReads = 0;
        const readEndpoint = (url: URL) => ["/api/accounts", "/api/transactions/recent", "/api/transactions/form-preferences", `/api/categories/${type}`].includes(url.pathname);
        const failRead = async (route: Route) => {
          if (failReads && route.request().method() === "GET") { failedReads++; await route.abort("failed"); }
          else await route.continue();
        };
        const attempts: Attempt[] = [];
        const loseFirstResponse = async (route: Route) => {
          const key = (await route.request().allHeaders())["idempotency-key"];
          const body = route.request().postData();
          if (!key || !body) throw new Error("Missing transaction intent");
          const response = await sendToAPI(route, page, type);
          expect(response.status()).toBe(201);
          const raw: unknown = await response.json();
          if (!isIncomeResponse(raw)) throw new Error("Invalid transaction result");
          attempts.push({ key, body, status: response.status(), id: raw.id });
          if (attempts.length === 1) await route.abort("failed");
          else await route.fulfill({ response });
        };
        await page.route(readEndpoint, failRead);
        await page.route(endpoint, loseFirstResponse);
        try {
          await page.getByRole("button", { name: names[type].submit, exact: true }).click();
          await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
          await expectFrozenDraft(page, type, draft);
          failReads = true;
          await page.getByRole("button", { name: "ตรวจรายการล่าสุด", exact: true }).click();
          await expect(page.getByText("โหลดข้อมูลล่าสุดไม่ได้", { exact: true })).toBeVisible();
          await expect(page.getByRole("button", { name: "โหลดข้อมูลอีกครั้ง", exact: true })).toBeEnabled();
          await expectFrozenDraft(page, type, draft);
          expect(attempts.length).toBe(1);
          expect(failedReads > 0).toBe(true);
          evidence.push({ scenario: "failed unresolved read preserves frozen references and draft without mutation", type, requests: attempts.length, statuses: attempts.map(({ status }) => status), passed: failedReads > 0 });

          await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
          await expect(page.getByText(names[type].success, { exact: true })).toBeVisible();
          await expect(page.getByText("บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้", { exact: true })).toBeVisible();
          await expect(page.getByLabel(amountLabel, { exact: true })).toBeEnabled();
          await expect(page.getByLabel(amountLabel, { exact: true })).toHaveValue("");
          await expect(page.getByLabel(noteLabel, { exact: true })).toHaveValue("");
          await expect(page.getByLabel(names[type].category, { exact: true })).toHaveAttribute("data-placeholder", "");
          await expect(page.getByLabel(names[type].category, { exact: true }).locator("[data-slot='select-value']")).toHaveText(`เลือก${names[type].category}`);
          await expect(page.getByLabel(names[type].account, { exact: true }).locator("[data-slot='select-value']")).toHaveText(draft.account);
          await expect(page.getByLabel(timeLabel, { exact: true })).toHaveValue(/^\d{2}:\d{2}(?::\d{2})?$/);
          const [first, retry] = attempts;
          if (!first || !retry) throw new Error("Explicit replay missing");
          const sameIntent = first.key === retry.key && first.body === retry.body && first.id === retry.id;
          expect(sameIntent).toBe(true);
          expect(attempts.length).toBe(2);
          evidence.push({ scenario: "explicit replay retains key body and result then resets fields", type, requests: attempts.length, statuses: attempts.map(({ status }) => status), passed: sameIntent });

          failReads = false;
          await page.getByRole("button", { name: "โหลดข้อมูลอีกครั้ง", exact: true }).click();
          await expect(page.getByText("บันทึกสำเร็จ แต่โหลดรายการและยอดใหม่ไม่ได้", { exact: true })).toHaveCount(0);
          await expect(page.locator("section[aria-labelledby='recent-transactions-title']").getByText(note, { exact: true })).toBeVisible();
          const saved = await readLedger(page);
          const expectedBalance = type === "income" ? "101025" : "100000";
          const ledgerCorrect = saved.recent.filter((row) => row.type === type && row.id === first.id && row.amountMinor === "1025").length === 1 && saved.accounts.find(({ id }) => id === account.id)?.balanceMinor === expectedBalance;
          expect(ledgerCorrect).toBe(true);
          await expect(page.locator("section[aria-labelledby='income-balances-title']")).toContainText(formatTransactionMoney(expectedBalance));
          expect(attempts.length).toBe(2);
          evidence.push({ scenario: "read-only success recovery shows recent row and server balance without extra POST", type, requests: attempts.length, statuses: attempts.map(({ status }) => status), passed: ledgerCorrect });
          const path = info.outputPath(`${type}-mobile-settled.png`);
          await page.getByRole("main").screenshot({ path });
          await info.attach(`${type}-mobile-settled`, { path, contentType: "image/png" });
        } finally {
          await page.unroute(endpoint, loseFirstResponse);
          await page.unroute(readEndpoint, failRead);
        }
      }
    } finally {
      await info.attach("ref04-redacted-evidence", { body: Buffer.from(JSON.stringify(evidence, null, 2)), contentType: "application/json" });
    }
  });
});
