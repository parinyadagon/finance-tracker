import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";
import { createServerTransport } from "@/lib/api/server";
import { server } from "@/test/mocks/server";

import { readCurrentSession, readSignUpAvailability } from "./server";

const origin = "http://backend.internal";

function transport(values: Record<string, string> = {}) {
  return createServerTransport({
    fetch: globalThis.fetch,
    internalURL: origin,
    readCookies: async () => ({
      get(name: string) {
        const value = values[name];
        return value === undefined ? undefined : { name, value };
      },
    }),
  });
}

type JSONValidationOptions = { validate: (value: unknown) => boolean };

function validatingRequestJSON(payload: unknown) {
  return vi.fn().mockImplementation(
    async (
      _path: string,
      request: JSONValidationOptions,
    ) => {
      if (!request.validate(payload)) {
        throw APIError.protocol(200);
      }
      return payload;
    },
  );
}

describe("server Auth API", () => {
  it("uses the shared server transport and validates availability", async () => {
    const requestJSON = validatingRequestJSON({ enabled: false });

    await expect(readSignUpAvailability({ requestJSON })).resolves.toEqual({
      enabled: false,
    });
    expect(requestJSON).toHaveBeenCalledWith("/api/auth/sign-up", {
      validate: expect.any(Function),
    });
  });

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
