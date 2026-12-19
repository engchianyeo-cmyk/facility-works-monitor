import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { didYouMean, guideForPath, relatedFaqs, searchHelp, stageAdvice, starterQuestions } from "@/lib/help/guide-content";
import { placeAsked, roadAhead, workOrderTour } from "@/lib/help/work-order-tour";
import { asksAboutMyChecker, asksWhoOnJob, checkerSummary } from "@/lib/help/checker";
import { canTakeOver } from "@/lib/work-orders/permissions";
import { notOkFilter, type NotOkRow } from "@/lib/not-ok";
import { appointedTechniciansNext, nextStepKey, responsibilityFor, stepCoveredByReview, withReviewEndorsementDue } from "@/lib/work-orders/timeline-responsibility";
import { contractorPaymentExpected } from "@/lib/work-orders/timeline-payment-expected";
import { supersededPart } from "@/lib/notices";
import { durationText, eventLabel, financeNoticeLines, outcomeLine } from "@/lib/work-orders/job-report";
import { validateEvidenceFile } from "@/lib/evidence";
import { buildSystemPrompt } from "@/lib/assistant/prompt";

/**
 * Facility 2 UAT, 1-2 Dec 2026 (owner: "I would like to confirm that these mistakes are captured and made good in the
 * future before the app becomes live"). One guard per defect in docs/audit/FMWorks-Defect-Register.md, section
 * "Facility 2 UAT". If one of these fails, the same mistake is coming back.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const page = read("app/work-orders/[id]/page.tsx");

describe("F2-01/02 the right Technician can always do the work", () => {
  const base = { role: "technician" as const, actorId: "t1", status: "in_progress", assignedTechnicianId: "fm", holderRole: "facility_manager", facilityMember: true };
  it("a Technician of the facility may take over a job held by a manager", () => {
    expect(canTakeOver(base)).toBe(true);
  });
  it("but not a job held by another Technician, nor as its Checking Technician, nor from another facility", () => {
    expect(canTakeOver({ ...base, holderRole: "technician" })).toBe(false);
    expect(canTakeOver({ ...base, checkingTechnicianId: "t1" })).toBe(false);
    expect(canTakeOver({ ...base, facilityMember: false })).toBe(false);
    expect(canTakeOver({ ...base, role: "facility_manager" })).toBe(false);
  });
  it("F2-19: the duty Technician can take a job not yet started from a Technician who is off duty (M52)", () => {
    const off = { ...base, status: "approved", holderRole: "technician", assignedTechnicianId: "ahmad", actorId: "chandra", started: false, actorOnDuty: true, holderOnDuty: false };
    expect(canTakeOver(off)).toBe(true);
    // M63 (owner, 19 Dec 2026): a started job too, when its Lead is off duty.
    expect(canTakeOver({ ...off, started: true, status: "in_progress" })).toBe(true);
    expect(canTakeOver({ ...off, started: true, status: "in_progress", holderOnDuty: true })).toBe(false);
    expect(canTakeOver({ ...off, holderOnDuty: true })).toBe(false);
    expect(canTakeOver({ ...off, actorOnDuty: false })).toBe(false);
    expect(canTakeOver({ ...off, contractorOrTeam: true })).toBe(false);
    // M62 (owner, 13 Dec 2026): a Draft too.
    expect(canTakeOver({ ...off, status: "draft" })).toBe(true);
  });
  it("reads the holder's role from data a Technician can see (not other people's profiles)", () => {
    expect(page).toContain('supabase.rpc("visible_facility_memberships")');
    expect(page).not.toContain('from("profiles").select("role,display_name").eq("id", order.assigned_technician_id)');
    expect(page).toContain("<TakeOverJob");
  });
  it("managers are not offered Accept on an unassigned job (they assign a Technician)", () => {
    expect(page).toContain('allowedActions.filter((action) => action !== "accept" && action !== "accept_responsibility")');
  });
});

describe("F2-03/10 who does and who checks the job is always shown", () => {
  const header = read("components/work-orders/work-order-decision-header.tsx");
  it("names the Lead and Checking Technician and who is on duty now", () => {
    for (const text of ["Lead Technician (does the work):", "Checking Technician (checks and endorses):", "On duty now (", "not on this shift (specially appointed)"]) expect(header).toContain(text);
    expect(page).toContain("checking-technician-note");
    expect(read("components/work-orders/technician-endorsement.tsx")).toContain("checking-technician-name");
  });
  it("does not tell a Technician to start work that is already submitted", () => {
    expect(header).toContain("Your work is submitted.");
  });
});

describe("F2-06 the job checklist says how it is saved", () => {
  const checklist = read("components/work-orders/job-checklist.tsx");
  it("OK / Not OK is the save, and open items are easy to find", () => {
    for (const text of ["there is no other Save button", "Not saved yet: press OK or Not OK", "Not yet recorded", "Go to the next item not yet recorded"]) expect(checklist).toContain(text);
    expect(read("components/work-orders/work-order-actions.tsx")).toContain('if (item.startsWith("Job checklist")) return "#job-checklist";');
  });
});

describe("F2-07/08 the location is marked on the right plan and shown on the layout", () => {
  const drawings = read("components/work-order-drawings.tsx");
  it("opens on the plan of the job's floor and lets any plan be chosen for marking", () => {
    expect(drawings).toContain("drawingForPlace(");
    expect(drawings).toContain("Mark the location on this plan");
  });
  it("shows the saved star on the layout viewer", () => {
    expect(drawings).toContain("marker={markerFor(selectedDrawing.code)}");
    expect(drawings).toContain("★ Work Order location");
  });
});

describe("F2-13 reports are uploaded as PDF, and locked evidence explains itself", () => {
  it("a Word file is refused with 'save it as PDF first'", () => {
    const file = new File([new Uint8Array([80, 75, 3, 4])], "Annual report.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    expect(validateEvidenceFile(file, new Uint8Array([80, 75, 3, 4]))).toContain("Save it as PDF first");
  });
  it("a PDF report is accepted", () => {
    const bytes = new TextEncoder().encode("%PDF-1.4 report");
    expect(validateEvidenceFile(new File([bytes], "report.pdf", { type: "application/pdf" }), bytes)).toBeNull();
  });
  it("the locked Evidence box says how to add a missing document", () => {
    expect(page).toContain("Withdraw Completion for Correction");
  });
});

describe("F2-09/12 Ollie answers what the Facility 2 team asked", () => {
  const top = (question: string, role: string, id: string, within = 1) =>
    expect(searchHelp(question, role as never).slice(0, within).map((f) => f.id)).toContain(id);
  it("Technicians", () => {
    top("the duty technician cannot add photos", "technician", "take-over-job");
    top("Job checklist: 19 items not yet recorded", "technician", "checklist-not-recorded");
    top("is there a save button for the readings", "technician", "checklist-not-recorded");
    top("how to mark the location", "technician", "mark-location");
    top("the annual switchroom report cannot be submitted", "technician", "add-report-after-submit");
    top("why can't I upload a word document", "technician", "evidence-word-file");
  });
  it("Supervisors, Facility Managers and Approvers", () => {
    top("how do I approve the work order", "supervisor", "approve-work-order");
    top("how to review the completed work", "supervisor", "approve-as-completed");
    top("who should I assign the work order to", "facility_manager", "assign-recommended");
  });
  it("walks approvers through their own part", () => {
    const titles = workOrderTour("completed", "supervisor", true).map((s) => s.title);
    expect(titles).toContain("5 · Approve as Completed");
    expect(titles).toContain("2 · Checking Technician endorses first");
  });
  it("answers 'who is my Checking Technician?'", () => {
    expect(asksAboutMyChecker("Who is the Checking Technician for me when I am Technician 4?")).toBe(true);
    expect(asksAboutMyChecker("what does the checking technician do")).toBe(false);
    expect(checkerSummary({ asked: true, lead: [{ id: "w", number: "FW-1", title: "t", status: "assigned", checker: "Chandra Kumar (UAT)" }], checking: [], partner: null }))
      .toContain("your Checking Technician is Chandra Kumar (UAT)");
  });
});

/** Owner, 2 Dec 2026: "Train Ollie to be SMARTER" — other words, short forms, word endings and typing slips. */
describe("Ollie understands the team's own words", () => {
  const top = (question: string, role: string, id: string, within = 1) =>
    expect(searchHelp(question, role as never).slice(0, within).map((f) => f.id)).toContain(id);
  it("short forms and other words for the same thing", () => {
    top("how do i attach pictures to the job", "technician", "add-photos");
    top("tech cant add pics", "technician", "add-photos", 2);
    top("where to put the pin on the layout", "technician", "mark-location");
    top("unable to upload the word report", "technician", "evidence-word-file", 2);
    top("FM is the lead tech", "technician", "take-over-job", 3);
  });
  it("typing slips", () => {
    top("how to aprove the work order", "supervisor", "approve-work-order");
    top("how to record the values on the chekclist", "technician", "checklist-not-recorded", 2);
    top("insert before and after fotos", "technician", "add-photos");
  });
  it("everyday questions", () => {
    top("how do i start my job", "technician", "start-work");
    top("how do i endorse", "technician", "endorse-work");
    top("how to raise a new job", "technician", "raise-work-order");
  });
  it("still says nothing rather than a wrong answer", () => {
    expect(searchHelp("Is there a room to store morphine?")).toEqual([]);
    expect(searchHelp("zzzz qqqq")).toEqual([]);
  });
});

describe("F2-17 planned jobs say how often and for which equipment", () => {
  it("Ollie explains the title", () => {
    expect(searchHelp("what does weekly mean in the work order title", "technician").slice(0, 2).map((f) => f.id)).toContain("planned-job-title");
  });
});

/** Owner, 2 Dec 2026: "Educate Ollie to learn to be smart" — near answers offered, and teaching on the spot. */
describe("Ollie learns", () => {
  it("offers 'Did you mean' when nothing fits, but not on one shared word", () => {
    expect(didYouMean("approve completed job", "supervisor").map((f) => f.id)).toContain("approve-as-completed");
    expect(didYouMean("Is there a room to store morphine?")).toEqual([]);
  });
  it("does not mistake one real word for another ('vault' is not 'fault')", () => {
    expect(searchHelp("where is the vault key", "technician").map((f) => f.id)).not.toContain("raise-work-order");
  });
  it("lets the Facility Manager teach Ollie straight from the Help panel", () => {
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain("/administration/assistant?teach=");
    expect(panel).toContain("ollie-did-you-mean");
    expect(read("components/help/assistant-teaching.tsx")).toContain('id="teach"');
  });
});

