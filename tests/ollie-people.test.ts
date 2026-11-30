import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { facilitiesNamed, peopleIntent, rosterReadiness } from "@/lib/help/people";
import { guideForPath, searchHelp, stepsFor } from "@/lib/help/guide-content";
import { asksAboutSla } from "@/lib/help/sla-answer";

/** Ollie (owner, 23 Nov 2026): "who are the users in Facility 2?" answered from the facility's staff list. */
describe("Ollie answers who works at a facility", () => {
  it("recognises questions about people, roles and on call", () => {
    expect(peopleIntent("who are the users in Facility 2?")).toEqual({ roles: [], onCall: false, rosterHelp: false });
    expect(peopleIntent("Who is the supervisor at Facility One")).toEqual({ roles: ["supervisor"], onCall: false, rosterHelp: false });
    expect(peopleIntent("list the technicians")).toEqual({ roles: ["technician"], onCall: false, rosterHelp: false });
    expect(peopleIntent("who is on call tonight?")?.onCall).toBe(true);
    expect(peopleIntent("facility manager phone number")?.roles).toEqual(["facility_manager"]);
    expect(peopleIntent("how do I approve a work order")).toBeNull();
    expect(peopleIntent("where is the chiller room")).toBeNull();
    // Owner, 29 Nov 2026
    expect(peopleIntent("Who is on roster today for Fcility 2?")?.onCall).toBe(true);
    expect(peopleIntent("who is on shift tonight")?.onCall).toBe(true);
    expect(peopleIntent("who is the super administrator?")?.roles).toEqual(["administrator"]);
    expect(peopleIntent("who is the facility administrator")?.roles).toEqual(["facility_administrator"]);
  });
  it("finds the facility named, or all", () => {
    const facilities = [{ name: "Facility One", code: "UAT-FAC-001" }, { name: "Facility 2 — Pharma Warehouse", code: "F2-PW" }];
    expect(facilitiesNamed("who are the users in Facility 2?", facilities).map((f) => f.code)).toEqual(["F2-PW"]);
    expect(facilitiesNamed("staff at facility 1", facilities).map((f) => f.code)).toEqual(["UAT-FAC-001"]);
    expect(facilitiesNamed("who is the supervisor", facilities)).toHaveLength(2);
    expect(facilitiesNamed("Who is on roster today for Fcility 2?", facilities).map((f) => f.code)).toEqual(["F2-PW"]);
  });
  it("reads the staff list as the signed-in person and shows it in the help panel", () => {
    const route = readFileSync("app/api/assistant/people/route.ts", "utf8");
    expect(route).toContain('rpc("visible_facility_memberships")');
    expect(route).toContain("facilityScope(supabase, identity)");
    expect(readFileSync("components/help/help-panel.tsx", "utf8")).toContain('data-testid="ollie-people"');
  });
});

/** Ollie (owner, 29 Nov 2026): "can you share the SLA for facility one?" */
describe("Ollie answers with the approved SLA times", () => {
  it("recognises SLA questions", () => {
    for (const q of ["can you share the SLA for facility one?", "what is the response time for a critical fault", "service level for Facility 2"]) expect(asksAboutSla(q)).toBe(true);
    for (const q of ["who is on call", "how do I approve a work order"]) expect(asksAboutSla(q)).toBe(false);
    expect(readFileSync("app/api/assistant/sla/route.ts", "utf8")).toContain("the standard SLA applies");
  });
});

describe("Ollie helps the Facility Manager make the roster (owner, 29 Nov 2026)", () => {
  it("recognises roster help questions", () => {
    expect(peopleIntent("Is my facility ready for a roster?")?.rosterHelp).toBe(true);
    expect(peopleIntent("I can't make the roster for Facility One")?.rosterHelp).toBe(true);
    expect(peopleIntent("how do I assign shifts manually")?.rosterHelp).toBe(true);
    expect(peopleIntent("who is on roster today for Facility 2?")?.rosterHelp).toBe(false);
  });
  it("checks whether a facility has enough people", () => {
    expect(rosterReadiness(4, 8, null)).toMatchObject({ ready: true });
    const one = rosterReadiness(1, 2, null);
    expect(one.ready).toBe(false);
    expect(one.text).toContain("3 more Supervisors and 6 more Technicians");
    expect(one.text).toContain("Roster this facility by hand");
    expect(rosterReadiness(1, 2, "manual").text).toContain("Manual");
  });
  it("explains the Duty roster page and its refusals", () => {
    const guide = guideForPath("/roster");
    expect(guide?.id).toBe("roster");
    expect(stepsFor(guide!, "facility_manager").join(" ")).toContain("Stop automatic roster");
    expect(stepsFor(guide!, "technician").join(" ")).toContain("on duty now");
    expect(searchHelp("it says two shifts back to back").map((f) => f.id)).toContain("roster-back-to-back");
    expect(searchHelp("roster will not save", "facility_manager").map((f) => f.id)).toContain("roster-wont-save");
    expect(searchHelp("manual or automatic roster").map((f) => f.id)).toContain("roster-manual-automatic");
  });
});

