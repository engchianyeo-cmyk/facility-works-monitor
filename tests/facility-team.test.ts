import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("D-64 facility staffing structure", () => {
  it("shows a facility only to its own staff, or the Super-Administrator", () => {
    const lib = read("lib/facility-team.ts");
    expect(lib).toContain('import "server-only"');
    // 21 Nov 2026 (D-72): the service key cannot read facility_memberships; read as the signed-in person.
    expect(lib).toContain('supabase.rpc("visible_facility_memberships")');
    expect(lib).not.toContain('from("facility_memberships")');
    expect(lib).toContain('viewer.role === "administrator" ? await siteQuery : mine.length ? await siteQuery.in("id", mine)');
    // D-64 showed no emails; owner, 6 Dec 2026 (F2-41): "include the personnel's respective emails". Still only for
    // the facilities the viewer is on the staff of (checked above).
    expect(lib).toContain("email: p.email ?? null");
  });

  it("lays out the chain from Facility Administrator to Technicians with Approver and Finance alongside", () => {
    const lib = read("lib/facility-team.ts");
    expect(lib).toContain('const CHAIN = ["facility_administrator", "facility_manager", "supervisor", "technician"]');
    expect(lib).toContain('const SIDE = ["approver", "finance"]');
    const page = read("app/facility-team/page.tsx");
    expect(page).toContain('redirect("/login?next=/facility-team")');
    expect(page).toContain("Alongside");
    expect(read("components/site-header.tsx")).toContain('href="/facility-team"');
  });
});
