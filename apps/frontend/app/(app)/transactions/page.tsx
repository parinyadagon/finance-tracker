import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";
import { classifyProtectedSessionFailure } from "@/features/auth/server";
import {
  TransactionListContent, readTransactionPage, readTransactionFilterOptions,
  queryFromSearchParams, parseTransactionQuery, invalidTransactionQuery,
  type TransactionListInitial,
} from "@/features/transactions/server";

export default async function TransactionsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = queryFromSearchParams(await searchParams);
  const parsed = parseTransactionQuery(new URLSearchParams(query));
  const initial: TransactionListInitial = { query };
  if (!parsed.valid) initial.failure = invalidTransactionQuery(parsed.invalidFields);
  else {
    try {
      [initial.page, initial.options] = await Promise.all([readTransactionPage(parsed.query), readTransactionFilterOptions()]);
    } catch (error) {
      const failure = classifyProtectedSessionFailure(error);
      if (failure.kind === "redirect-login") redirect("/login");
      if (!isAPIError(error)) throw error;
      initial.failure = presentAPIError(error);
    }
  }
  // A new RSC read (reload/refresh) must replace browser state even at the same URL.
  return <TransactionListContent key={randomUUID()} initial={initial} />;
}
