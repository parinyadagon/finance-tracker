import { openFT12Database } from "./transaction-list-database-fixture";

// FT-14 explicitly opts into its own project; never infer a SQL target from the
// shell's COMPOSE_PROJECT_NAME or an unrelated feature's opt-in.
export function openFT14Database(origin: string, env: Record<string, string | undefined> = process.env, run?: Parameters<typeof openFT12Database>[2]) {
  if (env.FT14_E2E_DATABASE_FIXTURES !== "1" || !env.FT14_E2E_COMPOSE_PROJECT) throw new Error("FT-14 requires explicit fixture opt-in and project");
  return openFT12Database(origin, { FT12_E2E_DATABASE_FIXTURES: "1", FT12_E2E_COMPOSE_PROJECT: env.FT14_E2E_COMPOSE_PROJECT }, run);
}
