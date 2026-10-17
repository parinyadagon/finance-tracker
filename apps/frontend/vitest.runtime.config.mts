import { mergeConfig } from "vitest/config";
import config from "./vitest.config.mjs";

export default mergeConfig(
  config,
  process.env.FINANCE_CI_RESOURCE_MODE === "desktop"
    ? { test: { maxWorkers: 2 } }
    : {},
);
