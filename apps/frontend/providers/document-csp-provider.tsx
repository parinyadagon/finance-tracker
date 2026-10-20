"use client";

import { CSPProvider } from "@base-ui/react/csp-provider";
import { useState, type ReactNode } from "react";

type DocumentCSPProviderProps = {
  children: ReactNode;
  initialNonce: string | undefined;
};

export function DocumentCSPProvider({ children, initialNonce }: DocumentCSPProviderProps) {
  const [nonce] = useState(initialNonce);
  return <CSPProvider nonce={nonce}>{children}</CSPProvider>;
}
