import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Repository-wide agent instructions live in the root AGENTS.md.
  agentRules: false,
};

export default nextConfig;
