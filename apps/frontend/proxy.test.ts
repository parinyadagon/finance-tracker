// @vitest-environment node

import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { config, proxy } from "./proxy";

function directive(policy: string, name: string) {
  return policy
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name} `));
}

describe("web security proxy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("matches document requests but not API, static assets, or prefetches", () => {
    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig: {},
        url: "/system-status",
      }),
    ).toBe(true);
    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig: {},
        url: "/api/health/live",
      }),
    ).toBe(false);
    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig: {},
        url: "/_next/static/chunks/app.js",
      }),
    ).toBe(false);
    expect(
      unstable_doesMiddlewareMatch({
        config,
        nextConfig: {},
        url: "/system-status",
        headers: { "next-router-prefetch": "1" },
      }),
    ).toBe(false);
  });

  it("enforces a fresh production nonce without permitting inline scripts", () => {
    const first = proxy(
      new NextRequest("https://preview.finance-tracker.localhost/system-status"),
    );
    const second = proxy(
      new NextRequest("https://preview.finance-tracker.localhost/system-status"),
    );
    const firstPolicy = first.headers.get("Content-Security-Policy") ?? "";
    const secondPolicy = second.headers.get("Content-Security-Policy") ?? "";
    const firstNonce = firstPolicy.match(/'nonce-([^']+)'/)?.[1];
    const secondNonce = secondPolicy.match(/'nonce-([^']+)'/)?.[1];

    expect(firstNonce).toBeTruthy();
    expect(secondNonce).toBeTruthy();
    expect(firstNonce).not.toBe(secondNonce);
    expect(directive(firstPolicy, "script-src")).toContain("'strict-dynamic'");
    expect(directive(firstPolicy, "script-src")).not.toContain("'unsafe-inline'");
    expect(directive(firstPolicy, "script-src")).not.toContain("'unsafe-eval'");
    expect(directive(firstPolicy, "style-src")).toContain("'nonce-");
    expect(directive(firstPolicy, "style-src")).not.toContain("'unsafe-inline'");
    expect(directive(firstPolicy, "style-src-attr")).toBe(
      "style-src-attr 'unsafe-inline'",
    );
    expect(firstPolicy).toContain("frame-ancestors 'none'");
    expect(firstPolicy).toContain("upgrade-insecure-requests");
  });

  it("adds only the development allowances needed by Next.js tooling", () => {
    vi.stubEnv("NODE_ENV", "development");

    const response = proxy(
      new NextRequest("https://finance-tracker.localhost/system-status"),
    );
    const policy = response.headers.get("Content-Security-Policy") ?? "";

    expect(directive(policy, "script-src")).toContain("'unsafe-eval'");
    expect(directive(policy, "script-src")).not.toContain("'unsafe-inline'");
    expect(directive(policy, "style-src")).toContain("'unsafe-inline'");
    expect(directive(policy, "style-src")).not.toContain("'nonce-");
    expect(directive(policy, "connect-src")).toContain("ws:");
    expect(directive(policy, "connect-src")).toContain("wss:");
    expect(policy).not.toContain("upgrade-insecure-requests");
  });

  it("owns only document security and private cache headers", () => {
    const response = proxy(
      new NextRequest("https://preview.finance-tracker.localhost/system-status"),
    );

    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.has("Strict-Transport-Security")).toBe(false);
    expect(response.headers.has("X-Content-Type-Options")).toBe(false);
  });
});
