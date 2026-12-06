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
    expect(readFileSync("app/daily-round/page.tsx", "utf8")).toContain("This week's checks");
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

describe("Shift duties (M43, owner 30 Nov 2026)", () => {
  it("Ollie explains requests, approvals, handover and who is called in an emergency", () => {
    expect(searchHelp("how do I ask for leave").map((f) => f.id)).toContain("shift-request");
    expect(searchHelp("who approves a swap request").map((f) => f.id)).toContain("shift-request-approve");
    expect(searchHelp("how do I hand over a job to the next shift").map((f) => f.id)).toContain("shift-handover");
    expect(searchHelp("who is called for an emergency").map((f) => f.id)).toContain("emergency-duty");
    expect(stepsFor(guideForPath("/roster")!, "technician").join(" ")).toContain("Request a change");
  });
  it("routes every step through the database", () => {
    const read = (p: string) => readFileSync(p, "utf8");
    const request = read("app/api/roster/request/route.ts");
    for (const rpc of ["request_shift_change", "respond_shift_change", "decide_shift_change", "withdraw_shift_change"]) expect(request).toContain(`"${rpc}"`);
    const handover = read("app/api/work-orders/[id]/handover/route.ts");
    expect(handover).toContain('"handover_work_order"');
    expect(handover).toContain('"accept_work_order_handover"');
    expect(read("lib/roster-handover.ts")).toContain('"roster_auto_handover"');
    expect(read("app/work-orders/[id]/page.tsx")).toContain("<HandoverPanel");
    expect(read("app/roster/page.tsx")).toContain("<RequestsPanel");
  });
});

/** UAT 1 Dec 2026 (owner): Stop Ollie talking, the recommended duty Technician, the Weekly checks tab. */
describe("Stop talking, recommended Technician and weekly review (UAT 1 Dec 2026)", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  it("answers the new questions", () => {
    expect(searchHelp("how do I stop Ollie talking", "technician")[0]?.id).toBe("ollie-stop-talking");
    expect(searchHelp("who should I assign the work order to", "facility_manager")[0]?.id).toBe("assign-recommended");
    expect(searchHelp("where can I review this week's checklist", "facility_manager")[0]?.id).toBe("round-weekly-review");
  });
  it("shows a Stop button while Ollie talks", () => {
    expect(read("components/help/help-panel.tsx")).toContain("<OllieStop");
    expect(read("components/help/ollie-stop.tsx")).toContain("Stop {name} talking");
    expect(read("lib/help/ollie-voice.ts")).toContain("announceSpeaking(false)");
  });
  it("recommends the duty Technician and asks the manager to assign, not to accept", () => {
    expect(read("components/work-orders/work-order-assignment.tsx")).toContain('data-testid="recommended-technician"');
    expect(read("components/work-orders/technician-picker.tsx")).toContain("Recommended: on duty now");
    expect(read("app/work-orders/[id]/page.tsx")).toContain('"Assign a Technician"');
    expect(read("supabase/migrations/20261202120000_shift_duties.sql")).toContain("'work_order_technician_assigned', false, true, actor_id");
  });
  it("gives the weekly checks their own tab", () => {
    expect(read("app/daily-round/page.tsx")).toContain('data-testid="weekly-tab"');
  });
});

describe("Planned visit links to its Work Order (UAT 1 Dec 2026)", () => {
  it("reads the visit's Work Order from the list the database returns", () => {
    const data = readFileSync("lib/maintenance/data.ts", "utf8");
    expect(data).toContain("work_order:linkedWorkOrder(");
    expect(readFileSync("app/work-orders/[id]/page.tsx", "utf8")).toContain("a broken link (e.g. /work-orders/undefined)");
  });
});

