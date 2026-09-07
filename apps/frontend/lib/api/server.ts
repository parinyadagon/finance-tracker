import "server-only";

import { readSystemHealth } from "./health";

const DEFAULT_DEV_API_URL = "http://127.0.0.1:8080";

function internalAPIURL(): string {
  const configured = process.env.API_INTERNAL_URL ?? DEFAULT_DEV_API_URL;

  try {
    const url = new URL(configured);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.pathname !== "/" && url.pathname !== "") ||
      url.search ||
      url.hash
    ) {
      throw new Error();
    }
    return url.origin;
  } catch {
    // Keep configuration values out of logs and rendered error details.
    return "invalid://api-origin";
  }
}

export function readServerSystemHealth() {
  return readSystemHealth(internalAPIURL());
}
