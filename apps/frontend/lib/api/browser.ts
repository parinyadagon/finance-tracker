"use client";

import type { CSRFResponse } from "@/lib/api/generated/platform";

import { APIError, isAPIError, readAPIError } from "./error";
import { readSystemHealth } from "./health";
import { readSuccessJSON } from "./json";

type Fetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

type BrowserTransportDependencies = {
  fetch: Fetch;
  replace: (path: string) => void;
  onSessionReset?: () => void;
};

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type SessionMode = "public" | "required";

export type BrowserJSONRequest<T> = {
  method: Method;
  session: SessionMode;
  body?: unknown;
  signal?: AbortSignal;
  idempotencyKey?: string;
  validate: (value: unknown) => value is T;
};

export type BrowserVoidRequest = {
  method: Method;
  session: SessionMode;
  body?: unknown;
  signal?: AbortSignal;
};

type IdempotencyOptions = { idempotencyKey?: string };

type BrowserRequest = BrowserVoidRequest & IdempotencyOptions;

const unsafeMethods = new Set<Method>(["POST", "PUT", "PATCH", "DELETE"]);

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

function isCSRFResponse(value: unknown): value is CSRFResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "token" in value &&
    typeof value.token === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value.token)
  );
}

export function createBrowserTransport({
  fetch: fetchBoundary,
  replace,
  onSessionReset,
}: BrowserTransportDependencies) {
  let csrfToken: string | undefined;
  let pendingCSRF: Promise<string> | undefined;
  let csrfGeneration = 0;

  function clearCSRFState() {
    csrfGeneration += 1;
    csrfToken = undefined;
    pendingCSRF = undefined;
  }
  function clearSessionState() {
    clearCSRFState();
    onSessionReset?.();
  }

  async function perform(
    path: string,
    request: BrowserRequest,
    token?: string,
  ): Promise<Response> {
    if (!isAPIPath(path)) {
      throw APIError.network();
    }
    if (request.method === "GET" && request.body !== undefined) {
      throw APIError.network();
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    let body: string | undefined;
    if (request.body !== undefined) {
      headers["Content-Type"] = "application/json";
      try {
        body = JSON.stringify(request.body);
      } catch {
        throw APIError.network();
      }
    }
    if (token) {
      headers["X-CSRF-Token"] = token;
    }
    if (request.idempotencyKey !== undefined) {
      headers["Idempotency-Key"] = request.idempotencyKey;
    }

    let response: Response;
    try {
      response = await fetchBoundary(path, {
        method: request.method,
        headers,
        body,
        cache: "no-store",
        credentials: "same-origin",
        signal: request.signal,
      });
    } catch (error) {
      if (isAPIError(error)) {
        throw error;
      }
      throw APIError.network();
    }

    if (!response.ok) {
      const error = await readAPIError(response);
      if (error.kind === "http" && error.code === "CSRF_INVALID") {
        clearCSRFState();
      }
      if (
        response.status === 401 &&
        request.session === "required"
      ) {
        clearSessionState();
        replace("/login");
      }
      throw error;
    }

    return response;
  }

  async function bootstrapCSRF(): Promise<string> {
    if (csrfToken) {
      return csrfToken;
    }
    if (pendingCSRF) {
      return pendingCSRF;
    }

    const generation = csrfGeneration;
    const bootstrap = requestJSON("/api/auth/csrf", {
      method: "GET",
      session: "public",
      validate: isCSRFResponse,
    })
      .then((response) => {
        if (generation !== csrfGeneration) {
          throw APIError.network();
        }
        csrfToken = response.token;
        return response.token;
      })
      .finally(() => {
        if (pendingCSRF === bootstrap) {
          pendingCSRF = undefined;
        }
      });
    pendingCSRF = bootstrap;
    return bootstrap;
  }

  async function requestJSON<T>(
    path: string,
    request: BrowserJSONRequest<T>,
  ): Promise<T> {
    const generation = csrfGeneration;
    const token = unsafeMethods.has(request.method)
      ? await bootstrapCSRF()
      : undefined;
    if (generation !== csrfGeneration) {
      throw APIError.network();
    }
    const response = await perform(path, request, token);
    return readSuccessJSON(response, request.validate);
  }

  async function requestVoid(
    path: string,
    request: BrowserVoidRequest,
  ): Promise<void> {
    const generation = csrfGeneration;
    const token = unsafeMethods.has(request.method)
      ? await bootstrapCSRF()
      : undefined;
    if (generation !== csrfGeneration) {
      throw APIError.network();
    }
    const response = await perform(path, request, token);
    if (response.status !== 204) {
      throw APIError.protocol(response.status);
    }
  }

  return { requestJSON, requestVoid, clearSessionState };
}

let defaultTransport: ReturnType<typeof createBrowserTransport> | undefined;
const sessionResetListeners = new Set<() => void>();

export function subscribeBrowserSessionReset(listener: () => void) {
  sessionResetListeners.add(listener);
  return () => { sessionResetListeners.delete(listener); };
}

function notifySessionReset() {
  for (const listener of sessionResetListeners) {
    try { listener(); }
    catch { /* User-state observers must not prevent the authentication redirect. */ }
  }
}

function browserTransport() {
  defaultTransport ??= createBrowserTransport({
    fetch: globalThis.fetch.bind(globalThis),
    replace: (path) => window.location.replace(path),
    onSessionReset: notifySessionReset,
  });
  return defaultTransport;
}

export function requestBrowserJSON<T>(
  path: string,
  request: BrowserJSONRequest<T>,
) {
  return browserTransport().requestJSON(path, request);
}

export function requestBrowserVoid(
  path: string,
  request: BrowserVoidRequest,
) {
  return browserTransport().requestVoid(path, request);
}

export function clearBrowserSessionState() {
  browserTransport().clearSessionState();
}

export function readBrowserSystemHealth() {
  return readSystemHealth();
}