/** Owner, 2 Dec 2026 20:25: "every test reading must be provided with a range. Hope this will be the last time." */
describe("F2-18 every reading has its Normal range", () => {
  it("the database refuses a reading without a range (M51)", () => {
    const m51 = read("supabase/migrations/20261210120000_reading_ranges_required.sql");
    expect(m51.match(/RANGE_REQUIRED/g)?.length).toBe(2);
  });
  it("no reading in the Facility 2 job checklists is without a range", () => {
    const rows = read("scripts/rollout/preview-f2-job-checklists-all-20261202.sql").split("\n").filter((line) => line.startsWith(" ('F2"));
    expect(rows.length).toBeGreaterThan(400);
    expect(rows.filter((line) => /,'[^',]+',null,null,'Normal/.test(line))).toEqual([]);
  });
});

/** Owner, 2 Dec 2026: "generate intelligent questions that users may ask" — every one has an answer (top two). */
describe("Ollie's question bank", () => {
  const bank: Array<[string, string, string]> = [
    ["How do I start the work on my job?", "technician", "start-work"],
    ["Who is my Checking Technician?", "technician", "tech2"],
    ["The duty technician cannot add photos", "technician", "take-over-job"],
    ["The lead technician is not on duty, can the duty technician take over?", "technician", "take-over-job"],
    ["It is in-house testing, how do I show no pricing is needed?", "technician", "in-house-no-cost"],
    ["What is the purpose of Duplicate as draft?", "technician", "duplicate-as-draft"],
    ["Where is the full report of this job for management?", "approver", "job-report"],
    ["How do I set up a new facility so work orders are created automatically?", "facility_manager", "new-facility-setup"],
    ["What documents does a new facility manager need to prepare?", "facility_manager", "new-facility-documents"],
    ["How do I prepare the equipment list for upload?", "supervisor", "equipment-schedule"],
    ["Can the app read the equipment off the layout drawings?", "facility_manager", "read-drawings-ai"],
    ["Is Finance informed by email when the work order is completed?", "approver", "finance-told-completed"],
    ["Which work orders have a job checklist?", "technician", "which-jobs-checklist"],
    ["Why is Submit Physical Completion greyed out?", "technician", "submit-greyed"],
    ["Why is the smoke exhaust fan work order necessary?", "technician", "why-smoke-exhaust-test"],
    ["Why do I have to scan a QR code or type the phone number for WhatsApp?", "supervisor", "whatsapp-assign"],
    ["How is the technician told about his job?", "supervisor", "whatsapp-assign"],
    ["What does Fire Code 2023 clause 7.4 say about smoke control?", "facility_manager", "why-smoke-exhaust-test"],
    ["Why is there no checklist on this fault work order?", "technician", "which-jobs-checklist"],
    ["Where are the job checklist items not yet recorded?", "technician", "checklist-not-recorded"],
    ["How do I mark the location on the drawing?", "technician", "mark-location"],
    ["A reading is outside the normal range on the checklist", "technician", "checklist-out-of-range"],
    ["How do I do the weekly sprinkler pump test?", "technician", "fire-pump-weekly"],
    ["How do I hand over a job to the next shift?", "technician", "shift-handover"],
    ["How do I approve the work order?", "supervisor", "approve-work-order"],
    ["Who should I assign the work order to?", "facility_manager", "assign-recommended"],
    ["Why does a planned job need approval?", "facility_manager", "planned-job-approval"],
    ["The work is Submitted for Review. What do I do?", "supervisor", "approve-as-completed"],
    ["Is my facility ready?", "facility_manager", "facility-ready"],
    ["How do I teach Ollie an answer?", "facility_manager", "teach-ollie"],
    ["How many quotations do I need?", "approver", "quotations-how-many"],
    ["Who is called when an emergency is reported?", "supervisor", "emergency-duty"],
    ["Finance can't confirm the invoice", "finance", "finance-cant-confirm"],
    ["The job is Completed but there is no invoice", "finance", "no-payment"],
    ["The app refuses my invoice number", "finance", "duplicate-reference"],
    ["How do I raise a new Work Order?", "initiator", "raise-work-order"],
    ["Something urgent broke. What do I do first?", "initiator", "emergency"],
    ["Whose turn is it on this Work Order?", "initiator", "who-acts"],
    ["what is the normal jockey pump cut in pressure", "technician", "fire-pump-weekly"],
    ["diesel fire pump battery voltage normal", "technician", "fire-pump-weekly"],
    ["why cant i save the checklist item", "supervisor", "reading-range-required"],
    ["who is facility 2 supervisor 1", "technician", "staff-names-posts"],
    ["why do names end with uat", "technician", "staff-names-posts"],
    ["who approves in facility 2", "supervisor", "planned-job-approval"],
    ["ollie did not know the answer", "facility_manager", "teach-ollie"],
    ["discharge pressure too low on checklist", "technician", "checklist-out-of-range"],
    ["how do i endorse the work", "technician", "endorse-work"],
    ["the report cannot be uploaded after submission", "technician", "add-report-after-submit"],
    ["how do i add before photos", "technician", "add-photos"],
    ["what does weekly mean in the title", "technician", "planned-job-title"],
    ["how do i set the normal range for a reading", "supervisor", "reading-range-required"],
    ["who checks my work", "technician", "tech2"],
  ];
  it.each(bank)("%s", (question, role, id) => {
    expect(searchHelp(question, role as never).slice(0, 2).map((f) => f.id)).toContain(id);
  });
  it("offers every role questions to try", () => {
    for (const role of ["technician", "supervisor", "finance", "initiator"]) expect(starterQuestions(role as never).length).toBeGreaterThan(2);
  });
});

/** F2-20 (owner, 3 Dec 2026): "Unable to inform that it is in-house testing and checking of the condition of the pumps and so no pricing is needed." */
describe("F2-20 in-house work says no cost plainly", () => {
  const editor = read("components/work-orders/actual-cost-editor.tsx");
  const workspace = read("components/work-orders/release-one-workspace.tsx");
  it("offers a one-press no-cost confirmation and hides the contractor quotation lines", () => {
    for (const text of ["Actual Cost — in-house work, no pricing", "Actual Costing: no cost, in-house work", "Record spare parts or materials used (optional)", "Confirmed: no cost (in-house work, no parts or materials used)"]) expect(editor).toContain(text);
    expect(editor).toContain("(!inHouse || addingParts)");
    expect(workspace).toContain("inHouse={Boolean(data.order?.in_house_work)}");
    expect(workspace).toContain("No cost (in-house work) confirmed");
  });
});

/** F2-21 (owner, 3 Dec 2026): "Ollie guided all users in the same way irrespective of their work responsibility. Ollie must learn who he is guiding." */
describe("F2-21 Ollie knows the viewer's part on the Work Order", () => {
  it("guides the Checking Technician to check and endorse, and the Lead to wait for him", () => {
    expect(stageAdvice("completed", "technician", true, { part: "checker", lead: "Chandra" })?.advice).toContain("Endorse as authentic");
    expect(stageAdvice("in_progress", "technician", true, { part: "checker", lead: "Chandra" })?.advice).toContain("Nothing to press yet");
    expect(stageAdvice("completed", "technician", true, { part: "lead", checker: "David" })?.advice).toContain("Your Checking Technician, David, checks and endorses it");
    expect(stageAdvice("in_progress", "technician", true, { part: "none", lead: "Chandra" })?.advice).toContain("You are not named on this job");
    const tour = workOrderTour("completed", "technician", true, true, { part: "checker", lead: "Chandra" }).map((step) => step.title);
    expect(tour).toContain("6 · Endorse as authentic");
    expect(read("components/help/help-context.tsx")).toContain("part?: WorkOrderPart");
    expect(page).toContain('secondTechnicianId === identity.userId ? "checker"');
  });
  it("names the Lead Technician from his record, not stale text, and M53 keeps the stored name in step", () => {
    expect(page).toContain("let resolvedAssignee = order.assigned_technician_id ? null : safeHumanLabel(order.assigned_to);");
    expect(read("supabase/migrations/20261212120000_lead_name_follows_technician.sql")).toContain("before update of assigned_technician_id");
  });
});

/** F2-22 (owner, 3 Dec 2026 16:35, as Technician 4): "Ollie did not guide him to click on the button to endorse." */
describe("F2-22 the Checking Technician's steps are never dropped", () => {
  it("keeps steps whose box is not on the page yet, highlighting the timeline instead", () => {
    const steps = workOrderTour("in_progress", "technician", true, true, { part: "checker", lead: "Chandra" });
    expect(steps.filter((step) => step.target?.id === "technician-endorsement").every((step) => step.fallback)).toBe(true);
    expect(steps.map((step) => step.title)).toContain("4 · When it is submitted");
    expect(read("components/help/work-order-tour.tsx")).toContain("(step.fallback && findTarget(step.fallback))");
  });
  it("shows the named Checking Technician's box before submission and names him in Assignment details", () => {
    expect(page).toContain('(Boolean(secondTechnicianId) && ["assigned", "in_progress", "completed"].includes(status))) && <TechnicianEndorsement');
    expect(read("components/work-orders/technician-endorsement.tsx")).toContain("Nothing to endorse yet.");
    expect(page).toContain("(Checking Technician) endorses after the work is submitted");
  });
});

/** F2-23 (owner, 3 Dec 2026 17:34, Ollie opened on Home): "Ollie now does not have the prompt to guide user through the work order." */
describe("F2-23 Ollie points to the Work Order walk-through from other pages", () => {
  it("keeps the walk-through button on Work Orders and says where it is elsewhere", () => {
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain("Walk me through this Work Order, step by step</button>");
    expect(panel).toContain("Want me to walk you through a Work Order?");
    expect(page).toContain("<HelpContext id={id}");
  });
});