describe("Tell the assigned Technician on WhatsApp (UAT 1 Dec 2026)", () => {
  it("offers a WhatsApp message the manager sends himself; FMWorks does not connect to WhatsApp", () => {
    const tell = readFileSync("components/work-orders/whatsapp-tell.tsx", "utf8");
    expect(tell).toContain("https://wa.me/?text=");
    expect(readFileSync("components/work-orders/work-order-assignment.tsx", "utf8")).toContain("<WhatsAppTell");
    expect(readFileSync("components/work-orders/technician-picker.tsx", "utf8")).toContain("<WhatsAppTell");
    expect(searchHelp("can I tell the technician on whatsapp", "facility_manager").slice(0, 2).map((f) => f.id)).toContain("assign-recommended");
  });
});

describe("Contact a colleague from Our team (UAT 1 Dec 2026; email instead of WhatsApp, owner 6 Dec 2026)", () => {
  it("shows Send email (not WhatsApp) and still formats numbers for the on-hold WhatsApp option", async () => {
    expect(readFileSync("app/facility-team/page.tsx", "utf8")).not.toContain("<MessageStaff");
    expect(readFileSync("app/facility-team/page.tsx", "utf8")).toContain("Send email");
    const { whatsappNumber } = await import("@/components/facility-team/message-staff");
    expect(whatsappNumber("9123 4567")).toBe("6591234567");
    expect(whatsappNumber("+65 8123 4567")).toBe("6581234567");
    expect(whatsappNumber(null)).toBeNull();
    expect(searchHelp("send a whatsapp message to a technician", "supervisor")[0]?.id).toBe("message-staff");
  });
});

describe("Managers assign, they do not accept an unassigned job (UAT 1 Dec 2026)", () => {
  it("hides Accept assignment from the Facility Manager on an unassigned job", () => {
    expect(readFileSync("app/work-orders/[id]/page.tsx", "utf8")).toContain('needsTechnician && ["facility_manager", "approver", "administrator"].includes(identity.role)');
  });
});

describe("Job checklist on planned maintenance Work Orders (M44, UAT 1 Dec 2026)", () => {
  it("shows the checklist, gates completion and is part of the walk-through", async () => {
    const page = readFileSync("app/work-orders/[id]/page.tsx", "utf8");
    expect(page).toContain("<JobChecklist");
    expect(page).toContain("Job checklist: ${checklistLeft} item");
    expect(readFileSync("app/api/work-orders/[id]/transition/route.ts", "utf8")).toContain('"CHECKLIST_INCOMPLETE"');
    expect(readFileSync("app/maintenance/[id]/page.tsx", "utf8")).toContain("<ChecklistEditor");
    const { workOrderTour } = await import("@/lib/help/work-order-tour");
    expect(workOrderTour("in_progress", "technician", true, true).map((s) => s.title)).toContain("Work through the job checklist");
    expect(workOrderTour("in_progress", "technician", true, false).map((s) => s.title)).not.toContain("Work through the job checklist");
    expect(searchHelp("how do I do the job checklist", "technician")[0]?.id).toBe("job-checklist");
  });
  it("checks readings against the Normal range", async () => {
    const { outOfRange, normalText, missingCount } = await import("@/lib/job-checklist");
    const item = { reading_unit: "kV", reading_min: 40, reading_max: null };
    expect(normalText(item)).toBe("40 kV or more");
    expect(outOfRange(item, 35)).toBe(true);
    expect(outOfRange(item, 52)).toBe(false);
    expect(missingCount([{ id: "a", active: true } as never, { id: "b", active: true } as never], [{ item_id: "a" } as never])).toBe(1);
  });
});

describe("Guide to mark the location on the drawing (UAT 1 Dec 2026)", () => {
  it("shows a 4-step guide by the drawing tools and answers the question", async () => {
    expect(readFileSync("components/work-orders/drawing-markup-editor.tsx", "utf8")).toContain("How to mark the location (4 steps)");
    expect(searchHelp("how do I mark the location on the drawing", "technician")[0]?.id).toBe("mark-location");
    const { workOrderTour } = await import("@/lib/help/work-order-tour");
    expect(workOrderTour("draft", "technician", true).find((s) => s.title === "3 · Mark the location")?.text).toContain("★ Location star");
  });
});

