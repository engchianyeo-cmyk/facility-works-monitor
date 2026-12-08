import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getCurrentIdentity: mocks.identity }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
import { POST as nudge } from "@/app/api/work-orders/[id]/nudge/route";

const id = "10000000-0000-4000-8000-0000000000a1";
const params = { params: Promise.resolve({ id }) };
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const call = () => nudge(new NextRequest(`http://localhost/api/work-orders/${id}/nudge`, { method: "POST" }), params);

beforeEach(() => { vi.clearAllMocks(); mocks.identity.mockResolvedValue({ role: "supervisor", userId: "s1" }); });

describe("F2-77 tell the person who is blocking the Work Order", () => {
  it("refuses a signed-out person", async () => {
    mocks.identity.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("calls the database rule and reports who was told", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: true, person: "Farid Ismail (UAT)", role: "Checking Technician", action: "check the work and final cost, then endorse", already: false }, error: null });
    const response = await call();
    expect(mocks.rpc).toHaveBeenCalledWith("nudge_work_order_blocker", { p_work_order_id: id });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, person: "Farid Ismail (UAT)" });
  });
  it("passes a refusal through with its status (only approvers of the facility may tell)", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: { ok: false, code: "ACCESS_DENIED", message: "This Work Order is outside your permitted scope." }, error: null });
    const refused = await call();
    expect(refused.status).toBe(403);
    expect((await refused.json()).message).toContain("outside your permitted scope");
    mocks.rpc.mockResolvedValueOnce({ data: { ok: true, code: "NO_PERSON", person: null, message: "Nobody is blocking this Work Order: it is waiting for an Approver to review it." }, error: null });
    const nobody = await call();
    expect(nobody.status).toBe(200);
    expect((await nobody.json()).code).toBe("NO_PERSON");
  });
  it("the rules live in the database: the blocker is the quotation drafter, the checker, or the drafter of the Draft", () => {
    const migration = read("supabase/migrations/20261215160000_tell_the_blocker.sql");
    for (const text of ["function public.work_order_blocker", "function public.nudge_work_order_blocker", "approval_facility_permitted",
      "work_order_endorsement_missing(w.id,'review')", "submit the after-the-fact quotation", "notify_checker_endorsement_superseded"]) expect(migration).toContain(text);
    expect(migration).toContain("interval '30 minutes'");
    expect(read("supabase/bootstrap/fresh-install-manifest.txt")).toContain("supabase/migrations/20261215160000_tell_the_blocker.sql");
  });
  it("the button is shown to approvers beside the blocked box, and never to a Technician", () => {
    expect(read("components/work-orders/work-order-actions.tsx")).toContain("props.canNudge && <TellBlocker");
    expect(read("app/work-orders/[id]/page.tsx")).toContain('canNudge={isApprovalAuthority(identity.role) && !["closed", "cancelled"].includes(status)}');
    expect(read("components/work-orders/tell-blocker.tsx")).toContain("/api/work-orders/${workOrderId}/nudge");
    expect(read("lib/notices.ts")).toContain("work_order_nudge");
  });
});
