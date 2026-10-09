"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { CurrentSessionResponse } from "@/lib/api/generated/auth";

const AuthenticatedUserContext = createContext<
  CurrentSessionResponse | undefined
>(undefined);

type AuthenticatedUserProviderProps = {
  children: ReactNode;
  session: CurrentSessionResponse;
};

export function AuthenticatedUserProvider({
  children,
  session,
}: AuthenticatedUserProviderProps) {
  return (
    <AuthenticatedUserContext value={session}>
      {children}
    </AuthenticatedUserContext>
  );
}

export function useAuthenticatedUser(): CurrentSessionResponse {
  const session = useContext(AuthenticatedUserContext);
  if (!session) {
    throw new Error("AuthenticatedUserProvider is required");
  }
  return session;
}
