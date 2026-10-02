import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import { OnboardingPageContent } from "./onboarding-page-content";

describe("OnboardingPageContent", () => {
  it("unlocks and focuses the calendar trigger after a delayed date field rejection", async () => {
    let reject!: (error: unknown) => void;
    const submit = vi.fn(() => new Promise((_resolve, fail) => { reject = fail; }));
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={vi.fn().mockResolvedValue(undefined)} submit={submit} today="2026-09-24" />);
    await user.type(await screen.findByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    const date = screen.getByLabelText("วันที่เริ่มติดตาม");
    expect(date).toBeDisabled();
    await act(async () => reject(APIError.http(422, "VALIDATION_ERROR", { trackingStartDate: ["invalid"] })));
    await waitFor(() => { expect(date).toBeEnabled(); expect(date).toHaveFocus(); });
    expect(date).toHaveTextContent("24 กันยายน 2026");
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("เงินสด");
  });
  it("waits for preparation before opening the form and submits four fields", async () => {
    let finishPrepare!: () => void;
    const prepare = vi.fn(() => new Promise<void>((resolve) => { finishPrepare = resolve; }));
    const submit = vi.fn().mockResolvedValue({ id: "account-1" });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={prepare} submit={submit} navigate={navigate} today="2026-09-24" />);
    expect(screen.queryByLabelText("ชื่อบัญชี")).not.toBeInTheDocument();
    expect(screen.getByText("กำลังเตรียมหมวดหมู่เริ่มต้น")).toBeVisible();
    await act(async () => finishPrepare());
    expect(prepare).toHaveBeenCalledOnce();
    await user.type(screen.getByLabelText("ชื่อบัญชี"), "  เงินสด  ");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.clear(screen.getByLabelText("ยอดตั้งต้น (บาท)"));
    await user.type(screen.getByLabelText("ยอดตั้งต้น (บาท)"), "-1,250.75");
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    expect(submit).toHaveBeenCalledWith({
      name: "เงินสด", type: "cash", openingBalanceMinor: "-125075", trackingStartDate: "2026-09-24",
    });
    expect(navigate).toHaveBeenCalledWith("/");
  });

  it("retries preparation without opening the form on failure", async () => {
    const prepare = vi.fn().mockRejectedValueOnce(APIError.network()).mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={prepare} today="2026-09-24" />);
    expect(await screen.findByRole("button", { name: "ลองอีกครั้ง" })).toBeVisible();
    expect(screen.queryByLabelText("ชื่อบัญชี")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(await screen.findByLabelText("ชื่อบัญชี")).toBeVisible();
    expect(prepare).toHaveBeenCalledTimes(2);
  });

  it("shares one in-flight preparation across StrictMode effect replay", async () => {
    const prepare = vi.fn().mockResolvedValue(undefined);
    render(<StrictMode><OnboardingPageContent prepare={prepare} today="2026-09-24" /></StrictMode>);
    expect(await screen.findByLabelText("ชื่อบัญชี")).toBeVisible();
    expect(prepare).toHaveBeenCalledOnce();
  });

  it("focuses the account type choice when that is the first invalid field", async () => {
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={vi.fn().mockResolvedValue(undefined)} today="2026-09-24" />);
    await user.type(await screen.findByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    expect(screen.getByRole("button", { name: "เงินสด" })).toHaveFocus();
  });

  it("keeps field values after validation failure and resolves conflict by checking accounts", async () => {
    const submit = vi.fn().mockRejectedValueOnce(APIError.http(422, "VALIDATION_ERROR", { name: ["duplicate"] })).mockRejectedValueOnce(APIError.http(409, "ONBOARDING_ALREADY_COMPLETED"));
    const readAccounts = vi.fn().mockResolvedValue([{ id: "account-1" }]);
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={vi.fn().mockResolvedValue(undefined)} submit={submit} readAccounts={readAccounts} navigate={navigate} today="2026-09-24" />);
    await user.type(await screen.findByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    expect(await screen.findByText("ชื่อบัญชีนี้ถูกใช้แล้ว")).toBeVisible();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("เงินสด");
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    expect(navigate).toHaveBeenCalledWith("/");
    expect(readAccounts).toHaveBeenCalledOnce();
  });

  it("checks account state before retrying a mutation with unknown outcome", async () => {
    const submit = vi.fn().mockRejectedValue(APIError.network());
    const readAccounts = vi.fn().mockResolvedValue([{ id: "account-1" }]);
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<OnboardingPageContent prepare={vi.fn().mockResolvedValue(undefined)} submit={submit} readAccounts={readAccounts} navigate={navigate} today="2026-09-24" />);
    await user.type(await screen.findByLabelText("ชื่อบัญชี"), "เงินสด");
    await user.click(screen.getByRole("button", { name: "เงินสด" }));
    await user.click(screen.getByRole("button", { name: "สร้างบัญชีแรก" }));
    expect(await screen.findByText(/ยังยืนยันผลการสร้างบัญชีไม่ได้/)).toBeVisible();
    expect(screen.getByLabelText("ชื่อบัญชี")).toHaveValue("เงินสด");
    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(navigate).toHaveBeenCalledWith("/");
    expect(readAccounts).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledOnce();
  });
});
