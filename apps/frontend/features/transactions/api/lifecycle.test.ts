import { expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import { deleteTransaction, undoTransaction, isDeleteResponse, isUndoToken } from "./lifecycle";
import { detail } from "@/features/transactions/edit/fixtures.test-support";

it("validates canonical capability and expiry and sends protected mutations without creation idempotency", async () => {
  const result = { undoToken: "A".repeat(43), undoExpiresAt: "2026-10-07T12:00:10Z", serverTime: "2026-10-07T12:00:00Z" };
  expect(isDeleteResponse(result)).toBe(true);
  for (const token of ["A".repeat(42), "A".repeat(42) + "B", "A".repeat(43) + "=", "A".repeat(43) + "\n"]) expect(isUndoToken(token)).toBe(false);
  expect(isDeleteResponse({ ...result, undoExpiresAt: "invalid" })).toBe(false);
  expect(isDeleteResponse({ ...result, serverTime: undefined })).toBe(false);
  expect(isDeleteResponse({ ...result, serverTime: "invalid" })).toBe(false);
  const requestJSON = vi.fn().mockResolvedValueOnce({ ...result, private: "secret" }).mockResolvedValueOnce({ ...detail, version: 3 });
  expect(await deleteTransaction(detail.id, 1, undefined, { requestJSON })).toEqual(result);
  expect(requestJSON.mock.calls[0]).toEqual([`/api/transactions/${detail.id}`, expect.objectContaining({ method: "DELETE", body: { version: 1 }, session: "required" })]);
  await undoTransaction(result.undoToken, undefined, { requestJSON });
  expect(requestJSON.mock.calls[1]).toEqual(["/api/transactions/undo", expect.objectContaining({ method: "POST", body: { undoToken: result.undoToken }, session: "required" })]);
  expect(requestJSON.mock.calls.every(([, request]) => !("idempotencyKey" in request))).toBe(true);
});
it("rejects conflict representations from a different transaction", async () => {
  const requestJSON = vi.fn().mockRejectedValue(APIError.http(409, "RESOURCE_CONFLICT", {}, undefined, undefined, { ...detail, id: "ffffffff-ffff-ffff-ffff-ffffffffffff" }));
  await expect(deleteTransaction(detail.id, 1, undefined, { requestJSON })).rejects.toMatchObject({ kind: "protocol" });
});
