import type { UserRole } from "@/lib/auth";

/**
 * UAT 21 Nov 2026: Ollie walks a first-time user through the Work Order in front of them, section by section,
 * for its current stage and the person's role. Targets are found by element id or by heading text on the page.
 */
export type TourTarget = { id?: string; text?: string };
/** fallback: highlighted when the target is not on the page yet, so the step is still shown (UAT 3 Dec 2026). */
export type TourStep = { target: TourTarget | null; title: string; text: string; fallback?: TourTarget };

const T = {
  timeline: { text: "Workflow timeline" },
  nextSteps: { id: "next-steps" },
  asset: { text: "Physical Asset" },
  drawings: { id: "drawings-documents-heading" },
  evidence: { id: "work-order-evidence" },
  actions: { text: "Work Order actions" },
  tech2: { id: "technician-2" },
  cost: { id: "cost-summary-heading" },
  checklist: { id: "job-checklist" },
  verification: { id: "verification-readiness", text: "Verification readiness" },
  endorsement: { id: "technician-endorsement" },
  who: { id: "primary-assignment", text: "Who does the work" },
  markup: { id: "drawing-markup-heading", text: "Drawings & Documents" },
} as const;

const intro: TourStep = { target: null, title: "Let's go through this Work Order", text: "I'll show you each part of the page you need, one at a time, and what to do there. Press Next to move on; you can stop at any time." };
const timeline: TourStep = { target: T.timeline, title: "1 · Where the job is", text: "The Workflow timeline shows every stage. The highlighted card is where the job is now, and it names who acts next. If that's you, the section you must act on is outlined in red." };
// Owner, 5 Dec 2026 (F2-35): the equipment page is for reference; nothing is updated there for the job, and it opens in a
// new tab so the Work Order and this walk-through stay open.
const asset: TourStep = { target: T.asset, title: "The equipment (for reference)", text: "This is the equipment the job is for, with its location. Nothing needs updating on the equipment for this job. Any O&M manual filed is listed right here in this box (if none is filed, the box says so). Press Open the equipment record (new tab) ↗ only if you want its past Work Orders and history; it opens in a new tab, so this Work Order and I stay here. Nothing needs doing on that page." };

/** Owner, 5 Dec 2026 (F2-35): what Ollie says at each step of the page's "Steps to submit" list. */
function todoText(label: string, inHouse: boolean): string {
  if (/job checklist/i.test(label)) return checklistStep.text;
  if (/After photos/i.test(label)) return "Add After photos of the finished work in Evidence: choose After, take or choose the photo, add a short note, press Add evidence.";
  if (/actually started and ended/i.test(label)) return "Enter the date and time the work really started and ended on site, then save.";
  if (/cost record/i.test(label)) return inHouse ? "In Cost Summary press Confirm Actual Costing: no cost, in-house work. Record spare parts only if any were taken from stock (save the lines first)." : "In Cost Summary press Confirm Actual Costing (itemised lines are optional).";
  if (/Final Cost Reconciliation/i.test(label)) return "Save the Final Cost Reconciliation: price unchanged, or a variation order with the contractor's revised quotation.";
  if (/revised quotation/i.test(label)) return "Attach the contractor's revised quotation for the variation order.";
  if (/Record the work done/i.test(label)) return "Press Physical Completion, type what you did and the total labour hours, then press Save Work Record.";
  if (/Start the work/i.test(label)) return "Press Accept (if shown), then Start work when you begin on site.";
  return "Press Submit Physical Completion. It turns on only when every step above is done.";
}

