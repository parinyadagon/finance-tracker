import type { ReactNode } from "react";

import { AuthShell } from "@/components/shells/auth-shell";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return <AuthShell>{children}</AuthShell>;
}
