import type { TransactionPageResponse, TransactionFilterOptionsResponse } from "@/lib/api/generated/ledger";
import type { PresentedAPIError } from "@/lib/api/error-presenter";

export type TransactionListInitial = {
  query: string;
  page?: TransactionPageResponse;
  options?: TransactionFilterOptionsResponse;
  failure?: PresentedAPIError;
};
type LoadingTransactionList = { kind: "loading" };

type ReadyTransactionList = { kind: "ready"; page: TransactionPageResponse; options: TransactionFilterOptionsResponse };

type FailedTransactionList = { kind: "error"; failure: PresentedAPIError };

export type TransactionListState =
  | LoadingTransactionList
  | ReadyTransactionList
  | FailedTransactionList;

export function invalidTransactionQuery(fields: string[]): PresentedAPIError {
  return { category: "validation", message: "ตัวกรองใน URL ไม่ถูกต้อง กรุณาตรวจสอบหรือล้างตัวกรอง", retryable: false,
    fieldErrors: Object.fromEntries(fields.map((field) => [field, ["invalid"]])) };
}