/** F2-24 (owner, 3 Dec 2026): a duplicate showed no people or times; "make a good report for management viewing". */
describe("F2-24 Job Completion Report", () => {
  it("is offered on finished Work Orders and covers people, times, results, evidence, sign-offs, cost and follow-up", () => {
    expect(page).toContain("/report`}");
    const report = read("app/work-orders/[id]/report/page.tsx");
    for (const part of ["The job", "People", "Times", "Work done", "Job checklist results", "Evidence", "Sign-offs", "Cost", "Follow-up", "History", "Supervisor on duty during the work", "Print or save as PDF"]) expect(report).toContain(part);
    expect(report).toContain('rpc("roster_on_duty", { p_facility_id: o.facility_id, p_at: workStart })');
  });
  it("summarises the outcome for management", () => {
    const ok = outcomeLine("closed", { total: 3, recorded: 3, ok: 3, notOk: 0, outOfRange: 0, readings: 2 });
    expect(ok).toEqual({ tone: "good", text: "Completed. All 3 checklist items OK, every reading within its Normal range." });
    expect(outcomeLine("closed", { total: 3, recorded: 3, ok: 2, notOk: 1, outOfRange: 1, readings: 2 }).tone).toBe("attention");
    expect(durationText("2026-12-02T04:29:00Z", "2026-12-03T07:29:00Z")).toBe("1 d 3 h 0 min");
    expect(eventLabel({ action: "work_order_endorsed", from_status: "completed", to_status: "completed" })).toBe("Endorsed by the Checking Technician");
  });
  it("M54: a duplicate leaves the internal notes behind", () => {
    const m54 = read("supabase/migrations/20261213120000_duplicate_leaves_internal_notes.sql");
    expect(m54).not.toContain("      source_order.internal_notes, actor_name,");
  });
});

/** F2-25 (owner, 3 Dec 2026): "Inform the Finance about the completion of this work order via an email ... automate it." */
describe("F2-25 Finance is emailed when a Work Order is Completed", () => {
  it("sends the completion notice to Finance by email and shows it on the workflow", () => {
    expect(read("lib/notifications/email-rules.ts")).toContain('finance: ["work_order_invoice_uploaded", "work_order_completed"]');
    expect(read("lib/notifications/email-dispatch.ts")).toContain("inHouse: Boolean(");
    expect(page).toContain("Approve as Completed (Finance is emailed)");
  });
});

/** F2-26 (owner, 3 Dec 2026, closed FW-2026-0012 as Supervisor Sharon Lee): "there is no info who is the supervisor who started this work order". */
describe("F2-26 the header names who raised and approved the job; finished jobs say so", () => {
  it("shows Raised by, Approved to proceed by and Approved as Completed by, and drops duty tags once finished", () => {
    const header = read("components/work-orders/work-order-decision-header.tsx");
    for (const text of ["Raised by:", "Approved to proceed by:", "Approved as Completed by:", "This Work Order is finished: nothing on it can be changed."]) expect(header).toContain(text);
    expect(header).toContain('const finished = ["reviewed", "closed", "cancelled"].includes(responsibility?.status ?? "");');
    expect(page).toContain("Maintenance plan${order.source_reference ? ` ${order.source_reference}` : \"\"} (automatic)");
  });
});

/** F2-27 (owner, 3 Dec 2026 22:43): "checklist ... for all other work orders for Preventive Maintenance" (D-84). */
describe("F2-27 every planned maintenance task has a job checklist", () => {
  it("Readiness shows amber while any active task has none", async () => {
    const { readinessChecks } = await import("@/lib/facility-readiness");
    const base = {
      ok: true, facility_id: "f2", code: "F2", name: "Facility 2", staff: { facility_manager: 1, supervisor: 4, technician: 8, finance: 1 },
      staff_without_mobile: 0, areas: 110, areas_hidden: 17, areas_with_level: 102, areas_placed: 0, drawings: 14, assets: 73, assets_critical: 22,
      assets_without_room: 0, assets_with_manual: 0, critical_without_manual: 22, tasks: 85, critical_without_task: 0, tasks_with_checklist: 82,
      daily_round_enabled: true, round_items: 42, round_readings_without_range: 0, roster: { mode: "automatic", technicians: 8 }, sla_agreements: 1, sla_own: 1,
      pm_mode: "full_critical", designated_approver: true,
    } as never;
    const check = readinessChecks(base).find((c) => c.key === "checklists");
    expect(check?.light).toBe("amber");
    expect(check?.detail).toContain("3 active tasks without a job checklist");
    expect(readinessChecks({ ...(base as object), tasks_with_checklist: 85 } as never).find((c) => c.key === "checklists")?.light).toBe("green");
  });
});

/** F2-28 (owner, 4 Dec 2026): "This assignment did not specifically indicate the assigned Technician ... and also a Checking Technician." */
describe("F2-28 Who does the work names the Lead and the Checking Technician", () => {
  it("shows who is assigned now, the partner who will check, and says it after assigning", () => {
    const panel = read("components/work-orders/work-order-assignment.tsx");
    for (const text of ['data-testid="assigned-now"', "Lead Technician (does the work):", "Checking Technician (checks and endorses):", "as Lead Technician", "Checking Technician: {partnerOf[t.id]}", "is now the Lead Technician (does the work)"]) expect(panel).toContain(text);
    expect(page).toContain("partnerOf={Object.fromEntries(");
  });
});

/** F2-29 (owner, 4 Dec 2026): WhatsApp after assigning asked for a QR code or the phone number; "hold the whatsapp feature for now". */
describe("F2-29 WhatsApp on hold; notices and emails name the Lead and the Checking Technician", () => {
  it("keeps the WhatsApp button off after assigning", () => {
    expect(read("components/work-orders/work-order-assignment.tsx")).toContain("export const WHATSAPP_ON_ASSIGN = false;");
    expect(read("components/work-orders/technician-picker.tsx")).toContain("{WHATSAPP_ON_ASSIGN && message && !second");
    expect(read("components/work-orders/whatsapp-tell.tsx")).toContain("https://wa.me/${number}?text=${text}");
  });
  it("says who leads and who checks, and which one the reader is", async () => {
    const { whoLine } = await import("@/lib/notices");
    expect(whoLine({ leadId: "c", lead: "Chandra", checkerId: "d", checker: "David" }, "c")).toBe("You are the Lead Technician (you do the work). Checking Technician (checks and endorses): David.");
    expect(whoLine({ leadId: "c", lead: "Chandra", checkerId: "d", checker: "David" }, "d")).toBe("Lead Technician (does the work): Chandra. You are the Checking Technician (you check and endorse it).");
    const { buildNoticeEmail } = await import("@/lib/notifications/email-rules");
    const mail = buildNoticeEmail({ event: "work_order_technician_assigned", recipientName: "Hari", appOrigin: "https://x.test", workOrderId: "w", workOrderNumber: "FW-1", title: "Pump run",
      facility: "Facility 2", lead: "Hari Nair (UAT)", checker: "Ahmad Rahim (UAT)", readerIsLead: true });
    expect(mail.subject).toBe("[FMWorks] You are the Lead Technician: FW-1 — Pump run");
    expect(mail.text).toContain("Checking Technician (checks and endorses): Ahmad Rahim (UAT)");
    expect(read("app/notices/page.tsx")).toContain("whoLine(");
  });
});

/** F2-30 (owner, 4 Dec 2026): "In the Copied Parties, no supervisor names are listed." / "Exclude any staff from Facility One". */
describe("F2-30 Copied parties lists this facility's staff by role", () => {
  it("groups the facility's own staff (Supervisors included) and shows who has not signed in yet", () => {
    const panel = read("components/work-orders/copied-parties.tsx");
    expect(panel).toContain("Has not signed in yet: can be copied after the first sign-in.");
    expect(panel).toContain("Only this facility&apos;s staff can be copied.");
    expect(page).toContain(".teams.find((team) => team.id === order.facility_id)");
    expect(page).toContain("groups={copyGroups}");
  });
  it("M55: only people added are checked, by name; facility staff only; the Lead, Checking Technician and Finance are never removed", () => {
    const m55 = read("supabase/migrations/20261214120000_copied_parties_facility_and_automatic.sql");
    expect(m55).toContain("if party = any(coalesce(previous,'{}'::uuid[])) then continue; end if;");
    expect(m55).toContain("is not on the staff of this Work Order''s facility.");
    expect(m55).toContain("c.profile_id is distinct from w.second_technician_id");
    expect(read("components/work-orders/copied-parties.tsx")).toContain("Copied automatically ({automatic[person.id]})");
  });
});

/** F2-31 (owner, 4 Dec 2026): Save Work Record and Submit Physical Completion were both active; "one active button at a time". */
describe("F2-31 one active button: save first, then submit", () => {
  it("greys out Submit Physical Completion until the work record is saved, and Confirm Actual Costing while lines are unsaved", () => {
    const actions = read("components/work-orders/work-order-actions.tsx");
    expect(actions).toContain("disabled={blocked || primaryWaitsForRecord}");
    expect(actions).toContain("Next: Save Work Record below — then this button turns on");
    const costs = read("components/work-orders/actual-cost-editor.tsx");
    expect(costs).toContain("disabled={busy || rowsTyped || Boolean(waitingFor)}"); // F2-43 added the wait for the final charge
    expect(page).toContain("Actual costing not confirmed: in Cost Summary press Confirm Actual Costing (also when there is no cost).");
    expect(actions).toContain('if (/Actual costing/.test(item)) return "#actual-cost-heading";');
    expect(actions).toContain('data-testid="submit-locked"');
    const titles = workOrderTour("in_progress", "technician", true, false).map((step) => step.title);
    expect(titles).toEqual(expect.arrayContaining(["3 · Record what you did", "4 · Confirm the cost", "5 · Submit Physical Completion"]));
    expect(stageAdvice("in_progress", "technician", true)?.advice).toContain("Submit Physical Completion, which turns on only when 1 to 5 are done");
  });
});

/** F2-32 (owner, 5 Dec 2026): Ollie said "Open it to see its history and the O&M manual" but nothing looked clickable. */
describe("F2-32 the equipment opens from the Work Order", () => {
  it("shows a clear button and says when no O&M manual is filed", () => {
    expect(page).toContain('data-testid="open-equipment"');
    expect(page).toContain("No O&amp;M manual is filed for this equipment yet.");
    expect(read("lib/help/work-order-tour.ts")).toContain("Press Open the equipment record (new tab)");
  });
});


/** F2-33 (owner, 5 Dec 2026): a cancelled Work Order's timeline still showed later steps as Pending, named the creator
 *  "Lead Technician" and said Overall "Open". The timeline must record only what actually happened. */
describe("F2-33 the timeline of a cancelled Work Order tells the truth", () => {
  it("shows who did each step, the cancellation, and the steps never reached", () => {
    expect(page).toContain('data-testid="timeline-cancelled"');
    expect(page).toContain("Not reached: the Work Order was cancelled");
    expect(page).toContain('"Overall (created → cancelled)"');
    expect(page).toContain('label: "Submitted by"');
    expect(page).toContain("Cancelled by:");
    const responsibility = read("lib/work-orders/timeline-responsibility.ts");
    expect(responsibility).toContain('role: "Raised by"');
    expect(responsibility).not.toContain("(creator) — no Technician assigned yet");
    expect(read("lib/help/guide-content.ts")).toContain('id: "cancelled-timeline"');
  });
});

