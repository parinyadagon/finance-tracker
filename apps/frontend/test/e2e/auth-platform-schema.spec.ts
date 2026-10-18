import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { validate as session } from "@/lib/api/generated/validators/current-session.mjs";
import { validate as availability } from "@/lib/api/generated/validators/sign-up-availability.mjs";
import { validate as csrf } from "@/lib/api/generated/validators/csrf-response.mjs";
import { validate as health } from "@/lib/api/generated/validators/health-response.mjs";
import { validate as error } from "@/lib/api/generated/validators/error-response.mjs";
import { isAccountList } from "@/lib/api/account";
import { isIncomeCategoryList, isIncomeResponse, isTransactionPage } from "@/features/transactions/api/contract";
import { changePassword } from "./password-change-fixture";

test.use({ trace: "off", video: "off" });

test("PAR-225 preserves live Auth, CSRF, errors and Account/Transaction readers", async ({ page }, info) => {
  test.skip(process.env.PAR225_E2E !== "1", "PAR-225 requires its local HTTPS API and production Web build");
  test.setTimeout(180_000);
  const failures: string[] = [];
  page.on("pageerror", failure => failures.push(failure.message));
  const suffix = randomUUID().replaceAll("-", "").slice(0, 14);
  const username = `par225_${suffix}`;
  const email = `${username}@example.com`;
  const password = "par225-local-password-1234";
  const changedPassword = "par225-changed-password-1234";
  async function signIn(password: string) {
    await expect.poll(async () => {
      await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
      return page.getByLabel("อีเมลหรือชื่อผู้ใช้").getAttribute("aria-invalid");
    }).toBe("true");
    await page.getByLabel("อีเมลหรือชื่อผู้ใช้").fill(username);
    await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
    const login = page.waitForResponse(response => response.url().endsWith("/api/auth/login") && response.request().method() === "POST");
    await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
    expect((await login).status()).toBe(200);
    await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
  }
  await page.goto("/sign-up");
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
    return page.getByLabel("ชื่อผู้ใช้", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อผู้ใช้", { exact: true }).fill(username);
  await page.getByLabel("อีเมล", { exact: true }).fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill(password);
  const registration = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-up") && response.request().method() === "POST");
  await page.getByRole("button", { name: "สร้างบัญชี", exact: true }).click();
  expect((await registration).status()).toBe(201);
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect.poll(async () => {
    await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
    return page.getByLabel("ชื่อบัญชี", { exact: true }).getAttribute("aria-invalid");
  }).toBe("true");
  await page.getByLabel("ชื่อบัญชี", { exact: true }).fill("PAR-225 smoke account");
  await page.getByRole("button", { name: "เงินสด", exact: true }).click();
  await page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true }).fill("1000.00");
  await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
  await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();

  const cookies = await page.context().cookies();
  expect(cookies.find(cookie => cookie.name === "__Host-finance_session")).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });
  const readers: Record<string, (payload: unknown) => boolean> = {
    "/api/auth/session": session,
    "/api/auth/sign-up": availability,
    "/api/auth/csrf": csrf,
    "/api/health/live": health,
    "/api/health/ready": health,
    "/api/accounts": isAccountList,
    "/api/categories/income": isIncomeCategoryList,
    "/api/transactions?page=1&pageSize=20": isTransactionPage,
  };
  const results = [];
  for (const [path, validate] of Object.entries(readers)) {
    const result = await page.evaluate(async path => {
      const response = await fetch(path, { cache: "no-store" });
      const payload: unknown = await response.json();
      return { status: response.status, payload };
    }, path);
    expect(result.status, path).toBe(200);
    expect(validate(result.payload), path).toBe(true);
    results.push({ path, status: result.status, valid: true });
  }
  const mutation = await page.evaluate(async () => {
    const accounts = await (await fetch("/api/accounts")).json();
    const categories = await (await fetch("/api/categories/income")).json();
    const bootstrap = await (await fetch("/api/auth/csrf")).json();
    const response = await fetch("/api/transactions/income", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": bootstrap.token, "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ destinationAccountId: accounts[0].id, categoryId: categories[0].id, amountMinor: "1234", note: "PAR-225 smoke income", occurredAt: new Date().toISOString() }),
    });
    const payload: unknown = await response.json();
    return { status: response.status, payload };
  });
  expect(mutation.status).toBe(201);
  expect(isIncomeResponse(mutation.payload)).toBe(true);
  await page.goto("/transactions");
  await expect(page.getByText("PAR-225 smoke income", { exact: true })).toBeVisible();
  const rejection = await page.evaluate(async () => {
    const response = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const payload: unknown = await response.json();
    return { status: response.status, requestId: response.headers.get("X-Request-ID"), payload };
  });
  expect(rejection.status).toBe(403);
  expect(error(rejection.payload)).toBe(true);
  if (!error(rejection.payload)) throw new Error("live safe envelope missing");
  expect(rejection.payload.requestId).toBe(rejection.requestId);
  expect(rejection.payload.code).toBe("CSRF_INVALID");
  await page.goto("/settings");
  const logout = page.waitForResponse(response => response.url().endsWith("/api/auth/logout") && response.request().method() === "POST");
  await page.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
  expect((await logout).status()).toBe(204);
  await expect(page).toHaveURL(/\/login$/);
  await signIn(password);
  await page.goto("/settings");
  expect((await changePassword(page, changedPassword)).status()).toBe(204);
  await expect(page).toHaveURL(/\/login$/);
  await signIn(changedPassword);
  await page.screenshot({ path: info.outputPath("par-225-live-auth.png"), fullPage: true });
  expect(failures).toEqual([]);
  await info.attach("par-225-live-results", { body: JSON.stringify({ results, income: mutation.status, csrfError: rejection.status, changePassword: 204, logout: 204, login: 200, failures }, null, 2), contentType: "application/json" });
});
