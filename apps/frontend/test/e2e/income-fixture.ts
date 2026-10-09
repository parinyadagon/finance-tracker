import { verifyControlPresentation } from "./control-presentation-fixture";
import { chooseOption, chooseTime, dateText } from "./controls";
import { expect, type Page, type TestInfo } from "@playwright/test";
import type { AccountSummaryResponse, IncomeResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { resolveAPIRequestTarget } from "./request-target";

type IncomeAttempt = { key: string | undefined; body: string | null };

type CSRFTokenResponse = { token: string };

export async function verifyIncome(page: Page, testInfo: TestInfo) {
  const suffix = Date.now().toString(36);
  const accountName = `บัญชีรายรับ ${suffix}`;
  const note = `รายรับ response สูญหาย ${suffix}`;
  const beforeAccounts = await page.evaluate(async () => await (await fetch("/api/accounts", { cache: "no-store" })).json() as AccountSummaryResponse[]);
  await page.goto("/settings/accounts");
  await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
  await page.getByLabel("ชื่อบัญชี").fill(accountName);
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)").fill("-100.00");
  const createdResponse = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
  const response = await createdResponse;
  expect(response.status()).toBe(201);
  const created: AccountSummaryResponse = await response.json();
  expect(created).toMatchObject({ openingBalanceMinor: "-10000", balanceMinor: "-10000", hasBeenUsed: false });
  const openingRows = await page.evaluate(async () => await (await fetch("/api/transactions/recent", { cache: "no-store" })).json() as TransactionSummaryResponse[]);
  expect(openingRows.filter((transaction) => transaction.destinationAccountId === created.id)).toEqual([]);
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
  await expect(page.getByRole("heading", { name: "เพิ่มรายรับ", exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: accountName, exact: true }) }).getByText("คำเตือน: ยอดติดลบ ยังสามารถบันทึกรายการได้", { exact: true })).toBeVisible();

  const account = page.getByLabel("บัญชีปลายทาง");
  const category = page.getByLabel("หมวดรายรับ");
  const amount = page.getByLabel("จำนวนเงิน (บาท)");
  const submit = page.getByRole("button", { name: "บันทึกรายรับ", exact: true });
  await chooseOption(page, account, "");
  await submit.click(); await expect(account).toBeFocused();
  await chooseOption(page, account, created.id);
  await account.focus(); await page.keyboard.press("Tab"); await expect(category).toBeFocused();
  await chooseOption(page, category, { index: 1 });
  await page.keyboard.press("Tab"); await expect(amount).toBeFocused();
  await amount.fill("0"); await submit.focus(); await page.keyboard.press("Enter");
  await expect(amount).toBeFocused(); await expect(amount).toHaveAttribute("aria-invalid", "true");
  const expectedInput = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  await expect(page.getByLabel("วันที่ (Asia/Bangkok)")).toContainText(dateText(expectedInput));

  const timeTrigger = page.getByLabel("เวลา (Asia/Bangkok)", { exact: true });
  const initialTime = await timeTrigger.inputValue();
  expect(initialTime).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const defaultInstant = new Date(`${today}T${initialTime}+07:00`).getTime();
  expect(Math.abs(Date.now() - defaultInstant)).toBeLessThan(60_000);
  const chosenTime = `${initialTime.slice(0, 5)}:13`;
  await chooseTime(page, timeTrigger, chosenTime);

  await verifyControlPresentation(page, testInfo, "income", ["บัญชีปลายทาง", "หมวดรายรับ"], "วันที่ (Asia/Bangkok)", "เลือกวันที่ธุรกรรม");

  await amount.fill("1,250.75");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)").fill(note);
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  const attempts: IncomeAttempt[] = [];
  const results: IncomeResponse[] = [];
  await page.route("**/api/transactions/income", async (route) => {
    const headers = await route.request().allHeaders();
    attempts.push({ key: headers["idempotency-key"], body: route.request().postData() });
    const response = await route.fetch({ url: `${target.baseURL}/api/transactions/income`, headers: { ...headers, Host: target.host } });
    expect(response.status()).toBe(201);
    results.push(await response.json());
    if (attempts.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });
  try {
    await submit.click();
    await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    for (const label of ["บัญชีปลายทาง", "หมวดรายรับ", "จำนวนเงิน (บาท)", "เวลา (Asia/Bangkok)", "วันที่ (Asia/Bangkok)", "หมายเหตุ (ไม่บังคับ)"]) {
      await expect(page.getByLabel(label, { exact: true })).toBeDisabled();
    }
    await expect(amount).toBeDisabled(); await expect(amount).toHaveValue("1,250.75");
    expect(attempts).toHaveLength(1);
    expect(JSON.parse(attempts[0].body!).occurredAt).toBe(new Date(`${today}T${chosenTime}+07:00`).toISOString());
    await page.getByRole("link", { name: "รายการ", exact: true }).click();
    await expect(page.getByRole("heading", { name: "รายการธุรกรรม", exact: true })).toBeVisible();
    await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
    await expect(page.getByText(/ยังยืนยันผลการบันทึกไม่ได้/)).toBeVisible();
    await expect(amount).toBeDisabled(); await expect(amount).toHaveValue("1,250.75");
    await expect(page.getByLabel("หมายเหตุ (ไม่บังคับ)")).toHaveValue(note);
    expect(attempts).toHaveLength(1);
    const dialogPromise = page.waitForEvent("dialog");
    const reloadResult = page.reload({ timeout: 10_000 }).then(() => "reloaded", () => "cancelled");
    const dialog = await dialogPromise;
    expect(dialog.type()).toBe("beforeunload");
    await dialog.dismiss();
    expect(await reloadResult).toBe("cancelled");
    await expect(amount).toBeDisabled(); await expect(amount).toHaveValue("1,250.75");
    expect(attempts).toHaveLength(1);
    await page.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง", exact: true }).click();
    await expect(page.getByText("บันทึกรายรับแล้ว", { exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="card"]').filter({ hasText: note }).getByText("+฿1,250.75", { exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: accountName, exact: true }) }).getByText("฿1,150.75", { exact: true })).toBeVisible();
    expect(attempts).toHaveLength(2); expect(attempts[1]).toEqual(attempts[0]); expect(results[1]).toEqual(results[0]);
    expect(attempts[0].key).toMatch(/^[A-Za-z0-9._~:-]{16,128}$/);
  } finally { await page.unroute("**/api/transactions/income"); }

  const conflict = await page.evaluate(async ({ key, body }) => {
    const csrf = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json() as CSRFTokenResponse;
    const response = await fetch("/api/transactions/income", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token, "Idempotency-Key": key },
      body: JSON.stringify({ ...JSON.parse(body), amountMinor: "1" }),
    });
    return { status: response.status, payload: await response.json() };
  }, { key: attempts[0].key!, body: attempts[0].body! });
  expect(conflict).toMatchObject({ status: 409, payload: { code: "IDEMPOTENCY_CONFLICT" } });

  await page.reload();
  await expect(page.locator('[data-slot="card"]').filter({ hasText: note }).getByText("+฿1,250.75", { exact: true })).toBeVisible();
  const saved = await page.evaluate(async () => ({
    accounts: await (await fetch("/api/accounts", { cache: "no-store" })).json() as AccountSummaryResponse[],
    recent: await (await fetch("/api/transactions/recent", { cache: "no-store" })).json() as TransactionSummaryResponse[],
  }));
  const incomeRows = saved.recent.filter((transaction) => transaction.destinationAccountId === created.id);
  expect(incomeRows).toHaveLength(1); expect(incomeRows[0].id).toBe(results[0].id);
  expect(saved.accounts.find((account) => account.id === created.id)).toMatchObject({ balanceMinor: "115075", hasBeenUsed: true });
  expect(saved.accounts.filter((account) => account.id !== created.id)).toEqual(beforeAccounts);
  const total = beforeAccounts.reduce((sum, account) => sum + BigInt(account.balanceMinor), BigInt(0)) + BigInt(115075);
  const magnitude = total < BigInt(0) ? -total : total;
  const formatted = `${total < BigInt(0) ? "−" : ""}฿${new Intl.NumberFormat("th-TH", { numberingSystem: "latn" }).format(magnitude / BigInt(100))}.${(magnitude % BigInt(100)).toString().padStart(2, "0")}`;
  await page.getByRole("link", { name: "หน้าแรก", exact: true }).click();
  await expect(page.getByLabel(`ยอดเงินรวม ${formatted}`)).toBeVisible();
  await page.goto("/settings/accounts");
  await page.getByRole("button", { name: `แก้ไข ${accountName}`, exact: true }).click();
  await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toBeDisabled();
  await expect(page.getByLabel("วันที่เริ่มติดตาม", { exact: true })).toBeDisabled();
  const editedName = `${accountName} แก้ไขแล้ว`;
  await page.getByLabel("ชื่อบัญชี").fill(editedName);
  await page.getByRole("button", { name: "ธนาคาร", exact: true }).click();
  const editResponse = page.waitForResponse((response) => response.url().endsWith(`/api/accounts/${created.id}`) && response.request().method() === "PATCH");
  await page.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }).click();
  const edit = await editResponse;
  expect(edit.status()).toBe(200);
  expect(await edit.json()).toMatchObject({ id: created.id, name: editedName, type: "bank", balanceMinor: "115075", hasBeenUsed: true, version: created.version + 1 });
  await page.reload();
  await page.getByRole("button", { name: `แก้ไข ${editedName}`, exact: true }).click();
  await expect(page.getByLabel("ยอดตั้งต้น (บาท)")).toBeDisabled();
  await expect(page.getByLabel("วันที่เริ่มติดตาม", { exact: true })).toBeDisabled();
  await page.goto("/transactions");
  const historyRow = page.getByRole("region", { name: "ผลการค้นหา", exact: true }).getByRole("listitem").filter({ hasText: note });
  await expect(historyRow.getByText("+฿1,250.75", { exact: true })).toBeVisible();
  await expect(historyRow.getByText(editedName, { exact: true })).toBeVisible();

  const acceptanceAccountName = `บัญชีตรวจรับ ${suffix}`;
  const acceptanceNote = `ตัวอย่างตรวจรับ ${suffix}`;
  await page.goto("/settings/accounts");
  await page.getByRole("button", { name: "เพิ่มบัญชีใหม่", exact: true }).click();
  await page.getByLabel("ชื่อบัญชี").fill(acceptanceAccountName);
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)").fill("1,000.00");
  const acceptanceAccountResponse = page.waitForResponse((response) => response.url().endsWith("/api/accounts") && response.request().method() === "POST");
  await page.getByRole("button", { name: "เพิ่มบัญชี", exact: true }).click();
  const acceptanceAccount = await acceptanceAccountResponse;
  expect(acceptanceAccount.status()).toBe(201);
  const acceptanceCreated: AccountSummaryResponse = await acceptanceAccount.json();
  expect(acceptanceCreated).toMatchObject({ openingBalanceMinor: "100000", balanceMinor: "100000", hasBeenUsed: false });
  await page.getByRole("navigation", { name: "เมนูหลัก" }).getByRole("link", { name: "เพิ่มรายการ", exact: true }).click();
  await chooseOption(page, account, acceptanceCreated.id);
  await chooseOption(page, category, { index: 1 });
  await amount.fill("500.00");
  await page.getByLabel("หมายเหตุ (ไม่บังคับ)").fill(acceptanceNote);
  const acceptanceIncomeResponse = page.waitForResponse((response) => response.url().endsWith("/api/transactions/income") && response.request().method() === "POST");
  await submit.click();
  const acceptanceIncome = await acceptanceIncomeResponse;
  expect(acceptanceIncome.status()).toBe(201);
  const acceptanceResult: IncomeResponse = await acceptanceIncome.json();
  await expect(page.getByText("บันทึกรายรับแล้ว", { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: acceptanceAccountName, exact: true }) }).getByText("฿1,500.00", { exact: true })).toBeVisible();
  const acceptanceHeaders = await acceptanceIncome.request().allHeaders();
  const acceptanceReplay = await page.evaluate(async ({ key, body }) => {
    const csrf = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json() as CSRFTokenResponse;
    const response = await fetch("/api/transactions/income", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf.token, "Idempotency-Key": key },
      body,
    });
    return { status: response.status, payload: await response.json() };
  }, { key: acceptanceHeaders["idempotency-key"], body: acceptanceIncome.request().postData()! });
  expect(acceptanceReplay).toEqual({ status: 201, payload: acceptanceResult });
  await page.reload();
  await expect(page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { name: acceptanceAccountName, exact: true }) }).getByText("฿1,500.00", { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="card"]').filter({ hasText: acceptanceNote })).toHaveCount(1);
  await expect(page.locator('[data-slot="card"]').filter({ hasText: acceptanceNote }).getByText("+฿500.00", { exact: true })).toBeVisible();
  const acceptanceRows = await page.evaluate(async () => await (await fetch("/api/transactions/recent", { cache: "no-store" })).json() as TransactionSummaryResponse[]);
  expect(acceptanceRows.filter((transaction) => transaction.destinationAccountId === acceptanceCreated.id).map((transaction) => transaction.id)).toEqual([acceptanceResult.id]);
}