/** F2-34 (owner, 5 Dec 2026): a job raised by the maintenance plan showed "Create the Draft" and "Submit for approval"
 *  credited to the Super-Administrator, and the 20 Nov clean-up was credited to him personally. */
describe("F2-34 jobs raised by the maintenance plan and the trial clean-up are credited correctly", () => {
  it("starts a plan-raised job with one automatic card and credits the 20 Nov cancellation to the clean-up", () => {
    expect(page).toContain('label: "Raised automatically by the maintenance plan"');
    expect(page).toContain("if (!raisedByPlan) steps.push({ key: \"submitted\"");
    expect(page).toContain("/^Trial load reduced/i.test(cancellationReason");
    expect(page).toContain("the trial clean-up (owner decision D-68, 20 Nov 2026)");
    expect(read("lib/help/guide-content.ts")).toContain("Raised automatically by the maintenance plan");
  });
});

/** F2-35 (owner, 5 Dec 2026, FW-2026-0051): the timeline's Do this now went to Submit Physical Completion, Ollie's Next
 *  went to the photos already taken, and the equipment page took the Technician away from Ollie. One list, one order. */
describe("F2-35 the timeline, the Steps box and Ollie point to the same next step", () => {
  it("points the timeline to the first open step and walks the Lead Technician through the open steps only", () => {
    expect(page).toContain('if (key === "completed" && completionMissing.length > 0)');
    expect(page).toContain('label: "Fill in the job checklist"');
    expect(page).toContain('target="_blank" rel="noopener" data-testid="open-equipment"');
    expect(page).not.toContain('"the named Checking Technician"');
    const todo = [{ label: "Confirm the cost record", href: "#actual-cost-heading" }, { label: "Submit Physical Completion for review", href: "#execution-title" }];
    const titles = workOrderTour("in_progress", "technician", true, true, { part: "lead", todo }).map((step) => step.title);
    expect(titles[1]).toBe("2 · One step to do before you can submit");
    expect(titles[2]).toBe("3 · Confirm the cost record");
    expect(titles).not.toContain("2 · After photos");
    expect(titles).toContain("The equipment (for reference)");
    expect(read("components/help/help-panel.tsx")).toContain('data-testid="ollie-next-step"');
    expect(read("lib/help/guide-content.ts")).toContain('id: "which-guide-to-follow"');
  });
});

/** F2-36 (owner, 5 Dec 2026): "grey it before its turn; when it is its turn, the button has to be activated". */
describe("F2-36 only the current step's button is active", () => {
  it("greys out later steps in Steps to submit", () => {
    const steps = read("components/work-orders/work-completion-steps.tsx");
    expect(steps).toContain('data-testid="step-locked"');
    expect(steps).toContain('aria-disabled="true"');
    expect(steps).not.toContain(': "Go to"');
  });
});

/** F2-37 (owner, 5 Dec 2026): "when I am there, it cannot be edited" — the cost box gave no reason. */
describe("F2-37 the cost box says why it is locked and who can act", () => {
  it("shows the lock reason and passes the Lead Technician's name", () => {
    const ws = read("components/work-orders/release-one-workspace.tsx");
    expect(ws).toContain('data-testid="cost-lock-reason"');
    expect(ws).toContain("You are signed in as someone else, so you can read it but not change it.");
    expect(ws).toContain("editable={costEditable}");
    expect(page).toContain("leadName={order.assigned_technician_id ? resolvedAssignee : null}");
    expect(read("lib/help/guide-content.ts")).toContain('id: "cost-summary-locked"');
  });
});

/** F2-38 (owner, 5 Dec 2026: "go through internally to rebuild the app regarding the workflow"): every stage, every person. */
describe("F2-38 one honest next step for each person at each stage", () => {
  const job = { lead: "Ben Tan", checker: "Eric Wong" };
  it("tells people not on the job, Finance and everyone on a cancelled job the truth", () => {
    expect(stageAdvice("draft", "technician", true, { ...job, part: "none" })?.advice).toContain("You are not named on this job");
    expect(stageAdvice("cancelled", "technician", true, { ...job, part: "checker" })?.advice).not.toContain("raise it again");
    expect(stageAdvice("cancelled", "technician", true, { ...job, part: "lead" })?.advice).toContain("raise it again");
    expect(stageAdvice("approved", "technician", true, { ...job, part: "lead" })?.advice).not.toContain("For contractor work");
    expect(stageAdvice("in_progress", "supervisor", true, { ...job, part: "approver" })?.advice).toContain("You have appointed Ben Tan (Lead) and Eric Wong (Checking). Next: Ben Tan finishes the work and presses Submit Physical Completion.");
    expect(workOrderTour("cancelled", "supervisor", true, true, job).map((s) => s.title)).toEqual(["Let's go through this Work Order", "2 · Cancelled", "That's it"]);
    expect(workOrderTour("in_progress", "finance", true, true, job).map((s) => s.title)).toContain("2 · Nothing for Finance yet");
  });
  it("gives the job checklist only to the Technician, and the same step order as the page", () => {
    expect(workOrderTour("in_progress", "supervisor", true, true, { ...job, part: "approver" }).map((s) => s.title)).not.toContain("Work through the job checklist");
    expect(stageAdvice("in_progress", "technician", true)?.advice).toContain("the same as the blue box Steps to submit");
    expect(read("components/help/help-panel.tsx")).toContain("`Now: ${workOrder.todo![0].label}.");
  });
});

/** F2-39 (owner, 5 Dec 2026, as Ben Tan): the equipment page said "Required attention", "No PM Work Orders generated" and
 *  "Next due: Not scheduled" while FW-2026-0051 was open, and the button promised an O&M manual that is not on that page. */
describe("F2-39 the equipment page tells a Technician the truth", () => {
  it("lists the PM Work Orders he can see, words open work as information, and names the button for what it opens", () => {
    const asset = read("app/assets/[id]/page.tsx");
    expect(asset).toContain('data-testid="pm-work-seen"');
    expect(asset).toContain("nothing to do on this page");
    expect(asset).toContain("formatPmDate(nextPm?.current_due_date??nextPmWorkDue)");
    expect(page).toContain("Open the equipment record: past Work Orders and history (new tab)");
    expect(read("lib/help/work-order-tour.ts")).toContain("Any O&M manual filed is listed right here in this box");
  });
});

/** F2-40 (owner, 6 Dec 2026): after the equipment step Ollie only said "That's it". */
describe("F2-40 the walk-through ends with what happens next", () => {
  it("ends with the person's next step and keeps the Lead's after-submission step", () => {
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain('title: "What happens next"');
    expect(panel).toContain("withNextStep(workOrderTour(");
    expect(workOrderTour("completed", "technician", true, false, { part: "lead" }).find((s) => s.title === "2 · Checking Technician checks")?.fallback).toBeTruthy();
  });
});

/** F2-41 (owner, 6 Dec 2026): "include the personnel's respective emails and remove WhatsApp". */
describe("F2-41 Our team shows email, not WhatsApp", () => {
  it("lists each person's email with Send email and no WhatsApp button", () => {
    const team = read("app/facility-team/page.tsx");
    expect(team).toContain('data-testid="staff-email"');
    expect(team).toContain('data-testid="email-staff"');
    expect(team).not.toContain("MessageStaff");
    expect(read("lib/facility-team.ts")).toContain("email: p.email ?? null");
  });
});

/** F2-42 (owner, 6 Dec 2026, FW-2026-0051): Submit was red and Ollie said every step was done, but the database refused:
 *  the costing had been confirmed by an earlier Lead Technician. And the saved work record's button was still bright blue. */
describe("F2-42 costing confirmed by an earlier Lead does not count, and the page says so", () => {
  it("lists it as outstanding, keeps Submit locked, and words Ollie's count plainly", () => {
    expect(page).toContain("costConfirmedBy !== order.assigned_technician_id");
    expect(page).toContain("Actual costing was confirmed by an earlier Lead Technician, not by you");
    expect(page).toContain('done: Boolean(order.actual_costs_confirmed_at) && !costConfirmedByOther');
    expect(read("components/work-orders/work-order-actions.tsx")).toContain("Physical Completion: change the saved work record");
    expect(read("components/work-orders/work-order-actions.tsx")).toContain('if (/Actual costing/.test(item)) return "#actual-cost-heading";');
    const none = workOrderTour("in_progress", "technician", true, true, { part: "lead", todo: [{ label: "Submit Physical Completion for review", href: "#execution-title" }] }).map((s) => s.title);
    expect(none[1]).toBe("2 · All steps done: ready to submit");
  });
});

/** F2-43 (owner, 6 Dec 2026): "You shouldn't highlight the Confirm button while still waiting for the cost to come in. One thing at a time." */
describe("F2-43 Confirm Actual Costing waits for the final charge", () => {
  it("greys out Confirm until the Final Cost Reconciliation is saved, and orders the steps the same everywhere", () => {
    const editor = read("components/work-orders/actual-cost-editor.tsx");
    expect(editor).toContain("disabled={busy || rowsTyped || Boolean(waitingFor)}");
    expect(editor).toContain("{actionNeeded && !waitingFor &&");
    expect(read("components/work-orders/release-one-workspace.tsx")).toContain("!finalCostSaved?\"save the Final Cost Reconciliation below");
    expect(page.indexOf('label: "Final Cost Reconciliation: price unchanged, or variation order"')).toBeLessThan(page.indexOf('label: "Confirm the cost record"'));
    expect(page.indexOf('"Final Cost Reconciliation has not been saved')).toBeLessThan(page.indexOf('"Actual costing not confirmed'));
  });
});

/** F2-44 (owner, 6 Dec 2026): "provide the Cost Summary link below Submit Physical Completion". */
describe("F2-44 the way to the cost is right under Submit", () => {
  it("shows Go to Cost Summary under the locked Submit and under the cost refusal", () => {
    const actions = read("components/work-orders/work-order-actions.tsx");
    expect(actions).toContain('data-testid="go-cost-summary"');
    expect(actions).toContain('data-testid="error-go-cost-summary"');
    expect(actions).toContain("Not submitted: the cost is not confirmed by you, the Lead Technician, yet.");
  });
});

