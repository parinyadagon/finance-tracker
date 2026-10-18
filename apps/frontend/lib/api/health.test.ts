import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "@/test/mocks/server";
import { readAPIError } from "./error";
import { readSystemHealth } from "./health";

const origin = "http://health-schema.test";

describe("generated health response boundaries", () => {
  it("reads both endpoints without retaining additional fields", async () => {
    server.use(http.get(`${origin}/api/health/:probe`, ({ request }) => {
      expect(request.headers.get("Accept")).toBe("application/json");
      return HttpResponse.json({ status: "ok", privateField: "private" });
    }));
    const result = await readSystemHealth(origin);
    expect(result).toMatchObject({ api: { state: "available" }, database: { state: "available" } });
    expect(JSON.stringify(result)).not.toContain("private");
  });

  it.each([{}, { status: true }, { status: "OK" }, null, []])("rejects malformed liveness %j", async (payload) => {
    server.use(http.get(`${origin}/api/health/:probe`, () => HttpResponse.json(payload)));
    expect(await readSystemHealth(origin)).toMatchObject({ api: { state: "unavailable" }, database: { state: "unknown" } });
  });

  it.each([[], { email: 42 }, {}])("retains readiness's distinct fieldErrors policy for %j", async (fieldErrors) => {
    const payload = { code: "SERVICE_NOT_READY", message: "private message", fieldErrors, requestId: "ready-id" };
    server.use(
      http.get(`${origin}/api/health/live`, () => HttpResponse.json({ status: "ok" })),
      http.get(`${origin}/api/health/ready`, () => HttpResponse.json(payload, { status: 503, headers: { "X-Request-ID": "ready-id" } })),
    );
    const result = await readSystemHealth(origin);
    expect(result).toMatchObject({ api: { state: "available" }, database: { state: "unavailable", requestId: "ready-id" } });
    expect(JSON.stringify(result)).not.toContain("private");
    const error = await readAPIError(new Response(JSON.stringify(payload), { status: 503, headers: { "Content-Type": "application/json", "X-Request-ID": "ready-id" } }));
    expect(error.kind).toBe(Array.isArray(fieldErrors) || Object.keys(fieldErrors).length ? "protocol" : "http");
  });

  it.each([
    { body: "not json", contentType: "application/json" },
    { body: "", contentType: "application/json" },
    { body: '{"status":"ok"}', contentType: "text/plain" },
  ])("rejects invalid JSON transport $contentType $body", async ({ body, contentType }) => {
    server.use(http.get(`${origin}/api/health/:probe`, () => new HttpResponse(body, { headers: { "Content-Type": contentType } })));
    expect(await readSystemHealth(origin)).toMatchObject({ api: { state: "unavailable" }, database: { state: "unknown" } });
  });
});
