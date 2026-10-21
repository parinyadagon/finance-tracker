import { Select } from "@base-ui/react/select";
import { renderToReadableStream } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import RootLayout from "./layout";

const request = vi.hoisted(() => ({ nonce: "document-nonce", theme: "dark" }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: request.theme }) }),
  headers: async () => new Headers({ "x-nonce": request.nonce }),
}));

vi.mock("next/font/google", () => ({
  Inter: () => ({ variable: "font-inter" }),
  Noto_Sans_Thai: () => ({ variable: "font-thai" }),
  Geist_Mono: () => ({ variable: "font-mono" }),
}));

async function renderDocument() {
  const stream = await renderToReadableStream(await RootLayout({
    params: Promise.resolve({}),
    children: (
      <Select.Root defaultOpen>
        <Select.Trigger>บัญชี</Select.Trigger>
        <Select.Positioner>
          <Select.Popup>
            <Select.Item value="account">บัญชีเงินสด</Select.Item>
          </Select.Popup>
        </Select.Positioner>
      </Select.Root>
    ),
  }), { nonce: { script: request.nonce, style: request.nonce } });
  return new Response(stream).text();
}

describe("RootLayout CSP integration", () => {
  beforeEach(() => {
    request.nonce = "document-nonce";
    request.theme = "dark";
  });

  it("authorizes the real Base UI stylesheet with the document nonce and preserves SSR theme", async () => {
    const document = new DOMParser().parseFromString(await renderDocument(), "text/html");
    expect(document.documentElement.dataset.theme).toBe("dark");
    const style = document.querySelector('style[data-href="base-ui-disable-scrollbar"]');
    expect(style).not.toBeNull();
    expect(style?.getAttribute("nonce")).toBe("document-nonce");
    expect(style?.textContent).toContain("scrollbar-width:none");
  });

  it("uses a fresh request nonce for a new document", async () => {
    await renderDocument();
    request.nonce = "next-document-nonce";
    const document = new DOMParser().parseFromString(await renderDocument(), "text/html");
    expect(document.querySelector('style[data-href="base-ui-disable-scrollbar"]')?.getAttribute("nonce"))
      .toBe("next-document-nonce");
  });
});