/** F2-45 (owner, 6 Dec 2026, as Hari Nair): "Ollie could not bring me to Cost Summary … please make it smarter." */
describe("F2-45 Ollie takes you to the part of the page you ask for", () => {
  it("recognises the place and offers Take me there", () => {
    expect(placeAsked("bring me to Cost Summary")?.ids[0]).toBe("actual-cost-heading");
    expect(placeAsked("take me to the final cost reconciliation")?.ids[0]).toBe("final-cost-heading");
    expect(placeAsked("where is the checklist")?.ids[0]).toBe("job-checklist");
    expect(placeAsked("what is the cost")).toBeNull();
    expect(placeAsked("bring me to the approval of the Checking Techician")?.ids[0]).toBe("technician-2");
    expect(placeAsked("how do I change the checking technician")?.ids[0]).toBe("technician-2");
    expect(placeAsked("take me to approve the work")?.ids[0]).toBe("verification-readiness");
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain('data-testid="ollie-take-me"');
    expect(panel).toContain("Take me there ↓");
    expect(page).toContain('id="workflow-timeline"');
  });
});

/** F2-46 (owner, 6 Dec 2026): "Ollie does not know who is the Checking Technician nor the Lead Technician." */
describe("F2-46 Ollie names this Work Order's Lead and Checking Technician", () => {
  it("answers who is on the job from the Work Order, and names a checker who has not signed in yet", () => {
    expect(asksWhoOnJob("Who is the checking technician")).toBe("checker");
    expect(asksWhoOnJob("Who is the Lead technician")).toBe("lead");
    expect(asksWhoOnJob("who is on this job")).toBe("both");
    expect(asksWhoOnJob("how do I endorse")).toBeNull();
    expect(read("components/help/help-panel.tsx")).toContain('data-testid="ollie-who-on-job"');
    expect(page).toContain("(has not signed in to FMWorks yet)");
  });
});

/** F2-47 (owner, 6 Dec 2026): "This section used to bring me to the next stage … now it has become static." */
describe("F2-47 the timeline always shows the way to the next step, and says when a job is stuck", () => {
  it("links to the next step for everyone and flags a Checking Technician who has not signed in", () => {
    expect(page).toContain('data-testid="timeline-show-next"');
    expect(page).toContain('data-testid="timeline-checker-stuck"');
    expect(page).toContain("const checkerNotSignedIn = Boolean(secondTechnicianId) && !nameById.has(String(secondTechnicianId));");
  });
});

/** F2-48 (owner, 6 Dec 2026): "Everyone in the team needs to be aware who is responsible for which work order … link to the person responsible when asked." */
describe("F2-48 Ollie names who is responsible on the Work Order and links each person", () => {
  it("lists Lead, Checking Technician, Raised by and the duty Supervisor, each linked to Our team", () => {
    expect(asksWhoOnJob("who is responsible for this work order")).toBe("both");
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain("/facility-team#person-${p.id}");
    expect(page).toContain('part: "Duty Supervisor now (approves and reviews)"');
    expect(read("app/facility-team/page.tsx")).toContain("id={`person-${person.id}`}");
  });
});

/** F2-49 (owner, 6 Dec 2026, as Supervisor): "didn't tell me what to do to select the Checking Technician". */
describe("F2-49 Verification readiness leads to changing the Checking Technician", () => {
  it("names the checker, says he never signed in, and links to Change", () => {
    const actions = read("components/work-orders/work-order-actions.tsx");
    expect(actions).toContain('data-testid="readiness-checker"');
    expect(actions).toContain("Change the Checking Technician ↓");
    expect(page).toContain("checkerInfo={{ name: secondTechnicianName, notSignedIn: checkerNotSignedIn");
  });
});

/** F2-50 (owner, 6 Dec 2026): the Job Completion Report did not say the Checking Technician had not endorsed it. */
describe("F2-50 the Job Completion Report says what is still open", () => {
  it("shows Not yet endorsed with the checker's name, and a Still to be done list", () => {
    const report = read("app/work-orders/[id]/report/page.tsx");
    expect(report).toContain('data-testid="report-not-endorsed"');
    expect(report).toContain('data-testid="report-outstanding"');
    expect(report).toContain('"Checking Technician (not yet endorsed)"');
    expect(report).toContain("Recommended action (by the Technician): ");
  });
});

/** F2-51 (owner, 6 Dec 2026): Farid Ismail was missing from the Checking Technician list with no reason, and a wrong
 *  pick was saved at once. */
describe("F2-51 the Technician pickers show everyone and confirm a change", () => {
  it("greys out Technicians who have not signed in, and asks to confirm before replacing the person named", () => {
    const picker = read("components/work-orders/technician-picker.tsx");
    expect(picker).toContain("has not signed in to FMWorks yet (cannot be chosen)");
    expect(picker).toContain('data-testid="picker-confirm"');
    expect(picker).toContain("if (currentId && confirming !== id) { setConfirming(id); return; }");
    expect(page).toContain("notReady={notReadyTechnicians} currentName={secondTechnicianName}");
  });
});

/** F2-52 (owner, 6 Dec 2026): Eric Wong's notice said "you are Checking Technician" after Gary Ng replaced him. */
describe("F2-52 a notice says when the reader is no longer on the job", () => {
  it("marks an old Checking Technician notice as changed", () => {
    const people = { leadId: "hari", lead: "Hari Nair", checkerId: "gary", checker: "Gary Ng" };
    expect(supersededPart("work_order_second_technician_named", people, "eric")).toContain("it is now Gary Ng");
    expect(supersededPart("work_order_second_technician_named", people, "gary")).toBeNull();
    expect(supersededPart("work_order_technician_assigned", people, "ben")).toContain("no longer the Lead Technician");
    expect(read("app/notices/page.tsx")).toContain('meaning.text.replace(/^you are /, "you were named ")');
  });
});

/** F2-53 (owner, 6 Dec 2026, FW-2026-0051 Closed): "Who is required to fill in this section?" on a closed job. */
describe("F2-53 a finished Work Order says there is nothing more to fill in and links the report", () => {
  it("hides Before you finish after the work and links the Job Completion Report", () => {
    const actions = read("components/work-orders/work-order-actions.tsx");
    expect(actions).toContain('{["assigned", "in_progress"].includes(props.status) && <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-950">');
    expect(actions).toContain('data-testid="finished-nothing-to-do"');
  });
});

/** F2-54 (owner, 6 Dec 2026): "go to assign technician section of this work order" was not understood. */
describe("F2-54 Ollie takes you to the Lead Technician box", () => {
  it("recognises assign/lead technician and keeps the checker match first", () => {
    expect(placeAsked("go to assign technician section of this work order")?.ids[0]).toBe("lead-technician");
    expect(placeAsked("bring me to the approval of the Checking Techician")?.ids[0]).toBe("technician-2");
    expect(page).toContain('<section id="lead-technician"');
  });
});

/** F2-55 (owner, 6 Dec 2026, as Siti Rahman on Draft FW-2026-0615): the header said "No action for you" and "Not yet assigned" with no way to assign. */
describe("F2-55 the header links a Supervisor to assign the Lead and name the Checking Technician", () => {
  it("shows Assign ↓ / Name ↓ beside the people when the viewer may set them", () => {
    const header = read("components/work-orders/work-order-decision-header.tsx");
    expect(header).toContain('data-testid="header-assign-lead"');
    expect(header).toContain('data-testid="header-assign-checker"');
    expect(header).toContain('"Assign the Lead Technician"');
    expect(page).toContain('assignLeadHref={canSetTechnician(identity.role, status) ? "#lead-technician"');
  });
});

/** F2-56 (owner, 6 Dec 2026): "Should this section be moved nearly to the top … so the supervisor or approver can easily locate it?" */
describe("F2-56 the people on the job sit right under the timeline", () => {
  it("places Lead, Checking Technician and Copied parties before the work details", () => {
    const people = page.indexOf('<div id="people-on-this-job"');
    expect(people).toBeGreaterThan(page.indexOf('<h2 id="workflow-timeline"'));
    expect(page.indexOf('<section id="lead-technician"')).toBeGreaterThan(people);
    expect(page.indexOf("<CopiedParties workOrderId")).toBeGreaterThan(people);
    expect(page.indexOf('<section id="technician-2"')).toBeLessThan(page.indexOf("<DocumentCorrectionControl"));
    expect(people).toBeLessThan(page.indexOf("{overviewFields.length > 0"));
  });
});

/** F2-57 (owner, 6 Dec 2026): copied parties showed no Technicians; each person must be sent to his own part; duties for Supervisor and Technician. */
describe("F2-57 each person is sent to his own part, and Copied parties shows every group", () => {
  it("adds Your part to the timeline, shows all copy groups, and explains each role's duties", () => {
    expect(page).toContain('data-testid="timeline-your-part"');
    expect(page).toContain('{ text: "assign the Lead Technician", href: "#lead-technician" }');
    expect(page).toContain('"you are the Checking Technician: check and endorse now"');
    expect(read("components/work-orders/copied-parties.tsx")).toContain('data-testid="copy-all-groups"');
    expect(searchHelp("what does a supervisor do on a work order", "supervisor")[0]?.id).toBe("supervisor-duties");
    expect(searchHelp("what does a technician do as lead technician", "technician")[0]?.id).toBe("technician-duties");
  });
});

/** F2-58 (owner, 6 Dec 2026, FW-2026-0615): "Ollie unable to guide the Technician to use the checklist" on a duplicated sprinkler pump job. */
describe("F2-58 Ollie explains when the part asked for is not on this Work Order", () => {
  it("says a copied Work Order carries no job checklist", () => {
    const panel = read("components/help/help-panel.tsx");
    expect(panel).toContain('data-testid="ollie-place-missing"');
    expect(panel).toContain("a copy does not carry the checklist");
    expect(page).toContain("duplicate={Boolean((order as { duplicated_from_id?: string | null }).duplicated_from_id)}");
    expect(placeAsked("Guide to find the checklist")?.ids).toContain("job-checklist");
  });
});

/** F2-59 (owner, 6 Dec 2026): "then what's next? Can you help to guide the technician beyond this point?" */
describe("F2-59 the walk-through ends with the road ahead to Closed", () => {
  it("lists every stage from the current one, with who acts", () => {
    expect(roadAhead("draft")).toHaveLength(7);
    expect(roadAhead("draft")[1]).toContain("Approval: a Supervisor");
    expect(roadAhead("completed")[0]).toContain("Endorse as authentic");
    expect(roadAhead("closed")).toEqual([]);
    expect(read("components/help/help-panel.tsx")).toContain('title: "The road ahead, to Closed"');
    expect(workOrderTour("draft", "technician", true).map((s) => s.title)).toContain("2 · What is still missing");
  });
});