describe("Ollie explains the planned maintenance setting (owner, 30 Nov 2026)", () => {
  it("answers what the settings mean and who changes them", () => {
    expect(searchHelp("what does plan only and full mean").map((f) => f.id)).toContain("pm-settings");
    expect(searchHelp("who can change the planned maintenance setting").map((f) => f.id)).toContain("pm-settings-who");
    expect(searchHelp("no manual filed").map((f) => f.id)).toContain("om-manual");
    const plan = guideForPath("/maintenance-plan");
    expect(stepsFor(plan!, "facility_manager").join(" ")).toContain("Super-Administrator is told");
  });
});

describe("Printing and what Technicians can open (owner, 30 Nov 2026)", () => {
  it("answers how to print and where the manual and SLA are", () => {
    expect(searchHelp("how do I print the weekly tasks").map((f) => f.id)).toContain("print");
    expect(searchHelp("where is the sla and the manual", "technician").map((f) => f.id)).toContain("tech-manual-sla");
  });
  it("puts Print on the Maintenance plan, the Daily round and the Duty roster, and leaves the menus off the paper", () => {
    const read = (path: string) => readFileSync(path, "utf8");
    expect(read("components/maintenance-plan/maintenance-plan-board.tsx")).toContain("<PrintButton");
    expect(read("app/daily-round/page.tsx")).toContain("Print checklist (paper form)");
    expect(read("app/roster/page.tsx")).toContain("Print this week");
    expect(read("components/site-header.tsx")).toContain("print:hidden");
  });
});

describe("Ollie brings back today's Daily round (owner, 30 Nov 2026)", () => {
  it("recognises questions about the Daily round or the daily checklist", async () => {
    const { asksAboutDailyRound } = await import("@/lib/help/daily-round-answer");
    expect(asksAboutDailyRound("bring me the daily checklist which was done halfway")).toBe(true);
    expect(asksAboutDailyRound("where is my daily round")).toBe(true);
    expect(asksAboutDailyRound("open today's routine check")).toBe(true);
    expect(asksAboutDailyRound("who is on duty")).toBe(false);
  });
  it("shows a link to the round with its progress", () => {
    const panel = readFileSync("components/help/help-panel.tsx", "utf8");
    expect(panel).toContain('data-testid="ollie-daily-round"');
    expect(readFileSync("app/api/assistant/daily-round/route.ts", "utf8")).toContain("/daily-round?facility=");
  });
});

describe("Checklists and faults (M42, owner 30 Nov 2026)", () => {
  it("Ollie explains out-of-range readings, reporting a fault and the record", () => {
    expect(searchHelp("the reading is outside the range").map((f) => f.id)).toContain("round-out-of-range");
    expect(searchHelp("how do I report a fault from the daily round").map((f) => f.id)).toContain("round-fault");
    expect(searchHelp("is the daily round a work order").map((f) => f.id)).toContain("round-is-not-work-order");
    expect(stepsFor(guideForPath("/daily-round")!, "technician").join(" ")).toContain("Report this fault");
  });
  it("the checklist reports faults in place and shows the weekly checks", () => {
    expect(readFileSync("components/daily-round/round-checklist.tsx", "utf8")).toContain("<FaultReport");
    expect(readFileSync("components/daily-round/weekly-checklist.tsx", "utf8")).toContain("<FaultReport");
    expect(readFileSync("app/daily-round/page.tsx", "utf8")).toContain("This week&apos;s checks");
    expect(readFileSync("app/work-orders/[id]/page.tsx", "utf8")).toContain('data-testid="raised-from-round"');
  });
});

describe("Ollie coordinates faults from the round (owner, 30 Nov 2026)", () => {
  it("recognises questions about today's faults and the weekly checks", async () => {
    const { asksAboutDailyRound } = await import("@/lib/help/daily-round-answer");
    expect(asksAboutDailyRound("what faults were raised today")).toBe(true);
    expect(asksAboutDailyRound("open the weekly checks")).toBe(true);
    expect(readFileSync("components/help/help-panel.tsx", "utf8")).toContain("not reported as a fault yet");
  });
});
