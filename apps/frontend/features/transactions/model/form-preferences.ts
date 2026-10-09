import type { AccountSummaryResponse, IncomeCategoryResponse, TransactionFormPreferencesResponse } from "@/lib/api/generated/ledger";

type FormOptionsInput = {
  accounts: AccountSummaryResponse[]; categories: IncomeCategoryResponse[]; preferences?: TransactionFormPreferencesResponse;
};

export function prepareFormOptions({ accounts, categories, preferences }: FormOptionsInput) {
  const order = new Map(preferences?.categoryIds.map((id, index) => [id, index]));
  return {
    accounts,
    categories: [...categories].sort((a, b) => (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id) ?? Number.MAX_SAFE_INTEGER)),
    lastAccountId: accounts.some(({ id }) => id === preferences?.lastAccountId) ? preferences!.lastAccountId! : "",
  };
}
