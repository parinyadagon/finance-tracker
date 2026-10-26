import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { createTransactionIntent } from "@/features/transactions/model/transaction-intent";
import { ReconciliationProvider, useReconciliation } from "@/features/transactions/reconciliation/operation";

type Payload = { amountMinor: string };
type Draft = { amount: string };
type Option = { id: string; name: string };
type Options = { accounts: Option[] };
type Props = { children: ReactNode };
const originalOptions = [{ id: "original", name: "บัญชีเดิมก่อน Archive" }, { id: "other", name: "บัญชีอื่น" }];
const income = createTransactionIntent<Payload, Draft, Options>();

it("retains the complete original income option set when fresh options arrive before explicit retry", async () => {
  const create = vi.fn().mockRejectedValue(APIError.network());
  const { result } = renderHook(income.useIntent, { wrapper: income.Provider });
  await act(async () => { await result.current.start({ payload: { amountMinor: "100" }, draft: { amount: "1.00" }, options: { accounts: originalOptions } }, create); });
  await act(async () => { await result.current.start({ payload: { amountMinor: "200" }, draft: { amount: "2.00" }, options: { accounts: [{ id: "other", name: "ชื่อใหม่" }] } }, create); });
  expect(create).toHaveBeenCalledOnce();
  expect(result.current.state).toMatchObject({ phase: "unresolved", intent: { options: { accounts: originalOptions } } });
  if (result.current.state.phase !== "unresolved") throw new Error("expected retained income");
  expect(result.current.state.intent.options.accounts).toEqual(originalOptions);
  await act(async () => { await result.current.retry(create); });
  expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  expect(result.current.state).toMatchObject({ intent: { options: { accounts: originalOptions } } });
});

it("retains all reconciliation option IDs and labels across a rejected replacement and same-intent retry", async () => {
  const create = vi.fn().mockRejectedValue(APIError.network());
  const Wrapper = ({ children }: Props) => <ReconciliationProvider create={create}>{children}</ReconciliationProvider>;
  const { result } = renderHook(useReconciliation, { wrapper: Wrapper });
  const submission = { accountId: "original", command: { actualBalanceMinor: "100", occurredAt: "2026-10-26T00:00:00Z", reason: "ตรวจนับ" }, rawDraft: { accountId: "original", actualBalance: "1.00", occurredAt: "2026-10-26T07:00:00", reason: "ตรวจนับ" }, options: originalOptions };
  await act(async () => { await result.current.submit(submission); });
  await act(async () => { await result.current.submit({ ...submission, options: [{ id: "other", name: "ชื่อใหม่" }] }); });
  expect(create).toHaveBeenCalledOnce();
  expect(result.current.state).toMatchObject({ kind: "unresolved", submitted: { options: originalOptions } });
  if (result.current.state.kind !== "unresolved") throw new Error("expected retained reconciliation");
  expect(result.current.state.submitted.options).toEqual(originalOptions);
  await act(async () => { await result.current.retry(); });
  expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  expect(result.current.state).toMatchObject({ submitted: { options: originalOptions } });
});
