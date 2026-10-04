import type { TransactionListParameters } from "@/lib/api/generated/ledger";
import { z } from "zod";
import { parseDateValue } from "@/components/ui/date-value";

export const transactionQueryFields = ["search", "from", "to", "type", "accountId", "categoryId", "sort", "page", "pageSize"] as const satisfies readonly (keyof TransactionListParameters)[];
export type TransactionQueryField = typeof transactionQueryFields[number];
export type TransactionControlValues = Record<TransactionQueryField, string>;

const defaults: Partial<TransactionControlValues> = { sort: "newest", page: "1", pageSize: "20" };
const optionalDate = z.string().refine((value) => value === "" || Boolean(parseDateValue(value)));
const optionalUUID = z.string().refine((value) => value === "" || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value));
const integer = (max: number) => z.string().regex(/^\d+$/).refine((value) => Number(value) > 0 && Number(value) <= max);
const schema = z.object({
  search: z.string().refine((value) => [...value.normalize("NFC")].length <= 500 && !value.includes("\0")),
  from: optionalDate, to: optionalDate,
  type: z.enum(["", "income", "expense", "transfer", "adjustment"]),
  accountId: optionalUUID, categoryId: optionalUUID,
  sort: z.enum(["", "newest", "oldest", "amount-desc", "amount-asc"]),
  page: integer(2147483647), pageSize: integer(100),
}).refine((values) => !values.from || !values.to || values.from <= values.to, { path: ["to"] });

export function transactionQueryKey(params: URLSearchParams): string {
  const ordered = new URLSearchParams(params);
  ordered.sort();
  return ordered.toString();
}

export function queryFromSearchParams(values: Record<string, string | string[] | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, item);
  }
  return transactionQueryKey(params);
}

export function parseTransactionQuery(params: URLSearchParams) {
  const values = Object.fromEntries(transactionQueryFields.map((field) => [field, params.get(field) ?? defaults[field] ?? ""])) as TransactionControlValues;
  for (const field of ["accountId", "categoryId"] as const) {
    if (optionalUUID.safeParse(values[field]).success) values[field] = values[field].toLowerCase();
  }
  const invalidFields = new Set<string>();
  for (const key of params.keys()) {
    if (!transactionQueryFields.includes(key as TransactionQueryField)) invalidFields.add("query");
    else if (params.getAll(key).length > 1) invalidFields.add(key);
  }
  const result = schema.safeParse(values);
  if (!result.success) for (const issue of result.error.issues) invalidFields.add(String(issue.path[0] ?? "query"));
  const normalized = new URLSearchParams(params);
  for (const field of ["accountId", "categoryId"] as const) if (normalized.has(field)) normalized.set(field, values[field].toLowerCase());
  if (normalized.has("search")) normalized.set("search", values.search.normalize("NFC"));
  return { values, valid: invalidFields.size === 0, query: transactionQueryKey(normalized), invalidFields: [...invalidFields] };
}

export function transactionFilterQuery(values: TransactionControlValues): string {
  const params = new URLSearchParams();
  for (const field of transactionQueryFields) {
    if (field === "page" || values[field] === "" || (field === "sort" && values[field] === "newest") || (field === "pageSize" && values[field] === "20")) continue;
    params.set(field, values[field]);
  }
  return transactionQueryKey(params);
}

export function transactionPageQuery(params: URLSearchParams, page: number): string {
  const next = new URLSearchParams(params);
  next.set("page", String(page));
  if (page === 1) next.delete("page");
  return transactionQueryKey(next);
}
