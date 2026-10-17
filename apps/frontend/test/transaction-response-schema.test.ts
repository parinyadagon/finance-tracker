// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as contract from "@/features/transactions/api/contract";
import { isDeleteResponse, isUndoToken } from "@/features/transactions/api/lifecycle";
import { isTransactionDetail } from "@/lib/api/transaction";
import * as originalContract from "@/test/fixtures/transaction-responses-baseline";
import * as originalDelete from "@/test/fixtures/transaction-delete-baseline";
import { detail } from "@/tools/schema-pilot-fixtures.mjs";
import { directCases, jsonCases, summary } from "@/tools/transaction-response-fixtures.mjs";

type Guard = (value: unknown) => boolean;
type ObjectState = {
  value: object;
  prototype: unknown;
  descriptors: PropertyDescriptorMap;
  extensible: boolean;
};

const guards: Record<string, Guard> = { ...contract, isDeleteResponse, isUndoToken };
const originals: Record<string, Guard> = { ...originalContract, ...originalDelete };

function graphState(root: unknown): ObjectState[] {
  const seen = new WeakSet<object>();
  const result: ObjectState[] = [];
  function visit(value: unknown) {
    if (value === null || typeof value !== "object" && typeof value !== "function" || seen.has(value)) return;
    seen.add(value);
    const prototype: unknown = Object.getPrototypeOf(value);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    result.push({ value, prototype, descriptors, extensible: Object.isExtensible(value) });
    for (const key of Reflect.ownKeys(descriptors)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) visit(descriptor.value);
    }
    if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== Function.prototype) visit(prototype);
  }
  visit(root);
  return result;
}

function expectUnchanged(states: ObjectState[]) {
  for (const { value, prototype, descriptors, extensible } of states) {
    expect(Object.getOwnPropertyDescriptors(value)).toEqual(descriptors);
    expect(Object.getPrototypeOf(value)).toBe(prototype);
    expect(Object.isExtensible(value)).toBe(extensible);
  }
}

function gitBlob(path: string) {
  const bytes = Buffer.from(readFileSync(resolve(path), "utf8").replaceAll("\r\n", "\n"));
  return createHash("sha1").update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest("hex");
}

describe("transaction response compatibility with original guards", () => {
  it("pins the original contract Git blob from 2b1e3e6 after LF normalization", () => {
    expect(gitBlob("test/fixtures/transaction-responses-baseline.ts")).toBe("225c23e3ac45e506cf9cbdb67bf38c7f8d9c8cf2");
  });

  it("pins Delete guards extracted from lifecycle blob 8d1d8c248db720dce0b90c1eb988310b1f97a1d8", () => {
    expect(gitBlob("test/fixtures/transaction-delete-baseline.ts")).toBe("2592e808653807321f01f2e723bc15d743139ae7");
  });

  it.each([...jsonCases, ...directCases()])("$guard preserves original acceptance and input for $name", ({ guard, value, accepted }) => {
    const before = graphState(value);
    expect(originals[guard](value)).toBe(accepted);
    expectUnchanged(before);
    expect(guards[guard](value)).toBe(accepted);
    expectUnchanged(before);
  });

  it.each([...jsonCases, ...directCases()].filter(({ guard }) => guard === "isIncomeResponse" || guard === "isIncomeCategoryList"))("Expense preserves the shared legacy policy for $guard $name", ({ guard, value, accepted }) => {
    const before = graphState(value);
    const expense = guard === "isIncomeResponse" ? contract.isExpenseResponse : contract.isExpenseCategoryList;
    expect(originals[guard](value)).toBe(accepted);
    expect(expense(value)).toBe(accepted);
    expectUnchanged(before);
  });

  it("keeps Summary acceptance independent from Detail constraints", () => {
    for (const changes of [
      { id: "opaque-id" },
      { destinationAccountId: "opaque-account" },
      { version: Number.MAX_SAFE_INTEGER },
      { amountMinor: "-1" },
      { amountMinor: "0000000000000001" },
      { amountMinor: "999999999999999999999999999999999" },
      { sourceAccountId: detail.destinationAccountId },
    ]) {
      const value = { ...detail, ...changes };
      expect(originalContract.isRecentTransactionList([value])).toBe(true);
      expect(contract.isRecentTransactionList([value])).toBe(true);
      expect(isTransactionDetail(value)).toBe(false);
    }
  });

  it("retains exact page total, amount strings and additional nested fields", () => {
    const value = {
      items: [{ ...summary, amountMinor: "-000999999999999999999999999999999", privateField: { untouched: true } }],
      total: "9007199254740993", page: 1, pageSize: 1, hasNextPage: true,
      privateField: { nested: ["retain"] },
    };
    const before = structuredClone(value);
    expect(contract.isTransactionPage(value)).toBe(true);
    expect(value).toEqual(before);
  });
});
