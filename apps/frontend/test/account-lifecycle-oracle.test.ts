import { it } from "vitest";
import { verifyOracleControls } from "@/test/e2e/account-lifecycle-oracle";

it("rejects wrong money, swapped account assignments with the same total, and missing observations", () => {
  verifyOracleControls();
});