/** F2-60 (owner, 6 Dec 2026, FW-2026-0615): a planned job was copied as a draft and had no job checklist. */
describe("F2-60 a planned maintenance job cannot be copied", () => {
  it("hides Duplicate as draft when the job was raised by the maintenance plan", () => {
    expect(page).toContain("canDuplicate={(isApprovalAuthority(identity.role) || canRaiseAgain) && !order.pm_occurrence_id}");
  });
  it("refuses a planned job at the server, even if the button is bypassed", () => {
    const route = read("app/api/work-orders/[id]/duplicate/route.ts");
    expect(route).toContain("pm_occurrence_id");
    expect(route).toContain("Planned maintenance jobs come only from the maintenance plan, with their checklist; they cannot be copied.");
    expect(route.indexOf("pm_occurrence_id")).toBeLessThan(route.indexOf('rpc("duplicate_work_order"'));
  });
  it("tells Ollie that copying is for ordinary repair jobs only", () => {
    const answer = searchHelp("What is the purpose of Duplicate as draft?", "technician")[0]?.answer ?? "";
    expect(answer).toContain("Copying is for ordinary repair jobs only");
    expect(answer).toContain("cannot be copied by hand");
  });
});

/** F2-64 (owner, 7 Dec 2026; first prepared as "F2-61", renumbered because F2-61 is now the AI error): on Home, Ollie sent a Supervisor to the Maintenance plan instead of the Work Order's assign box. */
describe("F2-64 Ollie sends a Supervisor to the Work Order, not the Maintenance plan, to assign", () => {
  it("says there is no separate assign page and to open the Work Order", () => {
    const answer = searchHelp("goto the assign technician page", "supervisor")[0]?.answer ?? "";
    expect(answer).toContain("There is no separate assign page");
    expect(answer).toContain("open Work Orders");
    expect(answer).toContain("Who does the work");
    expect(answer).toContain("Maintenance plan");
  });
  it("offers that answer on Home to approvers", () => {
    expect(relatedFaqs(guideForPath("/"), "supervisor").map((faq) => faq.id)).toContain("assign-recommended");
  });
  it("tells the AI the same thing in the knowledge-pack updates", () => {
    const pack = read("lib/help/knowledge-pack.ts");
    expect(pack).toContain("Assigning a Technician to a Work Order is not done on the Maintenance plan page");
    expect(pack).toContain("under Who does the work press Assign");
    expect(pack).toContain("only the default for future planned jobs");
  });
});

/** F2-61 (owner, 7 Dec 2026): "Log Anthropic's error type and message ... For the Super-Administrator only, show the reason." */
describe("F2-61 the AI failure says why, to the Super-Administrator", () => {
  it("logs the status, type and message, and shows the reason only to an administrator", () => {
    const route = read("app/api/assistant/route.ts");
    const helper = read("lib/assistant/anthropic.ts");
    expect(helper).toContain('console.warn("[assistant] AI service error", { status: response.status, type, message })');
    expect(helper).toContain('"anthropic-version": "2023-06-01"');
    expect(route).toContain('identity.role === "administrator"');
    expect(route).toContain("Anthropic said: ${reason}");
    expect(route).not.toContain("console.warn(\"[assistant] AI service error\", { status: response.status, key");
  });
});

/** F2-62 (owner, 7 Dec 2026): "a clear-cut answer for the Supervisor once both technicians are appointed." */
describe("F2-62 the Supervisor is told plainly who acts next, by name", () => {
  it("names both appointed people and the Lead's next action at Draft", () => {
    const advice = stageAdvice("draft", "supervisor", false, { part: "approver", lead: "Hari Nair", checker: "Farid Ismail" })?.advice ?? "";
    expect(advice).toContain("You have appointed Hari Nair (Lead) and Farid Ismail (Checking).");
    expect(advice).toContain("Next: Hari Nair finishes the Draft and presses Submit for approval.");
    expect(advice).toContain("You will be told when it is your turn (approval).");
    expect(stageAdvice("draft", "supervisor", false, { part: "approver", lead: "Hari Nair", checker: "Farid Ismail", viewerIsNext: true })?.advice)
      .not.toContain("Nothing else for you to do now");
  });
  it("gives the right next action at each stage, and says nothing until both are named", () => {
    expect(appointedTechniciansNext("assigned", "Hari", "Farid")?.action).toBe("starts the work");
    expect(appointedTechniciansNext("in_progress", "Hari", "Farid")?.action).toContain("Submit Physical Completion");
    expect(appointedTechniciansNext("draft", "Hari", null)).toBeNull();
    expect(appointedTechniciansNext("submitted", "Hari", "Farid")).toBeNull();
  });
  it("puts the same plain answer in the timeline's Your part", () => {
    expect(page).toContain("you have appointed ${appointedNow.lead} (Lead) and ${appointedNow.checker} (Checking)");
    expect(page).toContain("appointedTechniciansNext(status, resolvedAssignee, secondTechnicianName)");
    expect(page).toContain("viewerIsNext={Boolean(nextResponsibility?.viewerIsResponsible)}");
    expect(read("components/help/help-panel.tsx")).toContain("viewerIsNext: workOrder.viewerIsNext");
  });
});

/** F2-63 (owner, 7 Dec 2026): "every Work Order says who does the next task, by name and role." */
describe("F2-63 the header, timeline and Ollie name the same next person", () => {
  it("replaces the anonymous header line with the timeline's named next step", () => {
    expect(read("components/work-orders/work-order-decision-header.tsx")).toContain("responsibility?.nextBy ? responsibility.nextBy");
    expect(page).toContain("nextBy: nextResponsibility && !nextResponsibility.viewerIsResponsible ? `Next: ${nextResponsibility.who} (${nextResponsibility.role}): ${nextResponsibility.action}.` : null");
  });
  it("keeps the Technician picker's WhatsApp block behind the same switch", () => {
    expect(read("components/work-orders/technician-picker.tsx")).toContain("import { WHATSAPP_ON_ASSIGN }");
    expect(read("components/work-orders/work-order-assignment.tsx")).toContain("export const WHATSAPP_ON_ASSIGN = false;");
  });
});

/** F2-65 (owner, 7 Dec 2026): "Can we try Level 2 and see if this works?" */
describe("F2-65 Level 2: Ollie sees the page and drafts team answers", () => {
  it("gives every question a Draft with AI button, and every page a guide draft", () => {
    const teaching = read("components/help/assistant-teaching.tsx");
    expect(teaching).toContain("Draft with AI");
    expect(teaching).toContain('data-testid="ollie-draft-ai"');
    expect(teaching).toContain("Draft with AI is hidden because the AI is switched off");
    expect(teaching).toContain("Teach a whole page");
    expect(teaching).toContain('data-testid="ollie-teach-page"');
    expect(teaching).toContain("/api/assistant/draft");
    const adminPage = read("app/administration/assistant/page.tsx");
    expect(adminPage).toContain("PAGE_GUIDES.map((guide) =>");
    expect(adminPage).toContain("stepsFor(guide, identity.role)");
    expect(adminPage).toContain("pageGuides={pageGuides}");
  });
  it("tells the AI the page's own steps, the best prepared answers and the question", () => {
    const prompt = read("lib/assistant/prompt.ts");
    expect(prompt).toContain("Steps for this page, in the app's own words");
    expect(prompt).toContain("Prepared answers most relevant to this question");
    expect(prompt).toContain("You are drafting a reusable answer");
    const draftRoute = read("app/api/assistant/draft/route.ts");
    expect(draftRoute).toContain("draft: true");
    expect(draftRoute).toContain("question");
    expect(draftRoute).toContain("assistantFailureReason(result)");
  });
  it("keeps the draft for editors only and says the AI is off when it is off", () => {
    const draftRoute = read("app/api/assistant/draft/route.ts");
    expect(draftRoute).toContain('["administrator", "facility_administrator", "facility_manager"].includes(identity.role)');
    expect(draftRoute).toContain("The AI assistant is not switched on for this system.");
    expect(draftRoute).not.toContain('from("assistant_answers").insert');
  });
});

/** F2-66 (owner, 7 Dec 2026): a S$900 contractor job waiting for review showed "Approve No payment required" and "Close (paid, or no payment due)". */
describe("F2-66 a contractor job waiting for review still expects payment", () => {
  it("does not turn a contractor job into No payment required before the review", () => {
    expect(contractorPaymentExpected({ status: "completed", inHouse: false, paymentExists: false })).toBe(true);
    expect(contractorPaymentExpected({ status: "reviewed", inHouse: false, paymentExists: true })).toBe(true);
  });
  it("uses No payment required only after review, when no payment assessment exists", () => {
    expect(contractorPaymentExpected({ status: "reviewed", inHouse: false, paymentExists: false })).toBe(false);
    expect(contractorPaymentExpected({ status: "closed", inHouse: false, paymentExists: false })).toBe(false);
    expect(contractorPaymentExpected({ status: "reviewed", inHouse: false, paymentExists: false, paymentLookupFailed: true })).toBe(true);
  });
  it("keeps in-house work on the no-payment path", () => {
    expect(contractorPaymentExpected({ status: "reviewed", inHouse: true, paymentExists: false })).toBe(false);
  });
  it("wires the rule into the Work Order page, not just the helper", () => {
    expect(page).toContain("contractorPaymentExpected({");
    expect(page).toContain("paymentExists: Boolean(paymentRow.data)");
    expect(page).toContain("paymentLookupFailed: Boolean(paymentRow.error)");
  });
});

/** F2-70 (owner, 8 Dec 2026): Hari Nair could not open a waiting notice — "Open and act" did nothing. */
describe("F2-70 a waiting notice opens its Work Order with a real link", () => {
  const list = read("components/notices/notices-list.tsx");
  it("renders the waiting action as a link to the Work Order, so it opens even before the page's script runs", () => {
    expect(list).toContain("Open and act");
    expect(list).toContain('href={item.href || (item.workOrderId ? `/work-orders/${item.workOrderId}` : "#notices")}');
  });
  it("marks the notice read without delaying the navigation", () => {
    expect(list).toContain("onClick={() => void markRead(item.ids)}");
    expect(list).toContain("keepalive: true");
    expect(list).not.toContain("router.push(item.href)");
  });
});