describe("Ollie names the drawing that shows a place (UAT 1 Dec 2026)", () => {
  const D = [
    { id: "1", code: "PB-001", title: "Site Plan", revision: "P3" },
    { id: "2", code: "PB-101", title: "Level 1 (1st Storey) - Warehouse, Receiving and Dispatch", revision: "P3" },
    { id: "3", code: "PB-102", title: "Level 1 Mezzanine - Offices, Vaults and FM Workshop", revision: "P3" },
    { id: "4", code: "PB-103", title: "Level 2 (2nd Storey) - Warehouse and Cold Rooms", revision: "P3" },
    { id: "6", code: "PB-105", title: "Roof Plan", revision: "P3" },
    { id: "7", code: "PB-201", title: "Sections A-A", revision: "P3" },
  ];
  it("finds the floor plan from the room number or the area's level", async () => {
    const { drawingForPlace, placeTerms } = await import("@/lib/help/places");
    expect(placeTerms("Which drawing shows the location of the Main LV Switch Room & Substation")).toEqual(["main", "switch", "substation"]);
    expect(drawingForPlace({ text: "1.13 Main LV Switch Room & Substation" }, D)?.code).toBe("PB-101");
    expect(drawingForPlace({ code: "M1-13", level: "1st Storey mezzanine" }, D)?.code).toBe("PB-102");
    expect(drawingForPlace({ code: "2-07", level: "2nd Storey" }, D)?.code).toBe("PB-103");
    expect(drawingForPlace({ reference: "PB-001", code: "X" }, D)?.code).toBe("PB-001");
    expect(drawingForPlace({ text: "Pump room" }, D)).toBeNull();
    expect(readFileSync("components/help/help-panel.tsx", "utf8")).toContain("Shown on drawing {drawing.code}");
  });
});

describe("Facility readiness (Release 3 / M45)", () => {
  const base = {
    ok: true, facility_id: "f2", code: "F2", name: "Facility 2", staff: { facility_manager: 1, supervisor: 4, technician: 8, finance: 1 },
    staff_without_mobile: 0, areas: 110, areas_hidden: 17, areas_with_level: 102, areas_placed: 0, drawings: 14, assets: 73, assets_critical: 22,
    assets_without_room: 0, assets_with_manual: 0, critical_without_manual: 22, tasks: 85, critical_without_task: 0, tasks_with_checklist: 2,
    daily_round_enabled: true, round_items: 42, round_readings_without_range: 2, roster: { mode: "automatic", technicians: 8 }, sla_agreements: 1, sla_own: 1,
    pm_mode: "full_critical", designated_approver: true,
  };
  it("lights each check red, amber or green with where to fix it", async () => {
    const { readinessChecks, readinessSummary } = await import("@/lib/facility-readiness");
    const checks = readinessChecks(base as never);
    const light = (key: string) => checks.find((c) => c.key === key)?.light;
    expect(light("staff")).toBe("green");
    expect(light("manuals")).toBe("amber");
    expect(light("round")).toBe("amber");
    expect(light("roster")).toBe("green");
    expect(readinessChecks({ ...base, roster: null, drawings: 0 } as never).filter((c) => c.light === "red").map((c) => c.key)).toEqual(["drawings", "roster"]);
    expect(readinessSummary(readinessChecks({ ...base, roster: null } as never)).text).toMatch(/^Not ready yet: 1 must be fixed/);
    expect(checks.every((c) => c.light === "green" || c.fix)).toBe(false); // rooms-on-drawings has no fix link for a Facility Manager
  });
  it("Ollie answers 'Is my facility ready?' (not the roster question)", async () => {
    const { asksAboutFacilityReadiness } = await import("@/lib/facility-readiness");
    expect(asksAboutFacilityReadiness("Is my facility ready?")).toBe(true);
    expect(asksAboutFacilityReadiness("what is missing in our facility set up")).toBe(true);
    expect(asksAboutFacilityReadiness("is my facility ready for the roster?")).toBe(false);
    expect(searchHelp("Is my facility ready?", "facility_manager")[0]?.id).toBe("facility-ready");
    expect(searchHelp("how do I hide a room", "facility_manager")[0]?.id).toBe("hide-area");
    expect(readFileSync("components/help/help-panel.tsx", "utf8")).toContain('data-testid="ollie-readiness"');
    expect(readFileSync("components/site-header.tsx", "utf8")).toContain('href="/facility-readiness"');
  });
});

