import { isTransactionID } from "@/lib/api/transaction";
type Account = { id: string };
export function reconciliationSelection(value: string | string[] | undefined, accounts: readonly Account[]) {
  const account = typeof value === "string" && isTransactionID(value) ? accounts.find((item) => item.id.toLowerCase() === value.toLowerCase()) : undefined;
  return { accountId: account?.id ?? "", invalidSelection: account === undefined };
}
