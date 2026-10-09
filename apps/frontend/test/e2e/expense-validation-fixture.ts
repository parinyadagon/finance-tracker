import { expect, test, type Page } from "@playwright/test";

import type {
  AccountSummaryResponse,
  CreateExpenseRequest,
  ExpenseCategoryResponse,
  ExpenseResponse,
  TransactionSummaryResponse,
} from "@/lib/api/generated/ledger";

export async function readExpenseState(page: Page) {
  return page.evaluate(async () => {
    async function read(path: string) {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) throw new Error(`${path} read failed: ${response.status}`);
      return response.json();
    }
    return {
      accounts: await read("/api/accounts") as AccountSummaryResponse[],
      categories: await read("/api/categories/expense") as ExpenseCategoryResponse[],
      recent: await read("/api/transactions/recent") as TransactionSummaryResponse[],
    };
  });
}

type CSRFTokenResponse = { token: string };

export async function postExpense(page: Page, body: CreateExpenseRequest, key: string) {
  return page.evaluate(async ({ body, key }) => {
    const csrfResponse = await fetch("/api/auth/csrf", { cache: "no-store" });
    if (!csrfResponse.ok) throw new Error(`CSRF bootstrap failed: ${csrfResponse.status}`);
    const csrf = await csrfResponse.json() as CSRFTokenResponse;
    const response = await fetch("/api/transactions/expense", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": csrf.token,
        "Idempotency-Key": key,
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, payload: await response.json() };
  }, { body, key });
}

// Use the second user already created by the Auth rate-limit scenario.
// Account ownership checks have completed this user's Onboarding.
export async function prepareForeignExpense(page: Page) {
  const before = await readExpenseState(page);
  expect(before.accounts).toHaveLength(1);
  expect(before.categories.length).toBeGreaterThan(0);
  const body: CreateExpenseRequest = {
    sourceAccountId: before.accounts[0].id,
    categoryId: before.categories[0].id,
    amountMinor: "1",
    note: "รายการเฉพาะผู้ใช้อื่นสำหรับตรวจ isolation",
    occurredAt: new Date().toISOString(),
  };
  const response = await postExpense(page, body, `foreign-expense-${Date.now()}`);
  expect(response.status).toBe(201);
  const transaction = response.payload as ExpenseResponse;
  const saved = await readExpenseState(page);
  expect(saved.recent.map(({ id }) => id)).toEqual([transaction.id]);
  expect(saved.accounts[0]).toMatchObject({ balanceMinor: "49", hasBeenUsed: true });
  return { body, transaction };
}

export async function verifyExpenseIsolation(
  page: Page,
  foreignPage: Page,
  foreign: Awaited<ReturnType<typeof prepareForeignExpense>>,
) {
  await test.step("isolates Expense reads and rejects foreign references without changing either owner", async () => {
    const ownerBefore = await readExpenseState(page);
    const foreignBefore = await readExpenseState(foreignPage);
    expect(ownerBefore.accounts.map(({ id }) => id)).not.toContain(foreign.body.sourceAccountId);
    expect(ownerBefore.categories.map(({ id }) => id)).not.toContain(foreign.body.categoryId);
    expect(ownerBefore.recent.map(({ id }) => id)).not.toContain(foreign.transaction.id);
    expect(foreignBefore.accounts.map(({ id }) => id)).toEqual([foreign.body.sourceAccountId]);
    expect(foreignBefore.recent.map(({ id }) => id)).toEqual([foreign.transaction.id]);
    const own = ownerBefore.recent.find(({ type }) => type === "expense")!;
    expect(own).toBeDefined();
    expect(foreignBefore.categories.map(({ id }) => id)).not.toContain(own.categoryId);
    const ownBody: CreateExpenseRequest = {
      sourceAccountId: own.sourceAccountId!, categoryId: own.categoryId!,
      amountMinor: "1", occurredAt: new Date().toISOString(),
    };
    const missingId = "00000000-0000-0000-0000-000000000000";
    for (const [device, body] of [[page, ownBody], [foreignPage, foreign.body]] as const) {
      const other = device === page ? foreign.body : ownBody;
      for (const field of ["sourceAccountId", "categoryId"] as const) {
        const missing = await postExpense(device, { ...body, [field]: missingId }, `missing-${crypto.randomUUID()}`);
        const crossOwner = await postExpense(device, { ...body, [field]: other[field] }, `foreign-${crypto.randomUUID()}`);
        for (const response of [missing, crossOwner]) {
          expect(response).toMatchObject({
            status: 422, payload: { code: "VALIDATION_ERROR", fieldErrors: { [field]: ["invalid"] } },
          });
          // Nonexistent and foreign IDs must have the same public error shape.
          expect(response.payload).not.toHaveProperty("currentAccount");
          expect(response.payload).not.toHaveProperty("ownerId");
        }
        expect(crossOwner.payload.code).toBe(missing.payload.code);
        expect(crossOwner.payload.message).toBe(missing.payload.message);
        expect(crossOwner.payload.fieldErrors).toEqual(missing.payload.fieldErrors);
      }
    }
    await page.reload();
    await foreignPage.reload();
    expect(await readExpenseState(page)).toEqual(ownerBefore);
    expect(await readExpenseState(foreignPage)).toEqual(foreignBefore);
  });
}