describe("Printable job checklist form (UAT 1 Dec 2026)", () => {
  it("offers a form to print and fill in on site, with readings, OK / Not OK, remarks and sign-off", () => {
    const page = readFileSync("app/work-orders/[id]/checklist/page.tsx", "utf8");
    for (const text of ["Reading", "OK / Not OK", "Remarks", "Licensed Electrical Worker (LEW)", "Checking Technician"]) expect(page).toContain(text);
    expect(readFileSync("components/work-orders/job-checklist.tsx", "utf8")).toContain('data-testid="checklist-form-link"');
  });
});

describe("Upload sheets (Release 3 part 2 / M46)", () => {
  it("reads CSV, semicolons and cells pasted from Excel, with quotes", async () => {
    const { parseSheet, sheetRows, specFor, templateCsv } = await import("@/lib/sheet-import");
    expect(parseSheet('﻿area_code,name,level\r\n1-13,"Main LV Switch Room & Substation",1st Storey\r\n')).toEqual([["area_code", "name", "level"], ["1-13", "Main LV Switch Room & Substation", "1st Storey"]]);
    expect(parseSheet("area_code;name\n2-07;Chiller Room 1 (2-8 °C)")[1]).toEqual(["2-07", "Chiller Room 1 (2-8 °C)"]);
    expect(parseSheet("check\titem\tunit\nChiller 1\tSupply, chilled water\t°C")[1]).toEqual(["Chiller 1", "Supply, chilled water", "°C"]);
    expect(parseSheet('a,b\n"say ""hi""",x')[1]).toEqual(['say "hi"', "x"]);
    const rooms = specFor("rooms")!;
    expect(sheetRows(rooms, parseSheet("Area Code,Name,Level,Colour\n1-13,Switch Room,1st Storey,red")).rows).toEqual([{ area_code: "1-13", name: "Switch Room", level: "1st Storey" }]);
    expect(sheetRows(rooms, parseSheet("name\nSwitch Room")).problems[0]).toMatch(/^Missing column: area_code/);
    expect(templateCsv(specFor("tasks")!).split("\r\n")[0]).toContain("asset_tag,title,scope");
    expect(searchHelp("how do I upload an excel sheet of equipment", "supervisor")[0]?.id).toBe("upload-sheet");
  });
});

describe("Managers see only their own facility's Technicians (UAT 1 Dec 2026)", () => {
  it("filters the Operations team and the Home people counts to the viewer's facilities, with the duty roster first", () => {
    const ops = readFileSync("app/operations/page.tsx", "utf8");
    expect(ops).toContain('identity.role === "administrator" || (facilityIdsOf.get(profile.id) ?? []).some((id) => myFacilityIds.has(id))');
    expect(ops).toContain("On duty now (Duty roster");
    expect(readFileSync("app/page.tsx", "utf8")).toContain("colleagues.has(p.id)");
  });
});

describe("Staff posts on Our team (UAT 1 Dec 2026)", () => {
  it("shows the post (e.g. Facility 2 - Technician 1) under the name when it differs", () => {
    expect(readFileSync("lib/facility-team.ts", "utf8")).toContain("staff_label");
    expect(readFileSync("app/facility-team/page.tsx", "utf8")).toContain('data-testid="staff-post"');
  });
});
