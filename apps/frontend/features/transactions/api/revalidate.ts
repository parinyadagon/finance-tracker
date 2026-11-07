"use server";

import { revalidatePath } from "next/cache";

// Reads are no-store; invalidate RSC/Router snapshots after a confirmed mutation.
export async function invalidateTransactionViews() {
  for (const path of ["/transactions", "/transactions/new", "/settings/accounts", "/settings/categories", "/reconciliation", "/"]) revalidatePath(path);
  revalidatePath("/transactions/[id]/edit", "page");
}