/** F2-72 (owner, 8 Dec 2026): the timeline told the Approver to approve while the Checking Technician had not endorsed. */
describe("F2-72 the Checking Technician endorses before the Approver approves a completed job", () => {
  const steps = [
    { key: "submitted", at: "x" }, { key: "approved", at: null }, { key: "started", at: "x" }, { key: "completed", at: "x" },
    { key: "endorse-review", at: null }, { key: "reviewed", at: null },
  ];
  it("does not point at the empty Approve step once the work is physically completed", () => {
    expect(stepCoveredByReview(steps, 1, "completed")).toBe(true);
    expect(nextStepKey(steps, "completed")).toBe("endorse-review");
  });
  it("still points at the Approver before the work is done", () => {
    expect(stepCoveredByReview(steps, 1, "submitted")).toBe(false);
    expect(nextStepKey(steps, "submitted")).toBe("approved");
  });
  it("explains the emergency quotation on the card and sends the Approver to it after the endorsement", () => {
    expect(page).toContain('label: order.emergency_work ? "Approve the quotation (after the work)" : "Approve"');
    expect(page).toContain("Approved at the review, after the Checking Technician endorses");
    expect(page).toContain("after the endorsement, approve the quotation, then Approve as Completed");
    expect(read("lib/work-orders/timeline-responsibility.ts")).toContain("!step.at && !stepPassedOver(live, index, status) && !stepCoveredByReview(live, index, status)");
  });
});

/** F2-73 (owner, 8 Dec 2026): the Approver was refused because the after-the-fact quotation was still a Draft. */
describe("F2-73 the timeline sends the Lead Technician to submit the quotation before the Approver", () => {
  const ctx = {
    technician1Name: "Hari Nair", technician1Id: "t1", approverName: "Siti Rahman", endorserName: { submission: null, review: "Farid Ismail" },
    inHouse: false, invoiceUploaded: false, viewer: { id: "a1", role: "facility_manager" },
  };
  it("points at the Lead Technician while the quotation is a Draft", () => {
    const r = responsibilityFor("reviewed", { ...ctx, quotationDraft: true });
    expect(r.role).toBe("Lead Technician");
    expect(r.who).toBe("Hari Nair");
    expect(r.action).toContain("Submit for Approval");
    expect(r.href).toBe("#proposal-heading");
    expect(r.viewerIsResponsible).toBe(false);
  });
  it("then asks the Approver to approve the quotation and the work", () => {
    const r = responsibilityFor("reviewed", { ...ctx, quotationAwaitingApproval: true });
    expect(r.role).toBe("Approver");
    expect(r.action).toBe("approve the quotation (Independent Approval), then approve the work as Completed");
    expect(r.viewerIsResponsible).toBe(true);
  });
  it("wires the quotation state into the page, and tells both people what it means", () => {
    expect(page).toContain("const quotationDraftNow =");
    expect(page).toContain("quotationDraft: quotationDraftNow");
    expect(page).toContain("press Submit for Approval on the after-the-fact quotation");
    expect(page).toContain("to submit the after-the-fact quotation; then approve it and Approve as Completed");
  });
});

/** F2-74 (owner, 8 Dec 2026): Hari could not submit Ahmad's quotation draft after the 19:00 handover. */
describe("F2-74 the assigned Technician can submit a quotation prepared before a handover", () => {
  const migration = read("supabase/migrations/20261215150000_quotation_submit_after_handover.sql");
  it("no longer requires the person who prepared the draft to be the person who submits it", () => {
    expect(migration).not.toContain("or q.prepared_by is distinct from actor_id");
  });
  it("still allows only the assigned Technician of the facility to submit it", () => {
    expect(migration).toContain("public.work_order_preparer_permitted(w.id)");
    expect(migration).toContain("Only the assigned same-facility Technician may submit the quotation.");
  });
  it("keeps who prepared the draft in the record", () => {
    expect(migration).toContain("'prepared_by',q.prepared_by");
    expect(migration).toContain("F2-74 postcheck failed: the prepared_by restriction is still in submit_work_order_proposal_r1_scope_core");
  });
  it("replaces only the scope core and leaves the public scope wrapper in place", () => {
    expect(migration).toContain("create or replace function public.submit_work_order_proposal_r1_scope_core");
    expect(migration).not.toContain("create or replace function public.submit_work_order_proposal(");
    expect(migration).toContain("position('release1_work_order_visible' in wrapper_def)");
    expect(migration).toContain("submit_work_order_proposal is no longer the scope wrapper");
  });
});

/** F2-79 (owner, 10 Dec 2026): Farid had endorsed twice, but his page still said "check and endorse now". */
describe("F2-79 the Checking Technician is not asked to endorse twice", () => {
  it("says his endorsement is done once the database no longer says it is due", () => {
    expect(page).toContain('reviewEndorsementDue ? "you are the Checking Technician: check and endorse now" : "your endorsement is done; the Approver reviews the work next"');
    expect(page).not.toContain('status === "completed" ? "you are the Checking Technician: check and endorse now"');
  });
});

/** F2-80 (owner, 10 Dec 2026): after the price correction the Cost Summary still said "Highest quotation received S$380.20". */
describe("F2-80 no quotation means none recorded, not the estimate", () => {
  const workspace = read("components/work-orders/release-one-workspace.tsx");
  it("says None recorded when no quotation was submitted or approved, and shows the estimate on its own line", () => {
    expect(workspace).toContain('["Highest quotation received",highestQuote?`${money(highestQuote.total_amount)} (${vendorName(highestQuote)})`:"None recorded"]');
    expect(workspace).toContain('["Estimate",data.financial?.estimated_cost!=null?money(data.financial.estimated_cost):"Not set"]');
    expect(workspace).not.toContain('"Highest quotation received",highestQuote?`${money(highestQuote.total_amount)} (${vendorName(highestQuote)})`:money(data.financial?.estimated_cost)');
  });
});

/** F2-75 (owner, 8 Dec 2026): Ahmad saw "Lead Technician: Not yet assigned" while Hari Nair was the Lead. */
describe("F2-75 the page never says nobody is assigned when a Technician is", () => {
  it("uses a safe label when a Technician cannot read another Technician's name", () => {
    expect(page).toContain('if (!resolvedAssignee) resolvedAssignee = "A Technician of this facility (name not shown)";');
    expect(page.indexOf('"A Technician of this facility (name not shown)"')).toBeGreaterThan(page.indexOf("if (!resolvedAssignee && order.assigned_technician_id)"));
  });
});

/**
 * F2-76 (owner, 8 Dec 2026): Farid Ismail endorsed at 7:28 pm; Hari Nair then submitted the after-the-fact quotation,
 * so the database said a fresh endorsement was due. Farid's own page still said "Done · 7:28 pm", told him to wait for
 * the Facility Manager and named the Approver as the next person — while the whole job was waiting for Farid.
 */
describe("F2-76 a superseded endorsement is not Done: the Checking Technician is named next, not the Approver", () => {
  const completed = [
    { key: "created", at: "x" }, { key: "submitted", at: "x" }, { key: "approved", at: null }, { key: "started", at: "x" },
    { key: "finished", at: "x" }, { key: "completed", at: "x" },
    // The endorsement row from before the quotation was submitted.
    { key: "endorse-review", at: "2026-12-08T11:28:00Z" }, { key: "reviewed", at: null },
  ];
  it("shows the old endorsement as pending again when the database says a fresh one is due", () => {
    const fresh = withReviewEndorsementDue(completed, true);
    expect(fresh.find((step) => step.key === "endorse-review")?.at).toBeNull();
    expect(nextStepKey(fresh, "completed")).toBe("endorse-review");
    // Without that flag the old endorsement still counts and the Approver is next.
    expect(nextStepKey(completed, "completed")).toBe("reviewed");
  });
  it("names the named Checking Technician, with the red box and the checklist link, and not the Approver", () => {
    const ctx = {
      technician1Name: "Hari Nair", technician1Id: "t1", technician2Name: "Farid Ismail", technician2Id: "t2",
      approverName: "Siti Rahman", endorserName: { submission: null, review: "Farid Ismail" }, inHouse: false, invoiceUploaded: false,
      viewer: { id: "t2", role: "technician" },
    };
    const key = nextStepKey(withReviewEndorsementDue(completed, true), "completed")!;
    const mine = responsibilityFor(key as Parameters<typeof responsibilityFor>[0], ctx);
    expect(mine).toMatchObject({ role: "Checking Technician", who: "Farid Ismail", href: "#technician-endorsement", viewerIsResponsible: true });
    expect(mine.action).toContain("endorse");
    const approver = responsibilityFor(key as Parameters<typeof responsibilityFor>[0], { ...ctx, viewer: { id: "a1", role: "facility_manager" } });
    expect(approver.role).toBe("Checking Technician");
    expect(approver.viewerIsResponsible).toBe(false);
  });
  it("the page asks the database before it builds the timeline, and says why the endorsement is due again", () => {
    expect(page).toContain("withReviewEndorsementDue(timelineSteps(");
    expect(page.indexOf('supabase.rpc("work_order_endorsement_status"')).toBeGreaterThan(-1);
    expect(page.indexOf('supabase.rpc("work_order_endorsement_status"')).toBeLessThan(page.indexOf("const timeline = withReviewEndorsementDue("));
    expect(page.indexOf("const timeline = withReviewEndorsementDue(")).toBeLessThan(page.indexOf("const nextKey = nextStepKey(timeline, status)"));
    expect(page).toContain("Endorsed earlier, but the quotation or final cost changed after that — endorse again");
  });
/**
 * F2-78 (owner, 8 Dec 2026): "update Ollie so that he can become smarter to advice users." Ollie must explain the
 * new rules: an endorsement that stopped counting, the button that tells the blocker, and the Draft quotation.
 */
describe("F2-78 Ollie explains the blocker, the endorsement and the after-the-fact quotation", () => {
  const top = (question: string, role: string, id: string) =>
    expect(searchHelp(question, role as never).slice(0, 1).map((f) => f.id)).toContain(id);
  it("answers the Checking Technician whose endorsement stopped counting", () => {
    top("my endorsement no longer counts", "technician", "endorsement-not-counted");
    top("my endorsement was not accepted", "technician", "endorsement-not-counted");
    expect(searchHelp("my endorsement no longer counts", "technician")[0].answer).toContain("was not accepted for the current figures");
  });
  it("tells an Approver how to tell the person who is blocking the job", () => {
    top("how do I tell him to do his part", "supervisor", "tell-the-blocker");
    top("the job is stuck, nobody is responding", "facility_manager", "tell-the-blocker");
    expect(searchHelp("how do I tell him to do his part", "supervisor")[0].answer).toContain("Tell him to do his part now");
  });
  it("gives each person one honest next step with the new facts", () => {
    expect(stageAdvice("completed", "technician", false, { part: "checker", endorsementSuperseded: true })?.advice)
      .toContain("Your earlier endorsement no longer counts, and it was not accepted for the current figures");
    expect(stageAdvice("completed", "supervisor", false, { part: "approver", blocker: "Farid Ismail (Checking Technician) to check the work and final cost, then endorse" })?.advice)
      .toContain('press "Tell him to do his part now"');
    expect(stageAdvice("completed", "technician", false, { part: "lead", quotationDraft: true })?.advice)
      .toContain("Submit the after-the-fact quotation now");
    // Without the new facts the old, correct advice is unchanged.
    expect(stageAdvice("completed", "technician", false, { part: "checker" })?.advice).toContain("Your turn: you are the Checking Technician");
  });
  it("the page tells Ollie who is blocking, what the endorsement covers and whether the quotation is a Draft", () => {
    expect(page).toContain("blocker={nextResponsibility && !nextResponsibility.viewerIsResponsible ?");
    expect(page).toContain("endorsementSuperseded={reviewEndorsementDue && Boolean(endorsementStatus?.superseded)}");
    expect(page).toContain("quotationDraft={quotationDraftNow}");
    expect(read("components/help/help-panel.tsx")).toContain("endorsementSuperseded: workOrder.endorsementSuperseded, blocker: workOrder.blocker, quotationDraft: workOrder.quotationDraft");
  });
});

  it("tells the Checking Technician that his earlier endorsement was not accepted, on his banner and on that endorsement", () => {
    expect(page).toContain("Your earlier endorsement no longer counts — endorse again");
    expect(page).toContain("your endorsement was not accepted for the current figures");
    expect(read("components/work-orders/technician-endorsement.tsx")).toContain("This endorsement no longer counts — it was not accepted for the current figures.");
  });
});

