import "server-only";

import { cookies } from "next/headers";

import { APIError, isAPIError, readAPIError } from "./error";
import { readSystemHealth } from "./health";
import { readSuccessJSON } from "./json";

const DEFAULT_DEV_API_URL = "http://127.0.0.1:8080";

function validatedInternalAPIURL(configured: string): string | undefined {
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
      return undefined;
    }
    return url.origin;
  } catch {
    return undefined;
  }
}

type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

type CookieStore = {
  get(name: string): { value: string } | undefined;
};

type ServerTransportDependencies = {
  fetch: Fetch;
  internalURL: string;
  readCookies: () => Promise<CookieStore>;
};

export type ServerJSONRequest<T> = {
  signal?: AbortSignal;
  validate: (value: unknown) => value is T;
};

function isAPIPath(path: string): boolean {
  try {
    const parsed = new URL(path, "http://transport.invalid");
    return (
      path.startsWith("/api/") &&
      !parsed.hash &&
      parsed.origin === "http://transport.invalid" &&
      parsed.pathname.startsWith("/api/")
    );
  } catch {
    return false;
  }
}

function selectedSessionCookie(store: CookieStore): string | undefined {
  const secure = store.get("__Host-finance_session")?.value;
  if (secure) {
    return `__Host-finance_session=${secure}`;
  }

  const development = store.get("finance_session")?.value;
  return development ? `finance_session=${development}` : undefined;
}

export function createServerTransport({
  fetch: fetchBoundary,
  internalURL,
  readCookies,
}: ServerTransportDependencies) {
  async function requestJSON<T>(
    path: string,
    request: ServerJSONRequest<T>,
  ): Promise<T> {
    const origin = validatedInternalAPIURL(internalURL);
    if (!origin || !isAPIPath(path)) {
      throw APIError.network();
    }

    let cookie: string | undefined;
    try {
      cookie = selectedSessionCookie(await readCookies());
    } catch {
      throw APIError.network();
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (cookie) {
      headers.Cookie = cookie;
    }

    let response: Response;
    try {
      response = await fetchBoundary(new URL(path, `${origin}/`), {
        method: "GET",
        headers,
        cache: "no-store",
        signal: request.signal,
      });
    } catch (error) {
      if (isAPIError(error)) {
        throw error;
      }
      throw APIError.network();
    }

    if (!response.ok) {
      throw await readAPIError(response);
    }
    return readSuccessJSON(response, request.validate);
  }

  return { requestJSON };
}

export type ServerTransport = ReturnType<typeof createServerTransport>;

let defaultTransport: ServerTransport | undefined;

function serverTransport(): ServerTransport {
  defaultTransport ??= createServerTransport({
    fetch: globalThis.fetch.bind(globalThis),
    internalURL: process.env.API_INTERNAL_URL ?? DEFAULT_DEV_API_URL,
    readCookies: cookies,
  });
  return defaultTransport;
}

export function requestServerJSON<T>(
  path: string,
  request: ServerJSONRequest<T>,
) {
  return serverTransport().requestJSON(path, request);
}

export function readServerSystemHealth() {
  const configured = process.env.API_INTERNAL_URL ?? DEFAULT_DEV_API_URL;
  const origin = validatedInternalAPIURL(configured);
  return origin
    ? readSystemHealth(origin)
    : Promise.resolve({
        api: { state: "unavailable" as const },
        database: { state: "unknown" as const },
        checkedAt: new Date().toISOString(),
      });
}
