"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";
// Bundle stylesheet as a same-origin asset; CSP blocks Sonner's injected style.
import "sonner/dist/styles.css";
import { useTheme } from "@/providers/theme-provider";

export function Toaster(props: ToasterProps) {
  const { theme } = useTheme();
  return <Sonner theme={theme} position="bottom-right" expand visibleToasts={5}
    offset={{ bottom: "24px", right: "24px", left: "24px" }}
    mobileOffset={{ bottom: "calc(96px + env(safe-area-inset-bottom))", right: "16px", left: "16px" }}
    toastOptions={{ classNames: { toast: "bg-popover text-popover-foreground border-border", description: "text-muted-foreground", actionButton: "min-h-11 min-w-11 bg-primary text-primary-foreground" } }} {...props} />;
}
