import { verifyControlPresentation } from "./control-presentation-fixture";
import { authViewports, verifyAuthPresentation } from "./auth-presentation-fixture";
import { verifyOnboardingLostResponse } from "./onboarding-recovery-fixture";
import {
  expect,
  request as requestFactory,
  test,
  type BrowserContext,
  type Page,
  type Request,
} from "@playwright/test";

import { verifyAccountManagement } from "./account-management-fixture";
import { verifyIncome } from "./income-fixture";
import { verifyExpense } from "./expense-fixture";
import { verifyRecentTransactions } from "./recent-transactions-fixture";
import { verifyTransactionList } from "./transaction-list-fixture";
import { verifyTransactionEdit } from "./transaction-edit-fixture";
import { verifyTransactionEditFullStack } from "./transaction-edit-validation-fixture";
import { verifyTransactionListFullStack } from "./transaction-list-validation-fixture";
import { verifyRecentTransactionStressPresentation } from "./recent-transactions-presentation-fixture";
import { prepareForeignExpense, verifyExpenseIsolation } from "./expense-validation-fixture";
import { readAccounts, verifyAccountEdits, verifyAccountOwnership, verifyEstablishedAccountOwnership } from "./account-validation-fixture";
import { changePassword } from "./password-change-fixture";
import { resolveAPIRequestTarget } from "./request-target";
import { verifyBackendRefactor, verifyPersistedSessionExpiry } from "./backend-refactor-validation-fixture";
import { verifyTransactionLifecycle } from "./transaction-lifecycle-fixture";
import { verifyTransactionLifecycleState, verifyLifecycleSessionReset } from "./transaction-lifecycle-state-fixture";

test.describe.configure({ mode: "serial" });

const signUpMode = process.env.SIGNUP_E2E_MODE ?? "enabled";
if (!["enabled", "disabled", "skip"].includes(signUpMode)) {
  throw new Error("SIGNUP_E2E_MODE must be enabled, disabled, or skip");
}

const suffix = Date.now().toString(36);
const password = "password1234";
const changedPassword = "changed-password-1234";
type TransactionListSession = { baseURL: string; storageState: Awaited<ReturnType<BrowserContext["storageState"]>> };

let transactionListSession: TransactionListSession | undefined;
let foreignListSession: typeof transactionListSession;
let foreignExpenseReferences: Awaited<ReturnType<typeof prepareForeignExpense>> | undefined;

async function waitForAuthForm(page: Page, labels: string[], buttonName: string) {
  const authRequests: Request[] = [];
  const recordRequest = (request: Request) => {
    if (request.method() === "POST" && /\/api\/auth\/(sign-up|login)$/.test(request.url())) {
      authRequests.push(request);
    }
  };
  page.on("request", recordRequest);
  try {
    // Empty-form validation proves the React handler is attached without
    // consuming an Auth rate-limit attempt or relying on a fixed delay.
    for (const label of labels) await page.getByLabel(label, { exact: true }).fill("");
    await expect.poll(async () => {
      await page.getByRole("button", { name: buttonName, exact: true }).click();
      return page.getByLabel(labels[0], { exact: true }).getAttribute("aria-invalid");
    }).toBe("true");
    expect(authRequests).toHaveLength(0);
  } finally {
    page.off("request", recordRequest);
  }
}

async function submit(page: Page, username: string, email: string) {
  await waitForAuthForm(page, ["ชื่อผู้ใช้", "อีเมล", "รหัสผ่าน", "ยืนยันรหัสผ่าน"], "สร้างบัญชี");
  await page.getByLabel("ชื่อผู้ใช้").fill(username);
  await page.getByLabel("อีเมล").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByLabel("ยืนยันรหัสผ่าน").fill(password);
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/auth/sign-up") &&
      candidate.request().method() === "POST",
  );
  await page.getByRole("button", { name: "สร้างบัญชี" }).click();
  return response;
}

async function login(
  page: Page,
  identifier: string,
  submittedPassword = password,
) {
  await waitForAuthForm(page, ["อีเมลหรือชื่อผู้ใช้", "รหัสผ่าน"], "เข้าสู่ระบบ");
  await page.getByLabel("อีเมลหรือชื่อผู้ใช้").fill(identifier);
  await page.getByLabel("รหัสผ่าน").fill(submittedPassword);
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/auth/login") &&
      candidate.request().method() === "POST",
  );
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  return response;
}

async function logout(page: Page) {
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/auth/logout") &&
      candidate.request().method() === "POST",
  );
  await page.getByRole("button", { name: "ออกจากระบบ" }).click();
  return response;
}

