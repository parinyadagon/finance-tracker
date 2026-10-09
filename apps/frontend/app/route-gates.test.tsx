import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import ProtectedLayout from "@/app/(app)/layout";
import OnboardingLayout from "@/app/(onboarding)/layout";

const { redirect, readCurrentSession, readAccounts } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  readCurrentSession: vi.fn(),
  readAccounts: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/features/auth/server", async () => ({
  readCurrentSession,
  classifyProtectedSessionFailure: (await vi.importActual<typeof import("@/features/auth/route-boundary")>("@/features/auth/route-boundary")).classifyProtectedSessionFailure,
}));
vi.mock("@/features/accounts/server", () => ({ readAccounts }));
vi.mock("@/features/onboarding/server", async () => ({
  accountGateDestination: (await vi.importActual<typeof import("@/features/onboarding/account-gate")>("@/features/onboarding/account-gate")).accountGateDestination,
}));
vi.mock("@/features/auth/client", () => ({ LogoutButton: () => null }));
type RouteUnavailableProps = { requestId?: string };

vi.mock("@/components/errors/route-unavailable", () => ({ RouteUnavailable: ({ requestId }: RouteUnavailableProps) => <p>unavailable:{requestId}</p> }));

const children: ReactNode = <p>page</p>;

beforeEach(() => {
  vi.clearAllMocks();
  readCurrentSession.mockResolvedValue({ username: "alice", email: "alice@example.com" });
  readAccounts.mockResolvedValue([]);
});

describe("protected route layouts", () => {
  it.each([
    ["app", ProtectedLayout],
    ["onboarding", OnboardingLayout],
  ] as const)("redirects unauthenticated %s requests to Login", async (_route, layout) => {
    readCurrentSession.mockRejectedValue(APIError.http(401, "UNAUTHENTICATED"));
    await expect(layout({ children })).rejects.toThrow("redirect:/login");
    expect(readAccounts).not.toHaveBeenCalled();
  });

  it.each([
    ["app", ProtectedLayout],
    ["onboarding", OnboardingLayout],
  ] as const)("shows a recoverable %s state when accounts are unavailable", async (_route, layout) => {
    readAccounts.mockRejectedValue(APIError.http(503, "INTERNAL_ERROR", {}, "safe-123"));
    const view = await layout({ children });
    expect(view.props.requestId).toBe("safe-123");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("keeps users without accounts out of App routes", async () => {
    await expect(ProtectedLayout({ children })).rejects.toThrow("redirect:/onboarding");
    expect(readAccounts).toHaveBeenCalledOnce();
  });

  it("keeps users with an account out of Onboarding", async () => {
    readAccounts.mockResolvedValue([{ id: "account-1" }]);
    await expect(OnboardingLayout({ children })).rejects.toThrow("redirect:/");
    expect(readAccounts).toHaveBeenCalledOnce();
  });
});
