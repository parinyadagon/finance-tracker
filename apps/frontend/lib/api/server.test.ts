import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { readCurrentSession } from "@/features/auth/api/server";
import { server } from "@/test/mocks/server";

import { createServerTransport } from "./server";

const origin = "http://backend.internal";
const rejectPayload = (value: unknown): value is never => {
  void value;
  return false;
};

type CookieValues = Record<string, string>;

function cookieStore(values: CookieValues) {
  return {
    get(name: string) {
      const value = values[name];
      return value === undefined ? undefined : { name, value };
    },
  };
}

function transport(values: CookieValues = {}, internalURL = origin) {
  return createServerTransport({
    fetch: globalThis.fetch,
    internalURL,
    readCookies: async () => cookieStore(values),
  });
}

function backendError(status: number, code: string, requestId = "request-1") {
  return HttpResponse.json(
    { code, message: "raw database failure", fieldErrors: {}, requestId },
    { status, headers: { "X-Request-ID": requestId } },
  );
}

describe("server transport", () => {
  it("uses the internal URL, no-store and only the secure session cookie", async () => {
    server.use(
      http.get(`${origin}/api/example`, ({ request }) => {
        expect(request.cache).toBe("no-store");
        expect(request.headers.get("Cookie")).toBe(
          "__Host-finance_session=secure-token",
        );
        expect(request.headers.get("X-Forwarded-Proto")).toBe("https");
        expect(request.headers.get("X-CSRF-Token")).toBeNull();
        expect(request.headers.get("X-Other")).toBeNull();
        return HttpResponse.json({ ok: true });
      }),
    );

    await expect(
      transport({
        "__Host-finance_session": "secure-token",
        finance_session: "dev-token",
        "__Host-finance_csrf": "csrf-secret",
        unrelated: "do-not-forward",
      }).requestJSON("/api/example", {
        validate: (value): value is { ok: boolean } =>
          typeof value === "object" && value !== null && "ok" in value,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("falls back to the development session cookie", async () => {
    server.use(
      http.get(`${origin}/api/example`, ({ request }) => {
        expect(request.headers.get("Cookie")).toBe(
          "finance_session=dev-token",
        );
        expect(request.headers.get("X-Forwarded-Proto")).toBeNull();
        return HttpResponse.json({ ok: true });
      }),
    );

    await transport({ finance_session: "dev-token" }).requestJSON(
      "/api/example",
      {
        validate: (value): value is { ok: boolean } =>
          typeof value === "object" && value !== null,
      },
    );
  });

  it.each([
    [401, "UNAUTHENTICATED"],
    [503, "INTERNAL_ERROR"],
  ])("returns a typed HTTP error for status %i", async (status, code) => {
    server.use(
      http.get(`${origin}/api/example`, () => backendError(status, code)),
    );

    await expect(
      transport().requestJSON("/api/example", {
        validate: rejectPayload,
      }),
    ).rejects.toMatchObject({
      kind: "http",
      status,
      code,
      requestId: "request-1",
    });
  });

  it("returns a typed network error without exposing an invalid internal URL", async () => {
    const fetch = vi.fn();
    const api = createServerTransport({
      fetch,
      internalURL: "https://user:secret@example.com/private?token=raw",
      readCookies: async () => cookieStore({}),
    });

    let failure: unknown;
    try {
      await api.requestJSON("/api/example", {
        validate: rejectPayload,
      });
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({ kind: "network" });
    expect(JSON.stringify(failure)).not.toContain("secret");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("wraps a fetch failure as a typed network error", async () => {
    const api = createServerTransport({
      fetch: async () => {
        throw new Error("connection included a secret URL");
      },
      internalURL: origin,
      readCookies: async () => cookieStore({}),
    });

    await expect(
      api.requestJSON("/api/example", {
        validate: rejectPayload,
      }),
    ).rejects.toMatchObject({ kind: "network" });
  });

  it("wraps a cookie-store failure as a typed network error", async () => {
    const api = createServerTransport({
      fetch: vi.fn(),
      internalURL: origin,
      readCookies: async () => {
        throw new Error("raw cookie detail");
      },
    });

    await expect(
      api.requestJSON("/api/example", { validate: rejectPayload }),
    ).rejects.toMatchObject({ kind: "network" });
  });

  it("rejects malformed success JSON as a protocol error", async () => {
    server.use(
      http.get(
        `${origin}/api/example`,
        () => new HttpResponse("not-json", { headers: { "Content-Type": "application/json" } }),
      ),
    );

    await expect(
      transport().requestJSON("/api/example", {
        validate: rejectPayload,
      }),
    ).rejects.toMatchObject({ kind: "protocol" });
  });
});

describe("readCurrentSession", () => {
  it("reads a session through the HTTPS transport after secure Sign Up", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, ({ request }) => {
        expect(request.headers.get("Cookie")).toBe(
          "__Host-finance_session=secure-token",
        );
        expect(request.headers.get("X-Forwarded-Proto")).toBe("https");
        return HttpResponse.json({
          username: "alice",
          email: "alice@example.com",
        });
      }),
    );

    await expect(
      readCurrentSession(
        transport({ "__Host-finance_session": "secure-token" }),
      ),
    ).resolves.toEqual({ username: "alice", email: "alice@example.com" });
  });

  it("rejects malformed session payloads as protocol errors", async () => {
    server.use(
      http.get(`${origin}/api/auth/session`, () =>
        HttpResponse.json({ username: "alice", email: 42 }),
      ),
    );

    await expect(readCurrentSession(transport())).rejects.toMatchObject({
      kind: "protocol",
    });
  });
});