type CSRFTokenResponse = { token: string };

test.describe("enabled public Sign Up", () => {
  // Serial retries rerun registration after this suite consumes the shared IP quota.
  test.describe.configure({ retries: 0 });
  test.skip(signUpMode !== "enabled", "enabled Sign Up scenarios are not selected");

  test("redirects unauthenticated account pages to Login", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/login$/);
  });

  for (const viewport of authViewports) {
    test(`renders Auth forms in both themes with keyboard at ${viewport.width}x${viewport.height}`, async ({ page }, info) => {
      await page.goto("/login");
      await verifyAuthPresentation(page, info, [viewport]);
    });
  }

  test("rejects missing CSRF and an untrusted Origin", async ({ page, request }) => {
    const payload = {
      username: `csrf_${suffix}`,
      email: `csrf-${suffix}@example.com`,
      password,
    };
    await page.goto("/sign-up");
    const targetOrigin = new URL(page.url()).origin;
    const requestTarget = resolveAPIRequestTarget(targetOrigin);
    const missingCSRF = await page.evaluate(async (body) => {
      const response = await fetch("/api/auth/sign-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: response.status, payload: await response.json() };
    }, payload);
    expect(missingCSRF.status).toBe(403);
    expect(missingCSRF.payload.code).toBe("CSRF_INVALID");

    const untrusted = await request.post(`${requestTarget.baseURL}/api/auth/sign-up`, {
      data: payload,
      headers: {
        Host: requestTarget.host,
        Origin: "https://attacker.invalid",
      },
    });
    expect(untrusted.status()).toBe(403);
    expect((await untrusted.json()).code).toBe("REQUEST_ORIGIN_INVALID");
  });

  test("completes registration, rate limits, and changes password across sessions", async ({
    browser,
    context,
    page,
  }, testInfo) => {
    type ForeignExpense = {
      references: Awaited<ReturnType<typeof prepareForeignExpense>>;
      storageState: Awaited<ReturnType<typeof context.storageState>>;
    };

    test.setTimeout(180_000);
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      if (response.status() === 429 && path.startsWith("/api/auth/")) {
        // Diagnostics contain no payload, cookies or credentials.
        console.info(`Auth rate limit: ${path}; Retry-After=${response.headers()["retry-after"] ?? "missing"}`);
      }
    });
    const username = `e2e_${suffix}`;
    const email = `e2e-${suffix}@example.com`;
    let foreignExpense: ForeignExpense | undefined;

    await page.goto("/sign-up");
    const targetOrigin = new URL(page.url()).origin;
    const requestTarget = resolveAPIRequestTarget(targetOrigin);
    const initialPreparation = page.waitForResponse(
      (candidate) => candidate.url().endsWith("/api/onboarding/prepare") && candidate.request().method() === "POST",
    );
    const success = await submit(page, username, email);
    expect(success.status()).toBe(201);
    expect((await initialPreparation).status()).toBe(204);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByRole("heading", { name: "สร้างบัญชีการเงินแรก" })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "เมนูหลัก" }),
    ).toHaveCount(0);

    const preparationAndInvalidAccount = await page.evaluate(async () => {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrf = (await csrfResponse.json()) as CSRFTokenResponse;
      const headers = { "Content-Type": "application/json", "X-CSRF-Token": csrf.token };
      const [first, second] = await Promise.all([
        fetch("/api/onboarding/prepare", { method: "POST", headers }),
        fetch("/api/onboarding/prepare", { method: "POST", headers }),
      ]);
      const invalid = await fetch("/api/onboarding/complete", {
        method: "POST", headers,
        body: JSON.stringify({ name: " ", type: "cash", openingBalanceMinor: "100", trackingStartDate: "2026-09-26" }),
      });
      const accounts = await fetch("/api/accounts", { cache: "no-store" });
      return {
        preparations: [first.status, second.status], invalid: invalid.status,
        invalidPayload: await invalid.json(), accounts: await accounts.json(),
      };
    });
    expect(preparationAndInvalidAccount.preparations).toEqual([204, 204]);
    expect(preparationAndInvalidAccount.invalid).toBe(422);
    expect(preparationAndInvalidAccount.invalidPayload).toMatchObject({
      code: "VALIDATION_ERROR", fieldErrors: { name: ["invalid"] },
    });
    expect(preparationAndInvalidAccount.accounts).toEqual([]);
    await expect(page).toHaveURL(/\/onboarding$/);

    await page.goto("/");
    await expect(page).toHaveURL(/\/onboarding$/);
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.getByLabel("ชื่อบัญชี")).toBeVisible();
      await expect(page.getByRole("button", { name: "สร้างบัญชีแรก" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      for (const theme of ["light", "dark"] as const) {
        await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.screenshot({ path: testInfo.outputPath(`onboarding-${theme}-${viewport.width}x${viewport.height}.png`), fullPage: true });
      }
    }
    await verifyControlPresentation(page, testInfo, "onboarding", [], "วันที่เริ่มติดตาม");
    await page.getByLabel("ชื่อบัญชี").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "เงินสด" })).toBeFocused();

    await page.getByLabel("ชื่อบัญชี").fill("บัญชีทดสอบ");
    await page.getByRole("button", { name: "เงินสด" }).click();
    await page.getByLabel("ยอดตั้งต้น (บาท)").fill("-1,250.75");
    await verifyOnboardingLostResponse(page, testInfo);
    await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
    await expect(page.getByLabel("ยอดเงินรวม −฿1,250.75")).toBeVisible();
    await expect(page.getByText("มียอดติดลบ")).toBeVisible();
    await expect(page.getByText("บัญชีทดสอบ")).toBeVisible();
    await page.reload();
    await expect(page.getByText("บัญชีทดสอบ")).toBeVisible();
    await expect(page.getByLabel("ยอดเงินรวม −฿1,250.75")).toBeVisible();
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/$/);
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await expect(page.getByRole("heading", { name: /ภาพรวมเดือน/ })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    }

    await verifyAccountManagement(page, testInfo);
    const ownerAccounts = await verifyAccountEdits(page, context);

    const session = (await context.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(session).toMatchObject({
      name: "__Host-finance_session",
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/",
    });
    expect(session?.expires ?? 0).toBeGreaterThan(
      Date.now() / 1000 + 29 * 86400,
    );
    if (process.env.FT13_E2E_DATABASE_FIXTURES === "1") await verifyPersistedSessionExpiry(page);

    const rotation = await page.evaluate(async ({ identifier, password }) => {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const csrf = (await csrfResponse.json()) as CSRFTokenResponse;
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf.token,
        },
        body: JSON.stringify({ identifier, password }),
      });
      return { status: response.status, payload: await response.json() };
    }, { identifier: username, password });
    expect(rotation.status).toBe(200);
    expect(rotation.payload).toEqual({ username, email });

    const rotatedSession = (await context.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(rotatedSession?.value).toBeTruthy();
    expect(rotatedSession?.value).not.toBe(session?.value);
    if (process.env.FT13_E2E_DATABASE_FIXTURES === "1") await verifyPersistedSessionExpiry(page);
    const staleSessionContext = await requestFactory.newContext({
      baseURL: requestTarget.baseURL,
      ignoreHTTPSErrors: true,
      extraHTTPHeaders: {
        Host: requestTarget.host,
        Cookie: `${session?.name}=${session?.value}`,
      },
    });
    expect((await staleSessionContext.get("/api/auth/session")).status()).toBe(401);
    await staleSessionContext.dispose();
    const invalidSessionContext = await browser.newContext({
      baseURL: targetOrigin,
      ignoreHTTPSErrors: true,
    });
    await invalidSessionContext.addCookies([{
      name: session!.name,
      value: session!.value,
      url: targetOrigin,
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
    }]);
    const invalidSessionPage = await invalidSessionContext.newPage();
    await invalidSessionPage.goto("/");
    await expect(invalidSessionPage).toHaveURL(/\/login$/);
    await invalidSessionContext.close();

    const firstLogout = await logout(page);
    expect(firstLogout.status()).toBe(204);
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/login$/);

    const wrongPassword = await login(page, email, "wrong-password");
    expect(wrongPassword.status()).toBe(401);
    const wrongPasswordPayload = await wrongPassword.json();
    const unknownIdentifier = `missing_${suffix}`;
    const unknownAccount = await login(
      page,
      unknownIdentifier,
      "wrong-password",
    );
    expect(unknownAccount.status()).toBe(401);
    const unknownAccountPayload = await unknownAccount.json();
    expect({
      code: unknownAccountPayload.code,
      message: unknownAccountPayload.message,
      fieldErrors: unknownAccountPayload.fieldErrors,
    }).toEqual({
      code: wrongPasswordPayload.code,
      message: wrongPasswordPayload.message,
      fieldErrors: wrongPasswordPayload.fieldErrors,
    });
    await expect(
      page.getByText("ไม่สามารถยืนยันตัวตนได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่"),
    ).toBeVisible();

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      const failure = await login(
        page,
        unknownIdentifier,
        "wrong-password",
      );
      expect(failure.status()).toBe(401);
    }
    const limitedLogin = await login(
      page,
      unknownIdentifier,
      "wrong-password",
    );
    expect(limitedLogin.status()).toBe(429);
    expect(Number(limitedLogin.headers()["retry-after"])).toBeGreaterThan(0);
    await expect(page.getByText("มีการลองหลายครั้งเกินไป")).toBeVisible();

    const emailLogin = await login(page, email);
    expect(emailLogin.status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    const loginSession = (await context.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(loginSession).toMatchObject({
      name: "__Host-finance_session",
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/",
    });

    const secondLogout = await logout(page);
    expect(secondLogout.status()).toBe(204);
    await expect(page).toHaveURL(/\/login$/);
    const usernameLogin = await login(page, username.toUpperCase());
    expect(usernameLogin.status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/sign-up");
    await expect(page).toHaveURL(/\/$/);
    await page.goto("about:blank");
    await context.clearCookies();

    await page.goto("/sign-up");
    const duplicateUsername = await submit(
      page,
      username,
      `other-${suffix}@example.com`,
    );
    expect(duplicateUsername.status()).toBe(422);
    await expect(page.getByText("ชื่อผู้ใช้นี้ถูกใช้แล้ว")).toBeVisible();

    await page.reload();
    const duplicateEmail = await submit(page, `mail_${suffix}`, email);
    expect(duplicateEmail.status()).toBe(422);
    await expect(page.getByText("อีเมลนี้ถูกใช้แล้ว")).toBeVisible();

    for (const index of [4, 5]) {
      await page.reload();
      const allowed = await submit(
        page,
        `user${index}_${suffix}`,
        `user${index}-${suffix}@example.com`,
      );
      expect(allowed.status()).toBe(201);
      await expect(page).toHaveURL(/\/onboarding$/);
      if (index === 4) {
        expect((await logout(page)).status()).toBe(204);
        const accountlessLogin = await login(page, `user${index}-${suffix}@example.com`);
        expect(accountlessLogin.status()).toBe(200);
        await expect(page).toHaveURL(/\/onboarding$/);
        await verifyAccountOwnership(page, ownerAccounts);
        foreignExpense = {
          references: await prepareForeignExpense(page),
          storageState: await context.storageState(),
        };
      }
      await page.goto("about:blank");
      await context.clearCookies();
      await page.goto("/sign-up");
    }

    const limited = await submit(
      page,
      `limited_${suffix}`,
      `limited-${suffix}@example.com`,
    );
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    await expect(page.getByText("มีการลองหลายครั้งเกินไป")).toBeVisible();

    await page.goto("/login");
    const firstLogin = await login(page, email);
    expect(firstLogin.status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    expect(await readAccounts(page)).toEqual(ownerAccounts);
    const firstSession = (await context.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(firstSession?.value).toBeTruthy();

    const secondContext = await browser.newContext({
      baseURL: targetOrigin,
      ignoreHTTPSErrors: true,
    });
    const secondPage = await secondContext.newPage();
    await secondPage.goto("/login");
    const secondLogin = await login(secondPage, username);
    expect(secondLogin.status()).toBe(200);
    const secondSession = (await secondContext.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(secondSession?.value).toBeTruthy();
    expect(secondSession?.value).not.toBe(firstSession?.value);
    await secondContext.close();

    await page.goto("/settings");
    const passwordChange = await changePassword(page, changedPassword);
    expect(passwordChange.status()).toBe(204);
    expect(passwordChange.headers()["x-request-id"]).toBeTruthy();
    await expect(page).toHaveURL(/\/login$/);

    for (const staleSession of [firstSession, secondSession]) {
      const staleSessionContext = await requestFactory.newContext({
        baseURL: requestTarget.baseURL,
        ignoreHTTPSErrors: true,
        extraHTTPHeaders: {
          Host: requestTarget.host,
          Cookie: `${staleSession?.name}=${staleSession?.value}`,
        },
      });
      expect(
        (await staleSessionContext.get("/api/auth/session")).status(),
      ).toBe(401);
      await staleSessionContext.dispose();
    }

    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login$/);
    const oldPasswordLogin = await login(page, email);
    expect(oldPasswordLogin.status()).toBe(401);
    await expect(
      page.getByText("ไม่สามารถยืนยันตัวตนได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่"),
    ).toBeVisible();

    const changedPasswordLogin = await login(page, email, changedPassword);
    expect(changedPasswordLogin.status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    transactionListSession = { baseURL: targetOrigin, storageState: await page.context().storageState() };
    expect(foreignExpense).toBeDefined();
    foreignListSession = { baseURL: targetOrigin, storageState: foreignExpense!.storageState };
    foreignExpenseReferences = foreignExpense!.references;
  });

  test("verifies Income regression using the existing session", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto("/");
      await test.step("verifies Income UI and lost-response replay using the existing session", async () => {
        await verifyIncome(page, testInfo);
      });
      transactionListSession = { baseURL: new URL(page.url()).origin, storageState: await context.storageState() };
    } finally { await context.close(); }
  });

  test("verifies Expense regression using the existing session", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto("/");
      await test.step("verifies Expense UI, remembered selections and lost-response replay", async () => {
        await verifyExpense(page, testInfo);
      });
      transactionListSession = { baseURL: new URL(page.url()).origin, storageState: await context.storageState() };
    } finally { await context.close(); }
  });

  test("verifies ownership regression using the existing two sessions", async ({ browser }) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined(); expect(foreignListSession).toBeDefined(); expect(foreignExpenseReferences).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    const foreignContext = await browser.newContext({ ...foreignListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage(); const foreignPage = await foreignContext.newPage();
      await page.goto("/");
      await foreignPage.goto("/transactions/new?type=expense");
      await expect(foreignPage.getByRole("heading", { name: "เพิ่มรายจ่าย", exact: true })).toBeVisible();
      await verifyEstablishedAccountOwnership(page, foreignPage);
      await verifyExpenseIsolation(page, foreignPage, foreignExpenseReferences!);
      transactionListSession = { baseURL: new URL(page.url()).origin, storageState: await context.storageState() };
      foreignListSession = { baseURL: new URL(foreignPage.url()).origin, storageState: await foreignContext.storageState() };
    } finally { await context.close(); await foreignContext.close(); }
  });

  test("verifies recent history regression and responsive presentation using the existing session", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    expect(transactionListSession, "Reuse the identity created by the preceding Auth scenario").toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await verifyRecentTransactions(page, testInfo);
      await verifyRecentTransactionStressPresentation(page, testInfo);
    } finally { await context.close(); }
  });

  test("verifies FT-12 list URL history, paging, retry and responsive controls", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    expect(transactionListSession, "Reuse the identity created by the preceding Auth scenario").toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto("/transactions");
      await verifyTransactionList(page, testInfo);
    } finally { await context.close(); }
  });
  test("verifies FT-13 edit draft recovery, keyboard and responsive presentation", async ({ browser }, testInfo) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage(); await page.goto("/transactions");
      await verifyTransactionEdit(page, testInfo);
    } finally { await context.close(); }
  });
  test("verifies FT-13 full-stack edits, concurrent contexts, ownership and committed response recovery", async ({ browser }, info) => {
    test.skip(process.env.FT13_E2E_DATABASE_FIXTURES !== "1", "SQL fixtures require explicit local/CI opt-in and Compose project");
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined(); expect(foreignListSession).toBeDefined();
    const contexts = await Promise.all([browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true }), browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true }), browser.newContext({ ...foreignListSession!, ignoreHTTPSErrors: true })]);
    try {
      const [page, peer, foreignPage] = await Promise.all(contexts.map(context => context.newPage()));
      await Promise.all([page.goto("/transactions"), peer.goto("/transactions"), foreignPage.goto("/transactions")]);
      await verifyTransactionEditFullStack(page, peer, foreignPage, info);
    } finally { await Promise.all(contexts.map(context => context.close())); }
  });
  test("verifies Backend refactor decoding, persisted cookie expiry and safe route logs", async ({ browser }, info) => {
    test.skip(process.env.FT13_E2E_DATABASE_FIXTURES !== "1", "Backend validation requires explicit local Preview inspection opt-in");
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    const anonymous = await browser.newContext({ baseURL: transactionListSession!.baseURL, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage(); const anonymousPage = await anonymous.newPage();
      await page.goto("/transactions"); await anonymousPage.goto("/login");
      await verifyBackendRefactor(page, anonymousPage, info);
    } finally { await context.close(); await anonymous.close(); }
  });
  test("verifies lifecycle phases, duplicate events and Undo recovery", async ({ browser }, info) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto("/transactions");
      await verifyTransactionLifecycleState(page, info);
    } finally { await context.close(); }
  });
  test("verifies Delete, Undo, conflicts, recovery and automatic cleanup", async ({ browser }, info) => {
    test.skip(process.env.FT14_E2E_DATABASE_FIXTURES !== "1", "FT-14 requires explicit local Preview database fixture opt-in");
    test.setTimeout(180_000);
    expect(transactionListSession).toBeDefined(); expect(foreignListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    const foreignContext = await browser.newContext({ ...foreignListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage(), foreignPage = await foreignContext.newPage();
      await page.goto("/transactions"); await foreignPage.goto("/transactions");
      await verifyTransactionLifecycle(page, foreignPage, info);
    } finally { await context.close(); await foreignContext.close(); }
  });
  test("verifies FT-12 full-stack fixtures, both owners, snapshots and session reset", async ({ browser }) => {
    test.skip(process.env.FT12_E2E_DATABASE_FIXTURES !== "1", "SQL fixtures require explicit local/CI opt-in and Compose project");
    test.setTimeout(180_000);
    expect(transactionListSession).toBeDefined(); expect(foreignListSession).toBeDefined();
    const context = await browser.newContext({ ...transactionListSession!, ignoreHTTPSErrors: true });
    const foreignContext = await browser.newContext({ ...foreignListSession!, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage(); const foreignPage = await foreignContext.newPage();
      await page.goto("/transactions"); await foreignPage.goto("/transactions");
      await verifyTransactionListFullStack(page, foreignPage);
    } finally { await context.close(); await foreignContext.close(); }
  });
  test("resets lifecycle after all shared-session scenarios", async ({ browser }, info) => {
    test.setTimeout(120_000);
    expect(transactionListSession).toBeDefined();
    const context = await browser.newContext({ baseURL: transactionListSession!.baseURL, ignoreHTTPSErrors: true });
    try {
      const page = await context.newPage();
      await page.goto("/login");
      expect((await login(page, `e2e_${suffix}`, changedPassword)).status()).toBe(200);
      await expect(page).toHaveURL(/\/$/);
      await page.goto("/transactions");
      await verifyLifecycleSessionReset(page, info);
    } finally { await context.close(); }
  });
});

test.describe("disabled public Sign Up", () => {
  test.skip(
    signUpMode !== "disabled",
    "disabled Sign Up scenario is not selected",
  );

  test("shows the disabled state before a form", async ({ page }, info) => {
    await page.goto("/sign-up");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "ขณะนี้ปิดรับสมัครบัญชีใหม่" }),
    ).toBeVisible();
    await expect(page.getByLabel("ชื่อผู้ใช้")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "ไปหน้าเข้าสู่ระบบ" }),
    ).toBeVisible();
    for (const viewport of authViewports) {
      await page.setViewportSize(viewport);
      for (const theme of ["light", "dark"] as const) {
        await page.getByRole("button", { name: theme === "light" ? "ใช้ธีมสว่าง" : "ใช้ธีมมืด", exact: true }).click();
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
        await expect(page.getByLabel("ชื่อผู้ใช้")).toHaveCount(0);
        await page.screenshot({ path: info.outputPath(`auth-signup-disabled-${theme}-${viewport.width}x${viewport.height}.png`), fullPage: true });
      }
    }
    const rejection = await page.evaluate(async body => {
      const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
      const { token } = await csrfResponse.json();
      const response = await fetch("/api/auth/sign-up", {
        method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body: JSON.stringify(body),
      });
      return { status: response.status, code: (await response.json()).code };
    }, { username: `disabled_${suffix}`, email: `disabled-${suffix}@example.com`, password });
    expect(rejection).toEqual({ status: 403, code: "SIGNUP_DISABLED" });
    for (const body of ["null", "{}" + " ".repeat(16 * 1024)]) {
      const guarded = await page.evaluate(async body => {
        const { token } = await (await fetch("/api/auth/csrf", { cache: "no-store" })).json();
        const response = await fetch("/api/auth/sign-up", {
          method: "POST", headers: { "Content-Type": "application/json", "X-CSRF-Token": token }, body,
        });
        return { status: response.status, code: (await response.json()).code };
      }, body);
      expect(guarded).toEqual({ status: 403, code: "SIGNUP_DISABLED" });
    }
    await page.getByRole("link", { name: "ไปหน้าเข้าสู่ระบบ" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByLabel("รหัสผ่าน", { exact: true })).toHaveAttribute("type", "password");
  });
});
