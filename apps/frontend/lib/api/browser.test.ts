import { http, HttpResponse, delay } from "msw";
import { describe, expect, it, vi } from "vitest";

import { server } from "@/test/mocks/server";

import { createBrowserTransport } from "./browser";
import { APIError } from "./error";

const origin = "http://localhost";
const csrfToken = "a".repeat(43);
const rejectPayload = (value: unknown): value is never => {
  void value;
  return false;
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function backendError(status: number, code: string, requestId = "request-1") {
  return HttpResponse.json(
    { code, message: "raw backend detail", fieldErrors: {}, requestId },
    { status, headers: { "X-Request-ID": requestId } },
  );
}

function transport() {
  const replace = vi.fn();
  return {
    api: createBrowserTransport({ fetch: globalThis.fetch, replace }),
    replace,
  };
}

type ValueResponse = { value: string };

type SavedResponse = { saved: boolean };

describe("browser transport", () => {
  it("keeps user-scoped state on CSRF_INVALID and notifies only a session reset", async () => {
    const onSessionReset = vi.fn();
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => HttpResponse.json({ token: csrfToken })),
      http.post(`${origin}/api/example`, () => backendError(403, "CSRF_INVALID")),
    );
    const api = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn(), onSessionReset });
    await expect(api.requestJSON("/api/example", { method: "POST", session: "required", body: {}, validate: rejectPayload })).rejects.toMatchObject({ code: "CSRF_INVALID" });
    expect(onSessionReset).not.toHaveBeenCalled();
    api.clearSessionState(); expect(onSessionReset).toHaveBeenCalledOnce();
  });
  it("notifies user-state reset before redirecting a required-session 401", async () => {
    const events: string[] = [];
    server.use(http.get(`${origin}/api/example`, () => backendError(401, "UNAUTHENTICATED")));
    const api = createBrowserTransport({ fetch: globalThis.fetch, replace: () => events.push("navigate"), onSessionReset: () => events.push("reset") });
    await expect(api.requestJSON("/api/example", { method: "GET", session: "required", validate: rejectPayload })).rejects.toMatchObject({ status: 401 });
    expect(events).toEqual(["reset", "navigate"]);
  });
  it("sends the explicit idempotency key with CSRF and leaves retry to the caller", async () => {
    let requests = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => HttpResponse.json({ token: csrfToken })),
      http.post(`${origin}/api/transactions/income`, ({ request }) => {
        requests++;
        expect(request.headers.get("Idempotency-Key")).toBe("income-intent-123456");
        expect(request.headers.get("X-CSRF-Token")).toBe(csrfToken);
        return HttpResponse.error();
      }),
    );
    const { api } = transport();
    await expect(api.requestJSON("/api/transactions/income", {
      method: "POST", session: "required", body: {}, idempotencyKey: "income-intent-123456", validate: rejectPayload,
    })).rejects.toMatchObject({ kind: "network" });
    expect(requests).toBe(1);
  });
  it("does not bootstrap CSRF for a safe request", async () => {
    let bootstrapCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.get(`${origin}/api/example`, () =>
        HttpResponse.json({ value: "ok" }),
      ),
    );

    const { api } = transport();
    await expect(
      api.requestJSON("/api/example", {
        method: "GET",
        session: "public",
        validate: (value): value is ValueResponse =>
          typeof value === "object" && value !== null && "value" in value,
      }),
    ).resolves.toEqual({ value: "ok" });
    expect(bootstrapCount).toBe(0);
  });

  it("bootstraps once and adds the CSRF header to mutations", async () => {
    let bootstrapCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, ({ request }) => {
        expect(request.credentials).toBe("same-origin");
        expect(request.headers.get("X-CSRF-Token")).toBe(csrfToken);
        expect(request.headers.get("Content-Type")).toBe("application/json");
        return HttpResponse.json({ saved: true });
      }),
    );

    const { api } = transport();
    await api.requestJSON("/api/example", {
      method: "POST",
      session: "required",
      body: { amount: 100 },
      validate: (value): value is SavedResponse =>
        typeof value === "object" && value !== null && "saved" in value,
    });

    expect(bootstrapCount).toBe(1);
  });

  it("accepts only 204 for void mutations", async () => {
    server.use(
      http.get(`${origin}/api/auth/csrf`, () =>
        HttpResponse.json({ token: csrfToken }),
      ),
      http.post(
        `${origin}/api/void`,
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.post(`${origin}/api/not-void`, () => HttpResponse.json({ ok: true })),
    );
    const { api } = transport();
    await expect(
      api.requestVoid("/api/void", {
        method: "POST",
        session: "required",
      }),
    ).resolves.toBeUndefined();
    await expect(
      api.requestVoid("/api/not-void", {
        method: "POST",
        session: "required",
      }),
    ).rejects.toMatchObject({ kind: "protocol", status: 200 });
  });

  it("uses the same reset and redirect boundary for a required void request", async () => {
    server.use(
      http.get(`${origin}/api/auth/csrf`, () =>
        HttpResponse.json({ token: csrfToken }),
      ),
      http.post(`${origin}/api/auth/logout`, () =>
        backendError(401, "UNAUTHENTICATED"),
      ),
    );
    const { api, replace } = transport();
    await expect(
      api.requestVoid("/api/auth/logout", {
        method: "POST",
        session: "required",
      }),
    ).rejects.toMatchObject({ status: 401 });
    expect(replace).toHaveBeenCalledWith("/login");
  });

  it("shares one pending CSRF bootstrap across concurrent mutations", async () => {
    let bootstrapCount = 0;
    let mutationCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, async () => {
        bootstrapCount += 1;
        await delay(30);
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, () => {
        mutationCount += 1;
        return HttpResponse.json({ saved: true });
      }),
    );

    const { api } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    await Promise.all([request(), request()]);
    expect(bootstrapCount).toBe(1);
    expect(mutationCount).toBe(2);
  });

  it("does not reuse or restore a pending CSRF bootstrap after session reset", async () => {
    const replacementToken = "b".repeat(43);
    const unexpectedThirdToken = "c".repeat(43);
    const firstStarted = deferred();
    const releaseFirst = deferred();
    const secondStarted = deferred();
    const releaseSecond = deferred();
    let bootstrapCount = 0;
    const mutationTokens: Array<string | null> = [];
    server.use(
      http.get(`${origin}/api/auth/csrf`, async () => {
        bootstrapCount += 1;
        if (bootstrapCount === 1) {
          firstStarted.resolve();
          await releaseFirst.promise;
          return HttpResponse.json({ token: csrfToken });
        }
        if (bootstrapCount === 2) {
          secondStarted.resolve();
          await releaseSecond.promise;
          return HttpResponse.json({ token: replacementToken });
        }
        return HttpResponse.json({ token: unexpectedThirdToken });
      }),
      http.post(`${origin}/api/example`, ({ request }) => {
        mutationTokens.push(request.headers.get("X-CSRF-Token"));
        return HttpResponse.json({ saved: true });
      }),
    );

    const { api } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    const firstRequest = request();
    await firstStarted.promise;
    api.clearSessionState();

    const secondRequest = request();
    await secondStarted.promise;
    releaseFirst.resolve();
    const firstOutcome = await firstRequest.then(
      (value) => value,
      (error: unknown) => error,
    );

    const thirdRequest = request();
    releaseSecond.resolve();
    await expect(Promise.all([secondRequest, thirdRequest])).resolves.toEqual([
      { saved: true },
      { saved: true },
    ]);

    expect(firstOutcome).toMatchObject({ kind: "network" });
    expect(bootstrapCount).toBe(2);
    expect(mutationTokens).toEqual([replacementToken, replacementToken]);
  });

  it("does not send a mutation after failed bootstrap and retries bootstrap on next intent", async () => {
    let bootstrapCount = 0;
    let mutationCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return bootstrapCount === 1
          ? backendError(503, "INTERNAL_ERROR")
          : HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, () => {
        mutationCount += 1;
        return HttpResponse.json({ saved: true });
      }),
    );

    const { api } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    await expect(request()).rejects.toMatchObject({
      kind: "http",
      status: 503,
    });
    expect(mutationCount).toBe(0);
    await expect(request()).resolves.toEqual({ saved: true });
    expect(bootstrapCount).toBe(2);
  });

  it("clears CSRF after CSRF_INVALID without retrying the rejected mutation", async () => {
    let bootstrapCount = 0;
    let mutationCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, () => {
        mutationCount += 1;
        return mutationCount === 1
          ? backendError(403, "CSRF_INVALID")
          : HttpResponse.json({ saved: true });
      }),
    );

    const { api } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    await expect(request()).rejects.toMatchObject({
      kind: "http",
      code: "CSRF_INVALID",
    });
    expect(mutationCount).toBe(1);
    await request();
    expect(bootstrapCount).toBe(2);
    expect(mutationCount).toBe(2);
  });

  it("resets required sessions on 401 but leaves public requests in place", async () => {
    let bootstrapCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/private`, () =>
        backendError(401, "UNAUTHENTICATED"),
      ),
      http.post(`${origin}/api/public`, () =>
        backendError(401, "UNAUTHENTICATED"),
      ),
    );

    const { api, replace } = transport();
    const validate = rejectPayload;

    await expect(
      api.requestJSON("/api/private", {
        method: "POST",
        session: "required",
        body: {},
        validate,
      }),
    ).rejects.toBeInstanceOf(APIError);
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith("/login");

    await expect(
      api.requestJSON("/api/public", {
        method: "POST",
        session: "public",
        body: {},
        validate,
      }),
    ).rejects.toBeInstanceOf(APIError);
    expect(replace).toHaveBeenCalledOnce();
    expect(bootstrapCount).toBe(2);
  });

  it("resets a required session when a 401 error envelope is malformed", async () => {
    let bootstrapCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(
        `${origin}/api/private`,
        () =>
          new HttpResponse("not-json", {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
      ),
      http.post(`${origin}/api/example`, () =>
        HttpResponse.json({ saved: true }),
      ),
    );

    const { api, replace } = transport();
    await expect(
      api.requestJSON("/api/private", {
        method: "POST",
        session: "required",
        body: {},
        validate: rejectPayload,
      }),
    ).rejects.toMatchObject({ kind: "protocol", status: 401 });
    expect(replace).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledWith("/login");

    await expect(
      api.requestJSON("/api/example", {
        method: "POST",
        session: "public",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      }),
    ).resolves.toEqual({ saved: true });
    expect(bootstrapCount).toBe(2);
  });

  it("does not clear CSRF or navigate after a 5xx mutation", async () => {
    let bootstrapCount = 0;
    let mutationCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, () => {
        mutationCount += 1;
        return mutationCount === 1
          ? backendError(503, "INTERNAL_ERROR")
          : HttpResponse.json({ saved: true });
      }),
    );

    const { api, replace } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    await expect(request()).rejects.toMatchObject({ status: 503 });
    await expect(request()).resolves.toEqual({ saved: true });
    expect(bootstrapCount).toBe(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("does not clear CSRF, navigate or retry after a network failure", async () => {
    let bootstrapCount = 0;
    let mutationCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/example`, () => {
        mutationCount += 1;
        return mutationCount === 1
          ? HttpResponse.error()
          : HttpResponse.json({ saved: true });
      }),
    );

    const { api, replace } = transport();
    const request = () =>
      api.requestJSON("/api/example", {
        method: "POST",
        session: "required",
        body: {},
        validate: (value): value is SavedResponse =>
          typeof value === "object" && value !== null,
      });

    await expect(request()).rejects.toMatchObject({ kind: "network" });
    expect(mutationCount).toBe(1);
    await expect(request()).resolves.toEqual({ saved: true });
    expect(bootstrapCount).toBe(1);
    expect(mutationCount).toBe(2);
    expect(replace).not.toHaveBeenCalled();
  });

  it("forwards AbortSignal and wraps the aborted request as a network error", async () => {
    server.use(
      http.get(`${origin}/api/slow`, async () => {
        await delay("infinite");
        return HttpResponse.json({ value: "late" });
      }),
    );
    const controller = new AbortController();
    const { api } = transport();
    const pending = api.requestJSON("/api/slow", {
      method: "GET",
      session: "public",
      signal: controller.signal,
      validate: (value): value is ValueResponse =>
        typeof value === "object" && value !== null,
    });

    controller.abort();
    await expect(pending).rejects.toMatchObject({ kind: "network" });
  });

  it("rejects malformed JSON as a protocol error", async () => {
    server.use(
      http.get(
        `${origin}/api/example`,
        () =>
          new HttpResponse("not-json", {
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    const { api } = transport();
    await expect(
      api.requestJSON("/api/example", {
        method: "GET",
        session: "public",
        validate: rejectPayload,
      }),
    ).rejects.toMatchObject({ kind: "protocol" });
  });

  it.each(["https://example.com/api/data", "/api/../outside"])(
    "rejects %s outside the same-origin API boundary before fetch",
    async (path) => {
      const fetch = vi.fn();
      const api = createBrowserTransport({ fetch, replace: vi.fn() });

      await expect(
        api.requestJSON(path, {
          method: "GET",
          session: "public",
          validate: rejectPayload,
        }),
      ).rejects.toMatchObject({ kind: "network" });
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
