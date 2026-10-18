import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Repository-wide agent instructions live in the root AGENTS.md.
  agentRules: false,
  ...(process.env.FINANCE_CI_RESOURCE_MODE === "desktop"
    ? { experimental: { cpus: 2 } }
    : {}),
  // FT-12 searches are URL state and can contain private financial text.
  logging: { incomingRequests: { ignore: [/^\/transactions(?:\/|\?|$)/, /^\/api\/transactions(?:\/|\?|$)/] } },
  output: "standalone",
  async rewrites() {
    if (process.env.NODE_ENV !== "development") {
      return [];
    }

    const configured = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8080";
    let apiOrigin: string;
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
      apiOrigin = url.origin;
    } catch {
      throw new Error(
        "API_INTERNAL_URL must be an HTTP(S) origin without credentials, path, query, or fragment.",
      );
    }

    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