/** F2-81 (owner, 10 Dec 2026): "Can you update Ollie to be smarter?" — he answers "what next" from the facts on the page. */
describe("F2-81 Ollie answers what next from the facts on the page", () => {
  it("is told who is on the job, whose turn it is and what is missing", () => {
    const prompt = buildSystemPrompt({ role: "supervisor", displayName: "Siti Rahman", path: "/work-orders/abc", workOrder: {
      reference: "FW-2026-0619", status: "reviewed", inHouse: false, part: "approver",
      lead: "Hari Nair", checker: "Farid Ismail", viewerIsNext: false,
      blocker: "Finance has the invoice", quotationDraft: true, todo: ["Upload the contractor invoice"], missing: ["the contractor invoice"],
    } });
    expect(prompt).toContain("Where this Work Order stands");
    expect(prompt).toContain("Your part on it: the Approver");
    expect(prompt).toContain("Lead Technician: Hari Nair");
    expect(prompt).toContain("Checking Technician: Farid Ismail");
    expect(prompt).toContain("1. Upload the contractor invoice");
    expect(prompt).toContain("Who the app says is blocking the job: Finance has the invoice");
    expect(prompt).toContain("Still missing on it: the contractor invoice");
    expect(prompt).toContain('answer "what do I do now"');
  });
  it("does not invent facts when the page sends none", () => {
    const prompt = buildSystemPrompt({ role: "technician", displayName: "T", path: "/", workOrder: { reference: "FW-1", status: "draft", inHouse: false } });
    expect(prompt).not.toContain("Where this Work Order stands (facts from the page; use them first):");
    expect(prompt).not.toContain("- Lead Technician:");
  });
});

/** F2-83 (owner, 13 Dec 2026): "Where is the Not OK list?" then "Proceed to build a Not OK list". */
describe("F2-83 one Not OK list for rounds, weekly checks and job checklists", () => {
  it("filters items with no fault yet and faults still open, and is linked from Daily round and Ollie", () => {
    const base = { record: "x", recordHref: "/", at: "2026-12-13T00:00:00Z", what: "AHU-02 · fan", reading: null, note: null, by: "Hari" };
    const rows: NotOkRow[] = [
      { ...base, source: "Daily round", faultId: null },
      { ...base, source: "Weekly checks", faultId: "f1", faultStatus: "draft" },
      { ...base, source: "Daily round", faultId: "f2", faultStatus: "closed" },
      { ...base, source: "Job checklist", faultId: null },
    ];
    expect(notOkFilter(rows, "all")).toHaveLength(4);
    expect(notOkFilter(rows, "no-fault")).toHaveLength(1);
    expect(notOkFilter(rows, "open").map((r) => r.faultId)).toEqual(["f1"]);
    expect(read("app/not-ok/page.tsx")).toContain('data-testid="not-ok-table"');
    expect(read("app/daily-round/page.tsx")).toContain('data-testid="not-ok-link"');
    expect(searchHelp("where is the not ok list", "supervisor")[0]?.id).toBe("not-ok-list");
  });
});

/** F2-84 (owner, 13 Dec 2026): "inform the user of the location of the work order: the drawing number with description and the room no., and direct him to the drawing." */
describe("F2-84 every Work Order says where the work is and links the drawing", () => {
  it("shows the room, the drawing that shows it, and links to open it and to the location star", () => {
    expect(page).toContain('data-testid="work-order-where"');
    expect(page).toContain('data-testid="where-open-drawing"');
    expect(page).toContain("drawingForPlace({ reference: area?.drawing_reference");
    expect(page.indexOf('data-testid="work-order-where"')).toBeLessThan(page.indexOf("<WorkOrderDecisionHeader"));
  });
});

/** F2-85 (owner, 13 Dec 2026): "Update Ollie so that he is aware" who may submit a Draft and how the duty Technician can. */
describe("F2-85 Ollie knows who may act on a Work Order", () => {
  it("answers whether the duty Technician can submit a Draft, and tells a person not on the job how to get it done", () => {
    expect(searchHelp("can the duty technician submit the work order for approval", "technician")[0]?.id).toBe("who-can-submit-draft");
    expect(stageAdvice("draft", "technician", true, { part: "none", lead: "Ahmad Rahim" })?.advice).toContain("press Take over this job");
    const prompt = read("lib/assistant/prompt.ts");
    expect(prompt).toContain("12. Who may act on a Work Order");
    expect(prompt).toContain('if (workOrder.part === "none")');
  });
});

/** F2-86 (owner, 13 Dec 2026): "Yes, a duty Technician may take over a Draft" (M62). */
describe("F2-86 the duty Technician may take over a Draft whose Lead is off duty", () => {
  it("shows Take over on a Draft, explains it, and the database allows it", () => {
    expect(read("components/work-orders/take-over-job.tsx")).toContain("finish the Draft (location, photo, anything still missing) and submit it for approval");
    expect(page).toContain('draft={status === "draft"}');
    const m62 = read("supabase/migrations/20261217120000_duty_technician_takes_over_draft.sql");
    expect(m62).toContain("w.status in ('draft','approved','assigned')");
    expect(m62).toContain("accepted_at=case when w.status='draft' then accepted_at else pg_catalog.now() end");
    expect(read("scripts/release-verify.mjs")).toContain('sql("tests/sql/draft_takeover.test.sql")');
  });
});

/** F2-87 (owner, 13 Dec 2026): "The Job Completion Report did not mention an email being sent to Finance." */
describe("F2-87 the report says whether Finance was told, and My notices tells Finance about the Completed email", () => {
  const when = (at: string | null) => at ?? "—";
  const base = { name: "EC Yeo", email: "engchian@yahoo.com", result_code: null, sent_at: null, created_at: "2026-12-13T15:39:00Z" };
  it("names Finance and how they were told", () => {
    expect(financeNoticeLines([{ ...base, delivery_status: "sent", sent_at: "t1" }], when)).toEqual(["EC Yeo (engchian@yahoo.com) — emailed t1"]);
    expect(financeNoticeLines([{ ...base, delivery_status: "failed" }], when)[0]).toContain("the email failed; see Administration › Notices");
    expect(financeNoticeLines([{ ...base, delivery_status: "pending" }], when)[0]).toContain("email not yet sent");
    expect(financeNoticeLines([{ ...base, delivery_status: "sent", result_code: "IN_APP_ONLY" }], when)[0]).toContain("emailed");
    expect(financeNoticeLines([{ ...base, delivery_status: "suppressed", result_code: "IN_APP_ONLY" }], when)[0]).toContain("told in the app only");
  });
  it("shows only the newest notice per Finance person", () => {
    const lines = financeNoticeLines([{ ...base, delivery_status: "failed", created_at: "2026-12-13T15:00:00Z" }, { ...base, delivery_status: "sent", sent_at: "t2" }], when);
    expect(lines).toEqual(["EC Yeo (engchian@yahoo.com) — emailed t2"]);
  });
  it("the report page shows the line in the Cost section, and My notices no longer says Finance gets no work progress", () => {
    const report = read("app/work-orders/[id]/report/page.tsx");
    expect(report).toContain('data-testid="report-finance-notified"');
    expect(report).toContain('.eq("event_type", "work_order_completed")');
    const notices = read("app/notices/page.tsx");
    expect(notices).toContain("You are also emailed when a Work Order is approved as Completed");
    expect(notices).not.toContain("Work progress notices go to the facility team, not to Finance.");
  });
});

/** F2-88 (owner, 19 Dec 2026, FW-2026-0620): the duty Technician could not finish a started job whose Lead was away. */
describe("F2-88 the duty Technician may take over a started job whose Lead is off duty (M63)", () => {
  const off = { role: "technician" as const, actorId: "chandra", status: "in_progress", holderRole: "technician", assignedTechnicianId: "ahmad", facilityMember: true, started: true, actorOnDuty: true, holderOnDuty: false };
  it("allows it only for the duty Technician, only when the Lead is off duty", () => {
    expect(canTakeOver(off)).toBe(true);
    expect(canTakeOver({ ...off, actorOnDuty: false })).toBe(false);
    expect(canTakeOver({ ...off, holderOnDuty: true })).toBe(false);
    expect(canTakeOver({ ...off, status: "completed" })).toBe(false);
    expect(canTakeOver({ ...off, contractorOrTeam: true })).toBe(false);
  });
  it("the database, the page, the box and Ollie all say so", () => {
    const m63 = read("supabase/migrations/20261219120000_duty_technician_takes_over_started_job.sql");
    expect(m63).toContain("w.status in ('draft','approved','assigned','in_progress')");
    expect(m63).not.toContain("w.started_at is null and w.status in");
    expect(m63).toContain("second_technician_id=case when takeover and second_technician_id=actor_id then null else second_technician_id end");
    expect(read("tests/sql/duty_takeover.test.sql")).toContain("M63 (owner, 19 Dec 2026)");
    expect(page).toContain('started={status === "in_progress"}');
    expect(read("components/work-orders/take-over-job.tsx")).toContain("What has already been recorded stays credited to whoever did it");
    expect(stageAdvice("in_progress", "technician", true, { part: "none", lead: "Ahmad" })?.advice).toContain("Take over this job");
    expect(buildSystemPrompt({ role: "technician", displayName: "T", path: "/" })).toContain("or a started job (Work in Progress)");
  });
});
