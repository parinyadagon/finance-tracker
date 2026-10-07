import { expect, it, vi } from "vitest";
import { invalidateTransactionViews } from "./revalidate";
const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath }));
it("invalidates list, create/recent, accounts and the implemented Dashboard after a confirmed edit", async () => {
  await invalidateTransactionViews();
  expect(revalidatePath.mock.calls).toEqual([["/transactions"], ["/transactions/new"], ["/settings/accounts"], ["/"], ["/transactions/[id]/edit", "page"]]);
});
