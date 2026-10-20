import { Select } from "@base-ui/react/select";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DocumentCSPProvider } from "./document-csp-provider";

function AccountSelect() {
  return (
    <Select.Root defaultOpen>
      <Select.Trigger>บัญชี</Select.Trigger>
      <Select.Positioner>
        <Select.Popup>
          <Select.Item value="account">บัญชีเงินสด</Select.Item>
        </Select.Popup>
      </Select.Positioner>
    </Select.Root>
  );
}

describe("DocumentCSPProvider", () => {
  it("keeps the original document nonce when the first stylesheet appears after an RSC refresh", () => {
    const view = render(<DocumentCSPProvider initialNonce="document-nonce">ยังไม่เปิดบัญชี</DocumentCSPProvider>);
    expect(document.querySelector('style[data-href="base-ui-disable-scrollbar"]')).toBeNull();

    view.rerender(<DocumentCSPProvider initialNonce="refresh-nonce">ยังไม่เปิดบัญชี</DocumentCSPProvider>);
    expect(document.querySelector('style[data-href="base-ui-disable-scrollbar"]')).toBeNull();
    view.rerender(<DocumentCSPProvider initialNonce="refresh-nonce"><AccountSelect /></DocumentCSPProvider>);

    expect(screen.getByRole("listbox")).toBeVisible();
    const style = document.querySelector('style[data-href="base-ui-disable-scrollbar"]');
    expect(style).not.toBeNull();
    expect(style?.getAttribute("nonce")).toBe("document-nonce");
    expect(style?.textContent).toContain("scrollbar-width:none");
  });
});
