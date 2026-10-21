import type { Metadata } from "next";
import { Inter, Noto_Sans_Thai, Geist_Mono } from "next/font/google";
import { cookies, headers } from "next/headers";

import { parseThemePreference, THEME_COOKIE_NAME } from "@/lib/theme";
import { DocumentCSPProvider } from "@/providers/document-csp-provider";
import { ThemeProvider } from "@/providers/theme-provider";

import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const notoSansThai = Noto_Sans_Thai({
  variable: "--font-noto-sans-thai",
  subsets: ["thai"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Finance Tracker",
    template: "%s | Finance Tracker",
  },
  description: "จัดการรายรับ รายจ่าย และภาพรวมการเงินส่วนตัว",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  const theme = parseThemePreference(
    cookieStore.get(THEME_COOKIE_NAME)?.value,
  );

  return (
    <html
      lang="th"
      data-theme={theme}
      className={`${inter.variable} ${notoSansThai.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <DocumentCSPProvider initialNonce={nonce}>
          <ThemeProvider initialTheme={theme}>{children}</ThemeProvider>
        </DocumentCSPProvider>
      </body>
    </html>
  );
}
