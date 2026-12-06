import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ getCurrentIdentity: vi.fn(), createClient: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentIdentity: mocks.getCurrentIdentity }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { POST } from "@/app/api/work-orders/[id]/duplicate/route";
const context = { params: Promise.resolve({ id: "22222222-2222-4222-8222-222222222222" }) };
const plannedMessage = "Planned maintenance jobs come only from the maintenance plan, with their checklist; they cannot be copied.";
function clientWithOrder(order: { pm_occurrence_id: string | null } | null) {
  const maybeSingle = vi.fn().mockResolvedValue({ data: order, error: null });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  const rpc = vi.fn();
  return { client: { from, rpc }, from, select, eq, maybeSingle, rpc };
}
beforeEach(() => { vi.clearAllMocks(); mocks.getCurrentIdentity.mockResolvedValue({ userId: "actor", role: "reviewer" }); });
describe("POST duplicate", () => {
  test("returns a new draft with provenance", async () => {
    const { client, rpc } = clientWithOrder({ pm_occurrence_id: null });
    rpc.mockResolvedValue({ data: { ok: true, work_order: { id: "new", status: "draft", duplicated_from_id: "source" } }, error: null });
    mocks.createClient.mockResolvedValue(client);
    const response = await POST(new NextRequest("http://localhost/duplicate", { method: "POST" }), context);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: { status: "draft", duplicated_from_id: "source" } });
    expect(rpc).toHaveBeenCalledWith("duplicate_work_order", { p_work_order_id: "22222222-2222-4222-8222-222222222222" });
  });
  test("refuses a planned maintenance job before calling the copy function", async () => {
    const { client, rpc } = clientWithOrder({ pm_occurrence_id: "occurrence-1" });
    mocks.createClient.mockResolvedValue(client);
    const response = await POST(new NextRequest("http://localhost/duplicate", { method: "POST" }), context);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "VALIDATION_ERROR", message: plannedMessage });
    expect(rpc).not.toHaveBeenCalled();
  });
  test("says not found when the Work Order is not visible", async () => {
    const { client } = clientWithOrder(null);
    mocks.createClient.mockResolvedValue(client);
    const response = await POST(new NextRequest("http://localhost/duplicate", { method: "POST" }), context);
    expect(response.status).toBe(404);
  });
});
