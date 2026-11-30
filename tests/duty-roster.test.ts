import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ identity: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentIdentity: mocks.identity }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc: mocks.rpc }) }));
import { POST } from "@/app/api/roster/setup/route";
import { POST as MODE } from "@/app/api/roster/mode/route";
import { POST as SHIFT } from "@/app/api/roster/shift/route";
import { addDays, dayLabel, mondayOf, timeLabel } from "@/lib/roster";

const facility = "22222222-2222-4222-8222-222222222222";
const request = (body: unknown) => new Request("http://localhost/api/roster/setup", { method: "POST", body: JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); mocks.identity.mockResolvedValue({ userId: "u", role: "facility_manager" }); mocks.rpc.mockResolvedValue({ data: { ok: true }, error: null }); });

describe("M41 duty roster set-up", () => {
  it("asks a signed-out visitor to sign in", async () => {
    mocks.identity.mockResolvedValue(null);
    expect((await POST(request({}))).status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("passes the crews and Technicians to the audited function", async () => {
    const body = { facility_id: facility, start: "2026-11-30", supervisors: ["s1", "s2", "s3", "s4"], technicians: ["t1", "t2", "t3", "t4"], reason: "trial roster" };
    expect((await POST(request(body))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("set_facility_roster", { p_facility_id: facility, p_start: "2026-11-30", p_supervisors: ["s1", "s2", "s3", "s4"], p_technicians: ["t1", "t2", "t3", "t4"], p_reason: "trial roster" });
  });
  it("shows the database's reason when it refuses", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, code: "ACCESS_DENIED", message: "The Facility Manager, the Facility Administrator or the Super-Administrator sets up the roster." }, error: null });
    const response = await POST(request({ facility_id: facility }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/Facility Manager/);
  });
  it("does not expose database transport errors", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "private details" } });
    const response = await POST(request({ facility_id: facility }));
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain("private details");
  });
});

describe("M41 Manual roster and shifts set by hand", () => {
  it("switches the roster mode through the audited function", async () => {
    expect((await MODE(request({ facility_id: facility, mode: "manual", reason: "I will plan the shifts" }))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("set_roster_mode", { p_facility_id: facility, p_mode: "manual", p_reason: "I will plan the shifts" });
  });
  it("assigns one shift", async () => {
    const body = { facility_id: facility, date: "2026-12-02", kind: "night", supervisor_id: "s2", technicians: ["t3", "t4"], reason: "swap" };
    expect((await SHIFT(request(body))).status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("assign_roster_shift", { p_facility_id: facility, p_date: "2026-12-02", p_kind: "night", p_supervisor_id: "s2", p_technicians: ["t3", "t4"], p_reason: "swap" });
  });
  it("clears a shift when no one is chosen", async () => {
    await SHIFT(request({ facility_id: facility, date: "2026-12-02", kind: "day", supervisor_id: null, technicians: [], reason: "not needed" }));
    expect(mocks.rpc).toHaveBeenCalledWith("assign_roster_shift", expect.objectContaining({ p_supervisor_id: null, p_technicians: [] }));
  });
  it("explains a refused shift (back to back)", async () => {
    mocks.rpc.mockResolvedValue({ data: { ok: false, code: "VALIDATION_ERROR", message: "Technician 3 would work two shifts back to back (24 hours without rest)." }, error: null });
    const response = await SHIFT(request({ facility_id: facility }));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/back to back/);
  });
});

describe("M41 roster dates (Singapore)", () => {
  it("finds the Monday of a week", () => {
    expect(mondayOf("2026-12-03")).toBe("2026-11-30");
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
  });
  it("adds days across a month end", () => expect(addDays("2026-11-30", 7)).toBe("2026-12-07"));
  it("labels days and shift times in Singapore time", () => {
    expect(dayLabel("2026-11-30")).toMatch(/Mon/);
    expect(timeLabel("2026-11-30T11:00:00Z")).toBe("19:00");
  });
});
