import { type NextRequest, NextResponse } from "next/server";

const maintenanceHTML = `<!doctype html>
<html lang="th">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>กำลังพัฒนา | Finance Tracker</title>
  </head>
  <body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#fafafa;font-family:system-ui,sans-serif">
    <main data-testid="maintenance-page" style="max-width:36rem;padding:3rem 1.5rem;text-align:center">
      <p style="margin:0 0 1rem;color:#a1a1aa">Finance Tracker</p>
      <h1 style="margin:0 0 1rem;font-size:2rem">ระบบกำลังอยู่ระหว่างการพัฒนา</h1>
      <p style="margin:0;color:#d4d4d8;line-height:1.75">ขณะนี้ยังไม่เปิดให้ใช้งาน กรุณากลับมาใหม่ภายหลัง</p>
    </main>
  </body>
</html>`;

function contentSecurityPolicy(nonce: string) {
  const development = process.env.NODE_ENV === "development";
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${
      development ? " 'unsafe-eval'" : ""
    }`,
    "script-src-attr 'none'",
    development
      ? "style-src 'self' 'unsafe-inline'"
      : `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self'${development ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    ...(development ? [] : ["upgrade-insecure-requests"]),
  ];

  return `${directives.join("; ")};`;
}

function maintenanceEnabled() {
  const accessMode = process.env.APP_ACCESS_MODE ?? "live";
  if (accessMode !== "maintenance" && accessMode !== "live") {
    throw new Error("APP_ACCESS_MODE must be maintenance or live");
  }
  return accessMode === "maintenance";
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);

  const maintenance = maintenanceEnabled();
  const response =
    maintenance && request.nextUrl.pathname !== "/system-status"
      ? new NextResponse(maintenanceHTML, {
          status: 503,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Retry-After": "3600",
            "X-Robots-Tag": "noindex, nofollow",
          },
        })
      : NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
    },
  ],
};