function leadTodoSteps(todo: Array<{ label: string; href: string }>, inHouse: boolean): TourStep[] {
  const open = todo.filter((item) => !/^Submit Physical Completion/.test(item.label));
  // Owner, 6 Dec 2026: "0 left before Submit" had no meaning; say it in words.
  const steps: TourStep[] = [{ target: { id: "work-completion-steps" }, title: open.length
    ? `2 · ${open.length === 1 ? "One step" : `${open.length} steps`} to do before you can submit`
    : "2 · All steps done: ready to submit", text: open.length
    ? `The blue box Steps to submit lists them in order; done ones are ticked. I'll take you to each open one, starting with: ${open[0].label}. The Workflow timeline's Do this now goes to the same step.`
    : "Everything needed is done and ticked in the blue box Steps to submit. The last step is to press Submit Physical Completion in Technician execution; I'll show you where." }];
  todo.forEach((item, index) => steps.push({ target: { id: item.href.replace(/^#/, "") }, fallback: { id: "work-completion-steps" }, title: `${index + 3} · ${item.label}`, text: todoText(item.label, inHouse) }));
  return steps;
}

/** M44 (owner, 1 Dec 2026): planned maintenance with a job checklist — the walk-through takes the Technician through it. */
const checklistStep: TourStep = { target: T.checklist, title: "Work through the job checklist", text: "This job has a checklist (e.g. the annual transformer service). Go through it item by item and press OK or Not OK for each; enter the reading where asked and compare it with the Normal range. Not OK needs a note, and anything needing more work gets its own Work Order. Physical completion can be submitted only when every item is recorded." };

function technicianSteps(status: string, inHouse: boolean): TourStep[] {
  switch (status) {
    case "draft": return [
      { target: T.nextSteps, title: "2 · What is still missing", text: "This box lists what is still missing before you can submit for approval (it is not the job checklist; that comes with planned maintenance). Each item turns green when done." },
      { target: T.markup, title: "3 · Mark the location", text: "Follow the blue box \"How to mark the location\": 1. choose the Layout plan of the floor, 2. press ★ Location star, 3. tap the exact spot (zoom in first on a phone), 4. press Save markup. Anyone, even Finance, can then find it. Wrong spot? Tap the star, then Delete." },
      { target: T.evidence, title: "4 · Add a Before photo", text: "Take or upload a photo of the problem before you start. Photos are kept with the job." },
      { target: T.actions, title: "5 · Submit for approval", text: inHouse ? "When the checklist is complete, press Submit for approval." : "For contractor work, attach the quotation(s) first, then press Submit for approval." },
    ];
    case "submitted": return [
      { target: T.actions, title: "2 · Waiting for the Approver", text: "Nothing for you to do now. You'll get a notice when it is approved, or returned with a reason to fix." },
    ];
    case "approved": return [
      { target: T.actions, title: "2 · Waiting for the choice of team", text: inHouse ? "The Approver confirms the in-house team. You'll be told when you can start." : "For contractor work, attach any quotations still needed; the Approver then picks one." },
    ];
    case "assigned": return [
      { target: T.actions, title: "2 · Start the work", text: "Press Accept (if shown), then Start when you begin on site. The start time is recorded." },
      { target: T.evidence, title: "3 · Photos as you go", text: "Take Before photos if you have not yet, and After photos when the work is done." },
    ];
    case "in_progress": return [
      { target: T.evidence, title: "2 · After photos", text: "Add After photos of the finished work. A completed job needs them." },
      { target: T.actions, title: "3 · Record what you did", text: "Press Physical Completion, type the work performed statement and the cumulative labour hours, then press Save Work Record. Fill in the actual start and end times too." },
      // Owner, 5 Dec 2026: the cost is confirmed before Submit, in this order, every time.
      { target: T.cost, fallback: T.actions, title: "4 · Confirm the cost", text: inHouse
        ? "In Cost Summary press Confirm Actual Costing: no cost, in-house work. Record spare parts only if any were taken from stock (save the lines first)."
        : "In Cost Summary save the Final Cost Reconciliation (price unchanged, or the variation with the revised quotation), then press Confirm Actual Costing." },
      { target: T.actions, title: "5 · Submit Physical Completion", text: "It turns on only when everything above is done. Until then the red Action needed box lists what is left, each with a Go there link." },
    ];
    case "completed": return [
      // F2-40: keep this step even when the box is not on the page (it was dropped, leaving only "That's it").
      { target: T.endorsement, fallback: T.timeline, title: "2 · Checking Technician checks", text: "Your part is done for now. The Checking Technician checks your work and endorses it, then the Approver reviews it. If it is reopened, you are told: read the reason, fix it and submit again." },
    ];
    default: return [
      { target: T.cost, title: "2 · The record", text: "The job is finished. Everything you recorded stays here: photos, times, cost and who did what." },
    ];
  }
}

/**
 * Owner, 2 Dec 2026 ("Why no guidance for supervisor for approving the work order ... by Ollie"): the Supervisor,
 * Facility Manager, Approver and Super-Administrator are taken through their own part at each stage.
 */
function approverSteps(status: string, inHouse: boolean): TourStep[] {
  switch (status) {
    case "draft": return [
      { target: T.nextSteps, title: "2 · The Technician prepares it", text: "The Lead Technician fills in what is missing and submits it for approval. You may name the Checking Technician now." },
    ];
    case "submitted": return [
      { target: T.drawings, title: "2 · Check the location", text: "Check the location star on the drawing and the Before photo." },
      { target: T.actions, title: "3 · Approve or return", text: inHouse
        ? "Read the description and why the work is needed. Then Approve or Return to Draft with a reason. You cannot approve a job you raised or are the Lead Technician of."
        : "Read the description and the quotation(s) (over S$1,000 needs 3). Then Approve or Return to Draft with a reason (the button reads Approve Work and Quotation; within your limit). You cannot approve a job you raised." },
    ];
    case "approved": return [
      { target: T.who, title: "2 · Who does the work", text: "Assign the Technician (the one on duty now is recommended), or choose the contractor. He is told at once." },
    ];
    case "assigned": case "in_progress": return [
      { target: T.who, title: "2 · Lead and Checking Technician", text: "Check the Lead Technician and the Checking Technician are named. Nothing else for you until the work is submitted, unless the final cost goes above the approved amount." },
    ];
    case "completed": return [
      { target: T.endorsement, title: "2 · Checking Technician endorses first", text: "The named Checking Technician checks the work and final cost and endorses it. Until then you cannot approve it; the box shows who it is." },
      { target: T.verification, title: "3 · Verification readiness", text: "This box lists anything still missing (endorsement, After photos, job checklist, final cost). When it says Ready for verification, the review buttons appear." },
      { target: T.evidence, title: "4 · Check the evidence", text: "Look at the After photos, the job checklist results and the test report. Compare the work done with what was asked." },
      { target: T.actions, title: "5 · Approve as Completed", text: "Press Approve as Completed, tick the checks, add a note and confirm. Not right? Press Reject & Reopen with the reason; the Technician is told. You cannot approve work you raised or did yourself." },
    ];
    case "reviewed": return [
      { target: T.cost, title: "2 · After approval", text: inHouse ? "In-house work: nothing more to pay; the job closes." : "The contractor invoice and payment follow. If no payment is due, approve No Payment Required when proposed." },
    ];
    case "closed": return [{ target: T.timeline, title: "2 · Finished", text: "The job is closed. Everything recorded stays here: photos, checklist, times, cost and who did what. The Job Completion Report gives it on one page." }];
    default: return otherSteps(status);
  }
}

/** UAT 3 Dec 2026 (owner): David Lim, the Checking Technician, was walked through the Lead Technician's steps. */
function checkerSteps(status: string, inHouse: boolean, lead?: string): TourStep[] {
  const who = lead ?? "the Lead Technician";
  if (status !== "completed") return [
    { target: T.endorsement, title: "2 · You are the Checking Technician", text: ["reviewed", "closed"].includes(status)
      ? "You checked and endorsed this job. Nothing more for you."
      : `${who} does the work and submits Physical Completion. Nothing for you to press until then; you are told when it is ready. Then you check it and endorse it here.`, fallback: T.timeline },
    { target: T.evidence, title: "3 · Look as it goes", text: "You may look at the photos, the job checklist and the work record as they are added.", fallback: T.timeline },
    ...(["reviewed", "closed"].includes(status) ? [] : [{ target: T.endorsement, title: "4 · When it is submitted", text: "Open this Work Order again (or ask me \"What should I do now?\"). I will take you through the checks and to the Endorse as authentic button.", fallback: T.timeline }]),
  ];
  return [
    { target: T.endorsement, title: "2 · Your turn: check and endorse", text: `${who} has submitted the work. You check it independently, then endorse it in this box. The Approver cannot approve it until you do.`, fallback: T.timeline },
    { target: T.evidence, title: "3 · Check the evidence", text: "Open the After photos and any test report. Do they show the work that was asked, on the right equipment?" },
    { target: T.checklist, fallback: T.evidence, title: "4 · Check the job checklist", text: "Every item recorded; each reading inside its Normal range; any Not OK has a note and, if needed, its own Work Order." },
    { target: T.cost, title: "5 · Check the record and cost", text: inHouse ? "The work statement, start and end times and labour hours are right. In-house work: the cost is confirmed as no cost (or only the parts used)." : "The work statement, times and labour hours are right, and the final cost matches the approved quotation (or the variation is explained and attached)." },
    { target: T.endorsement, title: "6 · Endorse as authentic", text: "Tick each check you did, write what you checked (e.g. \"Watched the pump run; readings in range; photos match\"), then press Endorse as authentic. Anything wrong: do not endorse; tell the Lead Technician or the Approver.", fallback: T.timeline },
  ];
}

function notMineSteps(lead?: string, checker?: string): TourStep[] {
  return [{ target: T.who, title: "2 · Not your job", text: `You are not named on this job${lead ? ` (Lead Technician: ${lead}${checker ? `; Checking Technician: ${checker}` : ""})` : ""}, so there is nothing for you to press. If you are on duty and it has not started, Take over this job appears.` }];
}

function otherSteps(status: string): TourStep[] {
  return [
    { target: T.actions, title: "2 · What can be done now", text: status === "submitted" ? "Approvers check the description, location, photo and quotation here, then Approve or Return to Draft with a reason." : "The buttons here are the actions your role can take at this stage. If one you expect is missing, the readiness boxes say what is still needed." },
    { target: T.drawings, title: "3 · Location on the drawing", text: "The location star shows exactly where the work is." },
  ];
}

export function workOrderTour(status: string, role: UserRole | null | undefined, inHouse: boolean, checklist = false,
  job: { part?: "lead" | "checker" | "approver" | "raiser" | "none"; lead?: string; checker?: string; viewerIsNext?: boolean; todo?: Array<{ label: string; href: string }> } = {}): TourStep[] {
  // Owner, 5 Dec 2026 (F2-38): a cancelled Work Order has nothing to walk through; Finance has one part only.
  if (status === "cancelled") return [intro, { target: T.timeline, title: "2 · Cancelled", text: "This Work Order was cancelled. The red Cancelled card in the Workflow timeline says when, by whom and why; the greyed steps were never reached. Nothing to do. If the work is still needed, the Lead Technician or the person who raised it can raise it again as a new Draft." }, { target: null, title: "That's it", text: "Ask me any time with the Help button." }];
  if (role === "finance") return [intro, timeline, ["reviewed", "closed"].includes(status) && !inHouse
    ? { target: T.cost, title: "2 · Invoice and payment", text: "When the contractor invoice is uploaded: open it, tick the check box, enter the date received and press Confirm Invoice Received; record the payment when it is paid." }
    : { target: T.timeline, title: "2 · Nothing for Finance yet", text: inHouse ? "In-house work: no invoice or payment. You are emailed when it is Approved as Completed, for your records." : "You are emailed when the work is Approved as Completed; the invoice and payment come after that." },
    { target: null, title: "That's it", text: "Ask me any time with the Help button." }];
  if (role === "technician" && job.part === "none" && ["draft", "submitted", "approved"].includes(status)) {
    return [intro, timeline, ...notMineSteps(job.lead, job.checker), { target: null, title: "That's it", text: "Ask me any time with the Help button." }];
  }
  // Owner, 5 Dec 2026 (F2-35): the Lead Technician during the work follows the page's own list, from the first open step;
  // done steps are not walked again, and the equipment (reference only) comes last.
  if (job.part === "lead" && job.todo && ["assigned", "in_progress"].includes(status)) {
    return [intro, ...leadTodoSteps(job.todo, inHouse), asset, { target: null, title: "That's it", text: "Ask me any time with the Help button. My top box always shows the step you are on." }];
  }
  if (job.part === "checker") {
    return [intro, timeline, ...checkerSteps(status, inHouse, job.lead), asset, { target: null, title: "That's it", text: "Ask me any time with the Help button. Ollie's top box on every Work Order says what you do next." }];
  }
  if (role === "technician" && job.part === "none" && ["assigned", "in_progress", "completed"].includes(status)) {
    return [intro, timeline, ...notMineSteps(job.lead, job.checker), asset, { target: null, title: "That's it", text: "Ask me any time with the Help button." }];
  }
  let middle = role === "technician" ? technicianSteps(status, inHouse)
    : role && ["supervisor", "facility_manager", "approver", "administrator"].includes(role) ? approverSteps(status, inHouse)
    : otherSteps(status);
  // F2-38: the job checklist is the Lead Technician's step; Supervisors and others are not told to work through it.
  if (role !== "technician") checklist = false;
  if (checklist && ["assigned", "in_progress"].includes(status)) {
    // The checklist comes just before recording the work (or as the last step when the job is not started yet).
    const at = middle.findIndex((step) => /Record what you did/.test(step.title));
    middle = at >= 0 ? [...middle.slice(0, at), checklistStep, ...middle.slice(at)] : [...middle, checklistStep];
  }
  return [intro, timeline, ...middle, asset, { target: null, title: "That's it", text: "Ask me any time with the Help button. Tip: Ollie's top box on every Work Order always says what you do next." }];
}

/** "What should I do now?" and similar: answer with the Work Order's own next step and offer the walk-through. */
export function asksForGuidance(question: string): boolean {
  return /\b(what (should|do|must|shall|can) i do|what('?s| is) next|next step|what now|walk me|guide me|show me how|step by step|first time|new here|how do i (start|begin)|where do i (start|begin)|help me)\b/i.test(question)
    // Owner, 29 Nov 2026: "What need to be done here?" and other plain ways of asking what this page wants.
    || /\bwhat (need|needs|has|have|must|should|is) (to )?(be )?(done|do)\b|\bwhat to do\b|\bwhat do i (need|have) to\b|\bwhat am i (supposed|meant|expected) to\b|\bhow (do|does) (this|it) work\b|\bhow (do i|to) use (this|it)\b|\b(what is|what's|explain) this( page| screen)?\b|\bwhat (is|are) (this|these) for\b/i.test(question);
}

/**
 * Owner, 6 Dec 2026 (F2-45, "bring me to Cost Summary"): a question that names a part of the Work Order page gets a
 * "Take me there" button. Ids are tried in order; the first one on the page is used.
 */
export type PagePlace = { label: string; ids: string[] };
const PLACES: Array<{ match: RegExp; place: PagePlace }> = [
  // Owner, 6 Dec 2026: "bring me to the approval of the Checking Techician" (typing slips allowed): the box where a
  // Supervisor names or changes the Checking Technician comes first; the endorsement box is the fallback.
  { match: /\b(check(ing|er)?\s*te\w*|checker|second technician|technician\s*2)\b/i, place: { label: "Checking Technician: name or change him (Supervisors), or endorse (the Checking Technician)", ids: ["technician-2", "technician-endorsement"] } },
  // Owner, 6 Dec 2026 (F2-54): "go to assign technician section of this work order".
  { match: /\b(assign\w*|lead tech\w*|who does the work|appoint\w*|technician section|technician)\b/i, place: { label: "Lead Technician: assign or change him (Who does the work)", ids: ["lead-technician", "primary-assignment", "technician-2"] } },
  { match: /\b(approve|approval|approving|verification|review the work)\b/i, place: { label: "Approve the work (Verification readiness and the approval buttons)", ids: ["verification-readiness", "execution-title"] } },
  { match: /\b(cost|costing|price|pricing|confirm actual|actual cost|cost summary|ledger|zero.?cost)\b/i, place: { label: "Cost Summary (Confirm Actual Costing)", ids: ["actual-cost-heading", "cost-summary-heading"] } },
  { match: /\b(final cost|reconciliation|variation|contractor charge)\b/i, place: { label: "Final Cost Reconciliation", ids: ["final-cost-heading", "cost-summary-heading"] } },
  { match: /\b(check ?list|readings?)\b/i, place: { label: "Job checklist", ids: ["job-checklist"] } },
  { match: /\b(photos?|pictures?|evidence|after photo|before photo|upload)\b/i, place: { label: "Evidence (photos)", ids: ["work-order-evidence"] } },
  { match: /\b(start(ed)? and end(ed)?|work times?|actual times?|start time|end time)\b/i, place: { label: "Actual work times", ids: ["actual-work-times"] } },
  { match: /\b(endorse|endorsement|checking technician box)\b/i, place: { label: "Checking Technician endorsement", ids: ["technician-endorsement"] } },
  { match: /\b(submit|physical completion|work record|labour hours|statement)\b/i, place: { label: "Technician execution (Submit Physical Completion)", ids: ["execution-title"] } },
  // F2-83: the Not OK list is its own page, reached from Daily round; on a Work Order the checklist is the place.
  { match: /\b(steps|what is left|to.?do)\b/i, place: { label: "Steps to submit", ids: ["work-completion-steps"] } },
  { match: /\b(drawing|location|layout|star)\b/i, place: { label: "Drawings & Documents (location)", ids: ["drawings-documents-heading", "drawing-markup-heading"] } },
  { match: /\b(timeline|workflow)\b/i, place: { label: "Workflow timeline", ids: ["workflow-timeline"] } },
];
const GO = /\b(bring|take|go|bring me|take me|show me|where('?s| is| are)?|find|open|navigate|jump|scroll|how (do i )?get to|how (do|can) i (change|name|select|choose|approve)|change|select|choose)\b/i;

export function placeAsked(question: string): PagePlace | null {
  if (!GO.test(question)) return null;
  // "final cost" before "cost"; otherwise the first match in the list.
  const ordered = [...PLACES].sort((a, b) => Number(/final|reconciliation|variation|contractor charge/i.test(question) && b.place.label === "Final Cost Reconciliation") - Number(/final|reconciliation|variation|contractor charge/i.test(question) && a.place.label === "Final Cost Reconciliation"));
  return ordered.find((entry) => entry.match.test(question))?.place ?? null;
}

/**
 * Owner, 6 Dec 2026 (F2-59, "then what's next? guide the technician beyond this point"): the whole road ahead from the
 * current stage to Closed, with who does each step, shown at the end of the walk-through.
 */
const ROAD: Array<{ status: string; step: string }> = [
  { status: "draft", step: "Submit for approval: the Lead Technician (or whoever raised it) presses Submit for approval." },
  { status: "submitted", step: "Approval: a Supervisor or the Facility Manager approves it (or returns it with a reason)." },
  { status: "approved", step: "Assignment: the Supervisor assigns the Lead Technician and names the Checking Technician; both are told." },
  { status: "assigned", step: "Start: the Lead Technician presses Accept and Start work on site." },
  { status: "in_progress", step: "The work: the Lead follows Steps to submit (job checklist, After photos, times, cost, work record), then presses Submit Physical Completion." },
  { status: "completed", step: "Check: the Checking Technician checks it and presses Endorse as authentic; then the Supervisor reviews and presses Approve as Completed (Finance is emailed)." },
  { status: "reviewed", step: "Close: in-house work closes at once; contractor work closes when Finance records the payment (or No payment required is approved)." },
];
export function roadAhead(status: string): string[] {
  const at = ROAD.findIndex((stop) => stop.status === status);
  return at < 0 ? [] : ROAD.slice(at).map((stop) => stop.step);
}
