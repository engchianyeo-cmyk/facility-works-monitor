/**
 * D-58 (16 Nov 2026): the built-in Help guide ("option B"). Prepared answers drawn from the FMWorks knowledge pack
 * (v3.2). No AI service is called; the same content is meant to feed the optional AI assistant later ("option A").
 * Keep the wording plain and in the app's own button names.
 */
import type { UserRole } from "@/lib/auth";
import { appointedTechniciansNext } from "@/lib/work-orders/timeline-responsibility";

export type HelpAudience = UserRole | "all";

const APPROVERS: readonly UserRole[] = ["approver", "supervisor", "facility_manager", "administrator"];
const SETUP: readonly UserRole[] = ["administrator", "facility_administrator"];

export type PageGuide = {
  id: string;
  /** Path prefixes this guide covers; the longest matching prefix wins. */
  paths: readonly string[];
  title: string;
  intro: string;
  /** Steps for a role; "all" is used when the role has none of its own. */
  steps: Partial<Record<HelpAudience, readonly string[]>>;
  related?: readonly string[];
  /** When a role has its own steps, show only those (the "all" text is for everyone else). */
  roleStepsOnly?: boolean;
};

export type Faq = {
  id: string;
  question: string;
  answer: string;
  keywords: readonly string[];
  /** Shown first to these roles; everyone can still find it by searching. */
  roles?: readonly UserRole[];
};

export type StageGuide = {
  label: string;
  meaning: string;
  technician: string;
  approver: string;
  finance?: string;
  other: string;
};

export const PAGE_GUIDES: readonly PageGuide[] = [
  {
    id: "home",
    paths: ["/"],
    title: "Home",
    intro: "Your starting page. The header links take you to each part of FMWorks.",
    steps: {
      technician: [
        "Press + New Work Order to report a fault or a job.",
        "My Drafts lists Work Orders you have started but not submitted.",
        "Work already done in an emergency? Press the red Emergency work done button.",
        "Notices (the bell) shows Work Orders waiting for you, in red at the top.",
      ],
      approver: ["Open Notices to see Work Orders waiting for your approval or review.", "Work Orders lists everything at your facility; use the filters, then Apply filters."],
      finance: ["Open Finance › Completed work register for invoices to check and payments due.", "Notices shows invoices waiting for you."],
      facility_administrator: ["Users: create accounts for your facility's staff.", "My Facility: drawings, areas, staff and the Designated Approver."],
      administrator: ["Administration › Facilities to set up or change a facility.", "Administration › Users to create accounts and give roles."],
      all: ["Use Work Orders to find a job, and Notices to see what is waiting for you."],
    },
    related: ["assign-recommended", "two-accounts", "cant-see-facility"],
  },
  {
    id: "work-orders",
    paths: ["/work-orders", "/works"],
    title: "Work Orders list",
    intro: "Every Work Order you are allowed to see at your facility. Closed and Cancelled ones are hidden unless you choose them.",
    steps: {
      all: [
        "Type in the search box or choose a status, priority or date, then press Apply filters. Clear removes the filters.",
        "Status \"Open work\" = not yet Completed; \"Finished\" = Completed, Closed and Cancelled.",
        "The line at the bottom (Page 1 of 1 · N records) tells you how many were found.",
        "Click a Work Order's number to open it. The Workflow timeline at the top says whose turn it is.",
      ],
      technician: [
        "Start a new job with + New Work Order in the header.",
        "Filter Assignment = Mine to see only your jobs.",
        "An empty list for a new facility is normal until the first Work Order is created.",
      ],
    },
    related: ["filter-no-change", "test-hidden", "cant-see-facility"],
  },
  {
    id: "new-work-order",
    paths: ["/work-orders/new", "/works/new"],
    title: "New Work Order",
    intro: "You create the Work Order as a Draft first. Photos, the pin on the drawing and quotations are added after the Draft is created.",
    steps: {
      all: [
        "Title: <equipment> <tag> <fault>, for example \"Freezer unit RU-FZ-B high head-pressure trip\".",
        "Reason the work is needed: what you saw, since when, what you did to make it safe, what is needed. Facts, not guesses.",
        "Tick In-house services if your own team does the work (no quotation, invoice or payment).",
        "Tick Emergency only if the work must start now without approval.",
        "Choose the Area / room, then check the Location text.",
        "Open More details for priority, category, due date and asset. Priority: Critical = danger or a key service stopped; High = within the day; Medium = within a few days; Low = can wait.",
        "Press Create Draft. Next: add a before photo, pin the location on the drawing and, for contractor work, attach the quotation(s); then Submit for approval.",
      ],
      approver: [
        "You may raise a Work Order when the Technician is unavailable: choose Lead Technician who will do and record the work.",
        "You cannot approve a Work Order you raised yourself; another approver must.",
      ],
    },
    related: ["good-title", "area-missing", "quotations-how-many", "emergency"],
  },
  {
    id: "work-order",
    paths: ["/work-orders/", "/works/"],
    title: "Work Order",
    intro: "The Workflow timeline at the top names the next person. The section that person must act on is outlined in red for them.",
    steps: {
      all: [
        "Read the Workflow timeline: the next card says what must happen and who does it.",
        "If a button you expect is missing, read the readiness boxes: they list what is still missing.",
        "Refresh the page if someone else acted and your page has not changed.",
      ],
    },
    related: ["mark-location", "job-checklist", "assign-recommended", "no-approve-button", "no-review-button", "completion-greyed", "tech2"],
  },
  {
    id: "emergency",
    paths: ["/work-orders/emergency"],
    title: "Emergency work done",
    intro: "For work already done to make safe or fix urgently. Field work never waits for the app.",
    steps: {
      all: [
        "Enter the start and end times, what was done and the labour hours.",
        "Add the photos you took.",
        "Submit. The Approver reviews it afterwards; for contractor work the quotation follows.",
      ],
    },
    related: ["emergency"],
  },
  {
    id: "notices",
    paths: ["/notices"],
    title: "My notices",
    intro: "Work Orders waiting for you are on top in red, then the latest notice for each open Work Order.",
    steps: { all: ["Click a notice to open its Work Order.", "Older notices are under Earlier notices.", "Email copies may land in Spam; the app always has the notice."] },
    related: ["email-missing"],
  },
  {
    id: "finance",
    paths: ["/finance"],
    title: "Finance",
    intro: "Invoices to check, payments to record and the evidence for Work Orders with no payment due, for the facilities you belong to.",
    steps: {
      all: [
        "No payment required — approved evidence: Work Orders closed without a contractor payment, with the reason, proposer and independent approval. This is Finance's evidence that no payment is due.",
        "Completed work register: every Work Order approved as Completed, in-house, contractor or no payment required, with its invoice and payment status and due dates; CSV download.",
        "On a Work Order, the For Finance box at the top has the approvals, amounts, invoice and payment.",
        "To confirm an invoice: click Open the invoice, tick \"I have checked the invoice against the approved amount\", enter the date received, press Confirm Invoice Received.",
        "Record the payment with the bank reference when paid.",
      ],
    },
    related: ["finance-cant-confirm", "duplicate-reference", "no-payment-evidence"],
  },
  {
    id: "drawings",
    paths: ["/drawings"],
    title: "Facility drawings",
    intro: "Layout drawings of your facility. Page 1 of each PDF becomes the image used to pin Work Orders.",
    steps: { all: ["Open a drawing to view it.", "A new revision with the same drawing number moves the old one to Earlier revisions."] },
    related: ["cant-see-facility"],
  },
  {
    id: "sla",
    paths: ["/sla", "/management/sla"],
    title: "Site SLA",
    intro: "The approved times per priority to acknowledge, respond, attend, make safe and fix.",
    steps: { all: ["Work Orders with an SLA show a countdown: green on track, amber at 75 % of the time, red when missed.", "The clock starts when the Work Order is submitted."] },
  },
  {
    id: "operations",
    paths: ["/operations"],
    title: "Operations",
    intro: "Your field view: jobs assigned to you and what needs doing next.",
    steps: { all: ["Open a job to record times, work done, labour hours, photos and the final cost as you go.", "Use + New Work Order for a new fault."] },
    related: ["completion-greyed"],
  },
  {
    id: "users",
    paths: ["/administration/users"],
    title: "Users",
    intro: "Create accounts, change roles and switch accounts on or off.",
    steps: {
      administrator: [
        "Create new active user: name, email, department, role and a temporary password (at least 12 characters). Give the password privately; the person changes it at first sign-in.",
        "For facility staff, choose the Facility box so the account joins that facility at once.",
        "To change someone, edit the row and press Save in the Actions column (right-hand side).",
        "After testing, Remove personal details clears a tester's name and email but keeps the records as \"Former user NNNN\".",
      ],
      facility_administrator: [
        "You can create Technician, Approver, Supervisor, Facility Manager and Finance accounts for your own facility.",
        "Choose your facility in the Facility box; the account joins it at once.",
        "Technicians need a trade (for example Electrical or Mechanical).",
        "To change someone, edit the row and press Save in the Actions column.",
      ],
      all: ["Only an Administrator or Facility Administrator manages accounts."],
    },
    related: ["save-hidden", "one-role", "remove-personal", "designated-approver"],
    roleStepsOnly: true,
  },
  {
    id: "facilities",
    paths: ["/administration/facilities"],
    title: "Facilities",
    intro: "Set up a facility in this order: drawings, areas, staff, then settings.",
    steps: {
      administrator: [
        "Add a new facility: code (capital letters, numbers, dashes), name, address, reason.",
        "Upload a drawing: one PDF per sheet, with drawing number and revision.",
        "Add an area: code without dots (room 1.01 becomes F2-1-01), name, level.",
        "Add a staff member: each person who works there, with their role at the facility.",
        "Settings: choose the Designated Approver and when Checking Technician endorses.",
        "Test it: raise one Work Order and mark it as test data afterwards.",
      ],
      facility_administrator: [
        "You manage your own facility only: drawings, areas, staff and settings.",
        "Add a staff member for each person, then choose the Designated Approver in Settings.",
      ],
      all: ["Only an Administrator or Facility Administrator changes facilities."],
    },
    related: ["designated-approver", "setup-order", "area-codes"],
    roleStepsOnly: true,
  },
  {
    id: "incidents",
    paths: ["/incidents"],
    title: "Emergency incidents",
    intro: "The Incident Operations Board: emergencies happening now (fire, flood, lift entrapment, gas leak and so on) and how the response is going. An incident is for the response; the repair afterwards is a Work Order.",
    steps: {
      all: [
        "Press Report emergency to start a response for something happening now.",
        "Red cards are unacknowledged: the on-call responder must acknowledge before the deadline.",
        "Open an incident to see its phase, responder, timeline and linked corrective Work Orders.",
      ],
    },
    related: ["incident-what", "incident-vs-work-order", "incident-steps"],
  },
  {
    id: "incident-new",
    paths: ["/incidents/new"],
    title: "Report Emergency Incident",
    intro: "Activates an emergency response at once and alerts the on-call responders. Make people safe and call 995 or site security first if lives are at risk.",
    steps: {
      all: [
        "Choose the Incident type (for example Fire, Flood, Lift entrapment, Gas leak, Electrical failure).",
        "Choose the Severity: Emergency or Critical for danger to people or a key service stopped.",
        "Type the exact Location and, if known, the affected Asset.",
        "Under What is happening?, say what you see, who is affected and what has been done so far.",
        "Press Report emergency incident. The incident appears on the board and responders are notified.",
      ],
    },
    related: ["incident-what", "incident-vs-work-order", "emergency"],
  },
  {
    id: "incident",
    paths: ["/incidents/"],
    title: "Incident",
    intro: "One emergency and its response. Only the next allowed response step is offered.",
    steps: {
      all: [
        "Current phase shows where the response is: Reported, Acknowledged, Mobilising, On Site, Rescue In Progress, Safe, Recovery, Closed.",
        "Use Response action for the next step (for example Acknowledge, Mobilise, Arrive, Make safe).",
        "Response timeline records who did what and when.",
        "Corrective Work: once safe, create and link a Work Order for the repair.",
      ],
    },
    related: ["incident-steps", "incident-vs-work-order"],
  },
  {
    id: "assets",
    paths: ["/assets"],
    title: "Assets",
    intro: "The equipment register: each asset's tag, type, location and history. Linking a Work Order to its asset lets the team see past faults and fixes.",
    steps: { all: ["Search by tag or name and open an asset to see its Work Orders.", "New asset adds equipment (Administrators and managers)."] },
  },
  {
    id: "maintenance",
    paths: ["/maintenance"],
    title: "Preventive maintenance",
    intro: "Planned servicing (for example quarterly chiller service): what is due and when.",
    steps: { all: ["Open a plan to see its schedule and the Work Orders it created.", "Due servicing becomes a Work Order like any other job."] },
    related: ["pm-settings", "pm-settings-who"],
  },
  {
    id: "daily-round",
    paths: ["/daily-round"],
    title: "Daily round and weekly checks",
    intro: "Today's routine checks (Daily round tab) and the weekly tasks (Weekly checks tab), each kept as its own record (DR-… and WC-…), not a Work Order. Only a fault becomes a Work Order.",
    steps: {
      all: ["Press OK or Not OK for each item; it is saved straight away.", "Compare each reading with its Normal range beside it; the box turns green within it and amber outside it.", "Outside the range or Not OK: say what is wrong, then press Report this fault under the item — check the filled-in form and Save fault. It becomes a Draft Work Order; carry on with the round.", "Read the grey guide line under an item: it says what OK looks like.", "When every item is recorded, press Complete the round; then do the same for This week's checks.", "Afterwards open each fault listed under the round, add a photo and the location star, and submit it."],
      supervisor: ["Set up the round and checklist: who does it, the times, and the checks and items.", "Give each reading its normal range (Set range), and any item a guide, from the equipment manual or GMP limits.", "Weekly tasks come from the Maintenance plan (every-week tasks); faults raised from a check are linked to it."],
      facility_manager: ["Set up the round and checklist: who does it, the times, and the checks and items.", "Give each reading its normal range (Set range), and any item a guide, from the equipment manual or GMP limits.", "Weekly tasks come from the Maintenance plan (every-week tasks); faults raised from a check are linked to it."],
      approver: ["Set up the round and checklist: who does it, the times, and the checks and items.", "Give each reading its normal range (Set range), and any item a guide, from the equipment manual or GMP limits."],
    },
    related: ["round-weekly-review", "round-out-of-range", "round-fault", "round-is-not-work-order"],
  },
  {
    id: "roster",
    paths: ["/roster"],
    title: "Duty roster",
    intro: "Who is on duty now and on each shift: day 07:00–19:00, night 19:00–07:00. Each crew is a Supervisor and two Technicians and works 2 days, 2 nights, then 4 off; FMWorks pairs the Technicians afresh each month.",
    steps: {
      all: ["The green box shows who is on duty now and who comes on next.", "Use Previous and Next to see other weeks; your own shifts are marked \"you\".", "Need leave or a swap? Press Request a change under one of your own shifts (at least 24 hours ahead), choose Leave or Swap, name the colleague and give a reason. The colleague agrees, then the Facility Manager (or a Supervisor, for a Technician) approves; until then your shift stays as it is.", "A colleague asked you to take a shift? Answer under Leave and swap requests: I agree or Decline."],
      facility_manager: ["Choose how to roster: Automatic (FMWorks makes every shift from four crews) or Manual (you assign each shift yourself).", "Automatic: in Set up the roster pick the start date (crew A's first day shift), a Supervisor for each crew A–D, tick the Technicians (eight for two per shift), give a reason and save.", "Change a single shift with Change under it: pick the Supervisor and one or two Technicians, give a reason, Save shift.", "Manual: press \"Stop automatic roster — assign shifts myself\"; the next eight weeks are copied as a start. Shifts marked Not assigned still need people.", "Ask Ollie \"is my facility ready for a roster?\" to check you have enough Supervisors and Technicians.", "Approve or reject leave and swap requests under Leave and swap requests (a rejection needs a reason); a swap that would mean two shifts back to back is flagged."],
      facility_administrator: ["Choose Automatic (four crews) or Manual (assign each shift); set up the crews or press \"Roster this facility by hand\".", "Change a single shift with Change under it; every change needs a reason and is logged."],
      administrator: ["Choose Automatic (four crews) or Manual (assign each shift); set up the crews or press \"Roster this facility by hand\".", "Change a single shift with Change under it; every change needs a reason and is logged."],
    },
    roleStepsOnly: true,
    related: ["shift-request", "shift-request-approve", "shift-handover", "roster-not-enough", "roster-wont-save", "roster-back-to-back", "roster-pairs"],
  },
  {
    id: "facility-team",
    paths: ["/facility-team"],
    title: "Our team",
    intro: "Your facility's staffing structure: who is the Facility Administrator, Facility Manager, Supervisor and Technicians, with the Approver and Finance alongside.",
    steps: { all: ["Find a person by role; Tel. numbers can be tapped on a phone.", "To message someone, press Message on WhatsApp under their name, type the message and press Send on WhatsApp; WhatsApp opens on your phone with it written.", "To change who is in a role, ask the Facility Administrator (Administration › Users)."] },
    related: ["message-staff"],
  },
  {
    id: "facility-readiness",
    paths: ["/facility-readiness"],
    title: "Facility readiness",
    intro: "What is set up for your facility and what is still missing, as red (must fix before go-live), amber (should fix) and green checks, each with a Fix it link.",
    steps: {
      all: ["Start with the red checks, then the amber ones; press Fix it to go to the page where it is set up.", "Rooms: the list offered as Area / room on Work Orders, by storey."],
      facility_manager: ["Start with the red checks, then the amber ones; press Fix it to go to the page where it is set up.", "Rooms: press Hide area for a room that should not be offered (give a reason); Show again brings it back. Nothing is deleted.", "Staff, mobiles and drawings are changed by the Facility Administrator or the Super-Administrator."],
      facility_administrator: ["Start with the red checks, then the amber ones; press Fix it to go to the page where it is set up.", "Rooms: press Hide area for a room that should not be offered (give a reason); Show again brings it back. Nothing is deleted.", "Add staff and work mobiles in Users; upload drawings and place rooms in My Facility."],
    },
    related: ["facility-ready", "hide-area", "upload-sheet"],
  },
  {
    id: "maintenance-plan",
    paths: ["/maintenance-plan"],
    title: "Maintenance plan",
    intro: "Equipment by daily, weekly, monthly, quarterly, six-monthly and annual checks, the Technician responsible for each task, and the O&M manual to cross-reference.",
    steps: {
      all: ["Pick a tab (Daily, Weekly, …), choose the equipment from the Equipment list, or type a task or location.", "The Planned maintenance setting box says whether FMWorks creates the Work Orders by itself (Off, Plan only, Full for critical equipment only, Full).", "Open the O&M manual link to read the manufacturer's instructions before the check.", "Tick Only my tasks to see what you are responsible for."],
      supervisor: ["Choose the Technician in the Technician responsible box; new Work Orders from that task go to them.", "Upload O&M manual (PDF) files the manual with the equipment for everyone at the facility."],
      facility_manager: ["Choose the Technician in the Technician responsible box; new Work Orders from that task go to them.", "Upload O&M manual (PDF) files the manual with the equipment.", "Change your facility's planned maintenance setting under Planned maintenance setting › Change the setting: choose, give a reason, Save. The Super-Administrator is told."],
      administrator: ["Assign Technicians and file O&M manuals for any facility.", "Daily checks marked Draft are proposed and wait for your decision.", "Change any facility's planned maintenance setting with a reason; its Facility Manager is told."],
    },
    related: ["pm-settings", "pm-settings-who", "om-manual", "print"],
  },
  {
    id: "assistant-admin",
    paths: ["/administration/assistant"],
    title: "Assistant",
    intro: "Change the assistant's name or picture. Everyone sees the change.",
    steps: { all: ["Type the name, choose a picture (PNG, JPEG, WebP or SVG, up to 300 KB) and press Save.", "Use Ollie again restores the original."] },
  },
  {
    id: "administration",
    paths: ["/administration"],
    title: "Administration",
    intro: "Set-up pages for the Super-Administrator and managers: users, facilities, departments, contractors, approval limits, roster and wording.",
    steps: { all: ["Choose the page from the header menu.", "Changes are recorded with your name and the time."] },
  },
  {
    id: "password",
    paths: ["/account/password"],
    title: "Password",
    intro: "Set a new password of at least 12 characters. New accounts must do this at the first sign-in before anything else opens.",
    steps: { all: ["Type the new password twice and save.", "Never share your password; nobody from FMWorks will ask for it."] },
  },
];

export const STAGE_GUIDES: Readonly<Record<string, StageGuide>> = {
  draft: {
    label: "Draft",
    meaning: "Being prepared by Lead Technician.",
    technician: "Add a before photo, pin the location on the drawing and, for contractor work, attach the quotation(s). Then press Submit for approval.",
    approver: "Waiting for Lead Technician to finish and submit. Nothing for you yet unless you raised it.",
    other: "Lead Technician is preparing it.",
  },
  submitted: {
    label: "Awaiting Approval",
    meaning: "Submitted and waiting for an approver.",
    technician: "Wait for the approver. If it is returned to Draft, read the reason, fix it and submit again.",
    approver: "Check the description, location, photo and quotation, then Approve, or Return to Draft with a reason. You cannot approve a Work Order you raised.",
    other: "Waiting for an approver.",
  },
  approved: {
    label: "Approved",
    meaning: "Approved; the in-house team or a contractor is to be chosen.",
    technician: "For contractor work, attach the quotations the facility rule asks for. Then wait for the approver to choose.",
    approver: "Choose In-house team or Contractor. For a contractor, approve one quotation within your approval limit.",
    other: "Waiting for the in-house team or contractor to be chosen.",
  },
  assigned: {
    label: "Approved — Contractor to Proceed",
    meaning: "Assigned; the work may start.",
    technician: "Start the work. Record the actual start time as you go.",
    approver: "Nothing for you until the work is done. Name Checking Technician now if not named yet.",
    other: "The work may start.",
  },
  in_progress: {
    label: "Work in Progress",
    meaning: "Work under way.",
    // Owner, 5 Dec 2026 (F2-38): the same order as the page's Steps to submit box.
    technician: "In this order, the same as the blue box Steps to submit: 1. job checklist (OK or Not OK for every item); 2. After photos; 3. actual start and end times; 4. Cost Summary: for contractor work first save the Final Cost Reconciliation (the final charge), then Confirm Actual Costing (in-house: no cost, in-house work); 5. Physical Completion: work statement and labour hours, then Save Work Record; 6. Submit Physical Completion, which turns on only when 1 to 5 are done. Only the current step's button is on.",
    approver: "If the final cost is above the approved amount, authorise the difference with a reason when asked.",
    other: "Work is under way.",
  },
  completed: {
    label: "Submitted for Review",
    meaning: "Physically done but still open until an approver reviews it.",
    technician: "Checking Technician endorses the work. If the approver rejects and reopens it, read the reason and fix it.",
    approver: "Read the Verification readiness box. When it says Ready for verification, Review the work and Approve as Completed, or reject and reopen with a reason. Emergency work done before its quotation: approve the quotation first (Independent Approval in the Cost Summary), after the Checking Technician has endorsed.",
    other: "Waiting for Checking Technician's endorsement and the approver's review.",
  },
  reviewed: {
    label: "Completed",
    meaning: "Approved as Completed. For contractor work the invoice and payment follow.",
    technician: "Contractor work: upload the contractor invoice. In-house work: nothing more.",
    approver: "No contractor payment? Approve No Payment Required when proposed.",
    finance: "When the invoice is uploaded: Open the invoice, tick the check box, enter the date received and Confirm Invoice Received; record the payment when paid.",
    other: "Invoice and payment may still follow.",
  },
  closed: { label: "Closed", meaning: "Finished; nothing more to do.", technician: "Nothing more to do.", approver: "Nothing more to do.", other: "Nothing more to do." },
  cancelled: {
    label: "Cancelled",
    meaning: "Stopped; it cannot be resumed.",
    technician: "If the work is still needed, raise it again as a new Draft.",
    approver: "Nothing more to do.",
    other: "Nothing more to do.",
  },
};

export const FAQS: readonly Faq[] = [
  { id: "shift-request", question: "How do I ask for leave or swap a shift?", answer: "Duty roster › under one of your own shifts press Request a change, at least 24 hours before it starts. Choose Leave (you may suggest a replacement) or Swap (name the colleague who takes it), give a reason and Send request. A named colleague must press I agree; then the Facility Manager (or, for a Technician, a Supervisor) approves. Until it is approved your shift stays as it is; you are told in Notices either way. You can withdraw a request until it is decided. Later than 24 hours before the shift, call the Facility Manager.", keywords: ["leave", "swap", "change shift", "request", "day off", "off", "replace", "cover", "roster", "mc", "medical"] },
  { id: "shift-request-approve", question: "Who approves a leave or swap request, and how?", answer: "A Technician's request: a Supervisor of the facility or the Facility Manager. A Supervisor's request: the Facility Manager. (The Facility Administrator and the Super-Administrator may too.) Open the Duty roster › Leave and swap requests and press Approve, or give a reason and Reject. A swap that would make someone work two shifts back to back is flagged in red. Once approved, the roster changes for that shift and both people are told.", keywords: ["approve", "approves", "reject", "leave", "swap", "request", "who", "decide", "roster"] },
  { id: "shift-handover", question: "How do I hand a job over at the end of my shift?", answer: "Open the Work Order › Shift handover › Hand over to the next shift. Choose the Technician (or leave it to the next duty Technician), write a short note — what is done, what is left, parts on order, any hazard — and press Hand over. The receiver gets a Notice and presses Accept the job; it stays yours until then. A job that has not started yet with someone no longer on duty goes to the incoming duty Technician at the shift change (07:00 / 19:00) and the duty Supervisor is told. A job that has already started stays with its Lead Technician while he is on duty; if he is off duty (for example on leave) and did not hand it over, the Technician on duty now can press Take over this job and carry on (owner, 19 Dec 2026). Every handover is listed on the Work Order with its time.", keywords: ["handover", "hand over", "handed", "next shift", "shift change", "end of shift", "take over", "accept", "continue"] },
  { id: "who-can-submit-draft", question: "Can the duty Technician submit a Draft for the Lead Technician?", answer: "No. On a Draft only the Lead Technician (or whoever raised it) can edit it, mark the location, add photos and press Submit for approval; the duty Technician sees \"Your part: you are not on this job\". To let the duty Technician do it: a Supervisor or the Facility Manager opens the Work Order, presses Change ↓ beside Lead Technician in the header, chooses the duty Technician, presses Change Lead Technician and confirms; he is told at once and can then finish the items listed (for example update a due date that has passed) and submit. Or the Lead hands it over (Shift handover). If the Lead is off duty, the Technician on duty now can also take over the Draft himself with Take over this job (amber box) and then finish and submit it (owner, 13 Dec 2026); the same for an approved job not yet started, and for a started job whose Lead is off duty (owner, 19 Dec 2026). Check the Checking Technician is still right after a change.", keywords: ["duty technician submit", "submit for the lead", "submit draft", "not on this job", "change lead", "change the lead technician", "lead off duty", "who can submit", "take over draft", "submit on behalf", "mark location duty technician"] },
  { id: "not-ok-list", question: "Where is the Not OK list?", answer: "Open Daily round and press Not OK list (top right), or go to /not-ok. It lists every item marked Not OK on the Daily round, the weekly checks and the job checklists of planned maintenance, newest first: when, where it was found, the equipment and item, the reading, what was found, who found it, and the fault Work Order with its status. Choose Last 7, 30 or 90 days, and show only No fault Work Order yet (still to be reported) or Fault still open (reported, not finished). It only shows; it changes nothing.", keywords: ["not ok", "not ok list", "faults found", "defects", "failed checks", "list of not ok", "outstanding faults", "abnormal", "findings"] },
  { id: "round-weekly-review", question: "Where do I see or review this week's checklist?", answer: "Open Daily round and press the Weekly checks tab. It shows the week's checklist (WC-…) with how many tasks are OK, Not OK and not yet checked, any faults reported, and Previous week to look back. Past weekly checks are listed below it.", keywords: ["weekly checks", "weekly checklist", "this week's checklist", "review weekly", "weekly tab", "previous week"] },
  { id: "assign-recommended", question: "Who should I assign the Work Order to?", answer: "There is no separate assign page: assignment is done on the Work Order. From Home, open Work Orders, then the job. On the Work Order, in the box Lead Technician (does and records the work) while it is a Draft or Awaiting Approval, or under Who does the work once it is approved, the Technician on duty now is recommended: press Assign with his name in one tap, or choose another Technician of the facility from the list (those who have not signed in yet are greyed). If someone is already assigned, you are asked to confirm the change. The assigned Technician is told at once (notice and email). On a Work Order, ask me \"take me to assign technician\" and I scroll to the box. The Maintenance plan's Technician is only the default for future planned jobs. Planned maintenance Work Orders arrive already assigned: to the task's named Technician, or else to the Technician rostered for that day.", keywords: ["assign technician", "recommended technician", "on duty technician", "who to assign", "appoint technician", "accept assignment", "tell technician", "assign", "lead technician"], roles: [...APPROVERS] },
  { id: "take-over-job", question: "The job is held by the Facility Manager. How does the Technician do the work?", answer: "The Technician does the work. If a Work Order is held by the Facility Manager, a Supervisor or the Administrator (for example he pressed Accept), any Technician of that facility opens it and presses Take over this job in the amber box. He becomes the Lead Technician straight away and can start the work, add photos, fill in the job checklist and complete it; the take-over is logged and the previous holder is told. A job held by another Technician who is not on duty now and has not started it is moved to the duty Technician at the shift change; in between, the Technician on duty now can press Take over this job himself (his partner becomes the Checking Technician). A job another Technician has already started stays with him while he is on duty; if he is off duty and did not hand it over (for example on leave), the Technician on duty now can also take it over and finish it; what was already recorded stays credited to whoever did it (owner, 19 Dec 2026). The Facility Manager may still do a job himself, but he can never stop a Technician taking it over.", keywords: ["take over", "takeover", "take over job", "facility manager is lead technician", "fm is technician", "cannot add photos", "cannot change work order", "duty technician cannot", "not assigned to me", "who does the work", "technician perform the work", "duty technician take over", "assigned technician not on duty", "lead technician off duty", "night shift technician", "chandra take over", "reassign to duty technician", "lead on leave", "started job", "work in progress take over"] },
  { id: "message-staff", question: "How do I contact a colleague? Can I send a WhatsApp message?", answer: "Open Our team: each person shows their email address and work phone. Press Send email under the person: your own email program opens with the address filled in; write the message and send it. Or tap the phone number to call. WhatsApp is not used for FMWorks staff (owner, 6 Dec 2026). Work Order notices and emails are sent by FMWorks itself.", keywords: ["whatsapp", "message colleague", "message technician", "message supervisor", "send message", "chat", "contact staff", "email colleague", "email address", "send email", "contact", "phone"] },
  { id: "job-checklist", question: "How do I do the job checklist on a planned maintenance Work Order?", answer: "Open the Work Order and scroll to Job checklist (or ask me to walk you through the Work Order). Go item by item: press OK or Not OK; where a reading is asked, enter it and compare it with the Normal range beside it (the box turns amber outside it). Not OK needs a note, and anything that needs more work gets its own Work Order. Pressing OK or Not OK saves the item and its reading straight away (there is no other Save button) and keeps it with the Work Order. Submit physical completion only works once every item is recorded.", keywords: ["job checklist", "checklist", "annual service", "transformer", "insulation test", "oil test", "pm checklist", "tick list", "readings"] },
  { id: "checklist-not-recorded", question: "It says Job checklist: items not yet recorded. Where do I find them and how do I save them?", answer: "Open the Work Order and scroll down to the Job checklist box (green border, below the work steps), or press Go there in the red Action needed box. Press Go to the next item not yet recorded: it jumps to the first item with the amber Not yet recorded tag. For each item type the reading if there is a Reading box, then press OK (or Not OK with a note). That button saves the item and its reading; there is no other Save button, and a typed reading is not kept until you press it. The counter (e.g. 11 of 30 recorded) goes up as you go; Submit Physical Completion appears when every item is recorded.", keywords: ["not yet recorded", "items not yet recorded", "job checklist", "where is the checklist", "action needed", "submit physical completion", "save checklist", "save reading", "record reading", "record the readings", "readings", "save button for the readings", "save the readings", "save button", "how to save", "checklist missing"] },
  { id: "planned-job-title", question: "What do Weekly, Monthly or Annual at the start of a Work Order title mean?", answer: "It is a planned maintenance job. The title says how often it is done, then the equipment and its tag, then the task, e.g. Weekly · Sprinkler pump — electric duty (F2-FP-01) · Run pump 30 min; check pressure, packing, alarms; log it. Open the equipment from the Work Order to see its history and manual. Weekly tasks are normally done on the Daily round > Weekly checks list rather than as a Work Order.", keywords: ["weekly", "monthly", "annual", "quarterly", "planned maintenance", "pm job", "which equipment", "how often", "title", "frequency"] },
  { id: "planned-job-approval", question: "Why does a planned maintenance job need approval, and who approves it in Facility 2?", answer: "Facility 2's planned maintenance setting makes each planned job wait for a manager's OK before the Technician starts, so the work is planned around the operation. Planned jobs are in-house: no quotation is needed, and the button reads Approve Work (in-house, no quotation). Facility 2's Designated Approver is its Facility Manager; the Supervisors may approve too. Nobody approves a job they raised or are the Lead Technician of. Weekly tasks are not approved one by one: they are on the Weekly checks list.", keywords: ["why approval", "planned job approval", "who approves", "approver facility 2", "approve planned", "no quotation", "in-house approval", "designated approver"] },
  { id: "in-house-no-cost", question: "This is in-house work (a test or check). How do I show that no pricing is needed?", answer: "In-house Work Orders show In-House Services — Pricing Waived: no quotation, final cost, invoice or payment. Under Actual Cost there is nothing to enter for a test, inspection or check of the condition of equipment (e.g. the weekly pump run): the Lead Technician presses Confirm Actual Costing: no cost, in-house work, and the page then says No cost (in-house work) confirmed. Only if spare parts or materials were taken from stock does he press Record spare parts or materials used (optional) and list them. Then Submit Physical Completion.", keywords: ["in-house", "in house", "no pricing", "pricing waived", "no cost", "zero cost", "actual cost", "actual costing", "confirm actual costing", "contractor quotation lines", "testing", "checking condition", "pump test cost", "no quotation"] },
  { id: "duplicate-as-draft", question: "What is Duplicate as draft for?", answer: "It starts a new Work Order as your Draft, copying the title, description, location, equipment, category, priority, source reference and recommended action (not the internal notes, which describe the original job's result), so you need not type a similar job again: the same fault coming back, the same job at another place, or a follow-up found during the work. It is not a report of the original job: no photos, checklist results, times, people, costs, approvals or sign-offs are copied. The finished record stays on the original Work Order: press Job Completion Report there. You become the person who raised it, the new one is linked to the original, and it goes through approval like any new job. The original stays as it is. Copying is for ordinary repair jobs only. Planned jobs (e.g. the weekly pump run) come only from the maintenance plan or the Weekly checks list, with their checklist, so they cannot be copied by hand.", keywords: ["duplicate", "duplicate as draft", "copy work order", "copy job", "same job again", "repeat job", "repeat fault", "recurring fault", "similar job", "clone", "planned job cannot be copied", "cannot copy planned job"] },
  { id: "job-report", question: "Where is the full report of a finished job, for management?", answer: "Open the Work Order once its work is submitted, completed or closed and press Job Completion Report (green button at the top). One page shows the outcome, the equipment and location, the people (Lead Technician, Checking Technician, the Supervisor on duty during the work from the Duty roster, who approved it to proceed and as Completed, any take-over or handover), the times and labour hours, the work done, every checklist reading against its Normal range, the photos and documents, the endorsement and approval, the cost (in-house: no cost), the recommended action and follow-up jobs, and the full history. Press Print or save as PDF to send it. A duplicate is not a report: it is a new job.", keywords: ["report", "job report", "completion report", "full report", "management report", "print report", "pdf report", "summary of the job", "who did the job", "job record", "service report"] },
  { id: "new-facility-setup", question: "How do I set up a new facility so its Work Orders are created automatically?", answer: "Load in this order: 1. staff and work mobiles (Administration > Users); 2. one layout drawing per floor; 3. rooms (Readiness > Upload sheets > Rooms), then place them on the drawings; 4. equipment (Upload sheets > Equipment); 5. O&M manuals filed with the equipment; 6. the maintenance plan (Upload sheets > Planned maintenance tasks); 7. a job checklist for each task, every reading with its Normal range (Maintenance plan > the task > Job checklist); 8. Daily round readings (Upload sheets); 9. Duty roster, Designated Approver, approval limits and SLA; 10. Readiness: fix every red check; 11. set the Planned maintenance setting to Full (or Full for critical equipment only first). From then on FMWorks creates each Work Order on its due day with its checklist, assigns it from the roster and makes the Job Completion Report when it is done. The New Facility Setup Guide has the details.", keywords: ["new facility", "set up facility", "setup facility", "onboard facility", "start a facility", "automate work orders", "create work orders automatically", "autogenerate", "generate work orders", "build work orders", "go live new site"] },
  { id: "new-facility-documents", question: "What documents does a new Facility Manager need to prepare?", answer: "Ten: 1. layout drawings, one PDF per floor; 2. room schedule (code, name, storey); 3. equipment schedule (tag, name, type, room, criticality, make, model, serial); 4. O&M manuals; 5. maintenance plan (task, equipment, how often, first due date); 6. job checklists with a Normal range for every reading; 7. Daily round readings with ranges; 8. staff list with roles and work mobiles; 9. shift pattern and crews; 10. SLA and approval limits. Most come from the handover pack, O&M manuals, nameplates and maintenance contracts. Readiness > Upload sheets has the templates for rooms, equipment, tasks and readings.", keywords: ["documents", "prepare documents", "what to prepare", "new facility documents", "handover pack", "documentation", "paperwork", "what do i need", "facility manager prepare"] },
  { id: "equipment-schedule", question: "How do I prepare the equipment list (asset register) for upload?", answer: "Use the template in Readiness > Upload sheets > Equipment: asset_tag (unique, e.g. F2-FP-01), name (e.g. Sprinkler pump - electric duty), asset_type (same spelling every time, e.g. Pump), criticality (critical, high, medium, low), location (room code and name as on the drawing), and if known manufacturer, model, serial_number, description. Walk the plant rooms with the drawings and photograph the nameplates. Save as CSV UTF-8, press Check, then Import (a Supervisor or the Super-Administrator).", keywords: ["equipment list", "equipment schedule", "asset list", "asset register", "upload equipment", "asset tag", "nameplate", "import assets"] },
  { id: "maintenance-plan-prepare", question: "How do I prepare the maintenance plan for a new facility?", answer: "For each piece of equipment list the tasks and how often: e.g. sprinkler pumps weekly run test and annual flow test; transformer monthly visual, six-monthly thermography, annual service and insulation tests; switchboard six-monthly thermography and annual service; chiller quarterly and annual service; generator weekly run, monthly load run, annual load-bank test. Take frequencies from the O&M manual, legal inspections and contracts (these are typical, not rules). Upload them with Readiness > Upload sheets > Planned maintenance tasks (asset_tag, title, interval_value, interval_unit, first_due_date; activate = no to review them as Drafts first). Daily checks go on the Daily round.", keywords: ["maintenance plan", "prepare plan", "pm plan", "how often", "frequency", "tasks for equipment", "maintenance schedule", "upload tasks", "planned maintenance tasks"] },
  { id: "checklist-prepare", question: "How do I prepare the job checklists for the maintenance tasks?", answer: "For each task write: section (start with Before you start, end with Finish), one check per line in walking order, a reading unit where something is measured, and its Normal range (low and/or high: every reading must have one), plus a short guide from the O&M manual. Then key it in: Maintenance plan > the task > Job checklist > Add an item. There is no upload sheet for checklists yet. Every routine planned maintenance task needs a checklist (D-84; ad-hoc and fault Work Orders have none); Readiness shows amber while any active task has none. Every Work Order made from the task then carries the checklist, and the Job Completion Report shows each reading against its range.", keywords: ["prepare checklist", "write checklist", "checklist for task", "checklist template", "job checklist items", "inspection items", "test items"] },
  { id: "read-drawings-ai", question: "Can FMWorks read the equipment off the layout drawings and make the Work Orders by itself?", answer: "No. FMWorks has no AI and no outside connection, so it cannot read a drawing or a photo. People prepare the equipment list from the drawings, the M&E schedules and the nameplates and upload it (Readiness > Upload sheets > Equipment), then upload the maintenance plan. From then on the Work Orders are created by themselves. A built-in library by equipment type, that proposes the plan and checklists from the equipment list for a manager to review, is planned.", keywords: ["read drawings", "from the layout", "from drawings", "ai", "automatic plan", "autogenerate from layout", "equipment from layout", "scan drawing", "artificial intelligence"] },
  { id: "finance-told-completed", question: "Is Finance told when a Work Order is completed?", answer: "Yes, automatically. When the Approver presses Approve as Completed, FMWorks copies Finance on the Work Order and emails them: Completed: <number> - <title>, with what it means for payment (in-house work: no cost, no payment due, the Work Order closes; contractor work: the approved amount before GST, the invoice to follow) and a link to the Job Completion Report. Finance is emailed again when the contractor's invoice is uploaded, and gets a daily reminder of invoices to confirm and payments due. Nobody has to send these by hand. The Workflow timeline shows the step as Approve as Completed (Finance is emailed); each email's status is on My notices.", keywords: ["inform finance", "tell finance", "email finance", "finance email", "finance notified", "finance told", "notify finance", "completion email", "finance completion", "send to finance"] },
  { id: "finance-manager-dashboard", question: "Where does Finance see the invoices and Work Orders they must track?", answer: "Open Finance. At the top, Finance Manager — what needs your attention shows three things. 1. Invoices needing attention: overdue first, then invoices to confirm, then invoices received and waiting for payment, with the contractor, amount and due date. 2. Notices you should have received: approved as Completed, contractor invoice uploaded, the daily payment reminder, and any notice the app could not deliver. 3. Work Orders you are tracking: every completed contractor or no-payment Work Order with its status. The full payment table, the no-payment evidence and the in-house list are below, and the completed work register has the CSV. The facility buttons at the top narrow all three to one facility.", keywords: ["finance manager", "finance dashboard", "invoices needing attention", "invoices to confirm", "notices i should have received", "work orders i am tracking", "finance page", "finance view", "what needs my attention", "payment tracker"], roles: ["finance", "administrator"] },
  { id: "finance-no-member", question: "What happens if a facility has no Finance member?", answer: "The app warns in red on the facility's Staff panel and on a completed contractor Work Order. A Finance notice that cannot be delivered is not thrown away: every active Super-Administrator gets a Finance notice not delivered alert on My notices (and by email), naming the Work Order, the facility and the person who missed it. Add a Finance member under Administration > Facilities > Staff; from then on the invoice and payment notices reach that person, and the Finance Manager dashboard shows them. The original notice is not re-sent to the person automatically: after adding the member, check the Work Order and, if needed, record the invoice or payment on the Work Order.", keywords: ["no finance member", "finance missing", "finance not staff", "notice not delivered", "finance notice", "facility has no finance", "add finance", "finance staff", "finance manager"], roles: ["administrator", "facility_manager", "facility_administrator"] },
  { id: "which-jobs-checklist", question: "Which Work Orders have a job checklist?", answer: "Every routine planned (preventive) maintenance Work Order: it carries the checklist of the planned task it was made from, each reading with its Normal range, and Submit Physical Completion waits until every item is recorded. Ad-hoc Work Orders (faults, requests, emergencies) have no checklist (D-84): record what you found, the cause, the fix and the test after repair in the work statement and photos. Every planned task must have a checklist: Readiness shows Job checklists on planned maintenance in amber while any active task has none, and the Facility Manager or a Supervisor adds it (Maintenance plan > the task > Job checklist).", keywords: ["which work orders", "which work orders have", "have a job checklist", "have a checklist", "which jobs", "which work orders checklist", "checklist for all", "every work order checklist", "no checklist", "checklist missing", "fault checklist", "adhoc checklist", "ad-hoc", "reactive checklist", "preventive checklist", "all pm checklist"] },
  { id: "why-smoke-exhaust-test", question: "Why is the monthly smoke exhaust fan test (F2-SEF-01 to 08) necessary?", answer: "The eight smoke exhaust fans only run in a fire, so this test is the only regular proof that they will. In a fire they draw hot smoke out through the roof and keep the smoke layer high, so people can walk to the exits and firefighters can see the fire. SCDF Fire Code 2023, clause 7.4 (Smoke control system): an engineered smoke control system is required where a fire compartment exceeds 5,000 m2, it must keep the smoke layer no lower than 1.8 m above the floor, purge fans must run at 250 degC for 2 hours, and it is started automatically by the fire alarm with a manual start-stop switch at the Fire Command Centre or main fire alarm panel. Fans fail silently (tripped breaker, seized bearing, slipped belt, stuck damper, control left on Off), so each month every fan is started from the fire panel, its time to run with the damper open (up to 60 s) and its current (40 to 100 % of nameplate) are recorded, and the fans are put back on Auto. The building owner must keep fire safety systems working; these records and the contractor's annual cause-and-effect test are what the fire safety inspection and the insurer ask for. In a pharmaceutical warehouse a working system also limits smoke damage to stock.", keywords: ["smoke exhaust", "smoke exhaust fan", "smoke fan", "sef", "smoke control", "why smoke", "why this work order", "why this job", "fire code", "clause 7.4", "scdf", "smoke purge", "why necessary", "why monthly"] },
  { id: "whatsapp-assign", question: "How is the Technician told about his job? Why is there no WhatsApp button after assigning?", answer: "When you assign a Technician, FMWorks tells him at once by a notice in the app and an email, and his Checking Technician too. Both say who is who: \"You are the Lead Technician (you do the work). Checking Technician (checks and endorses): <name>\", or the other way round, and the email subject says \"You are the Lead Technician\" or \"You are the Checking Technician\". The WhatsApp button after assigning is on hold (owner, 4 Dec 2026): FMWorks cannot send WhatsApp itself (no outside connection, D-74), so it opened WhatsApp on your own device, which on a computer asks to link WhatsApp Web by QR code. To message a colleague anyway, use Our team > Message on WhatsApp.", keywords: ["qr code", "scan qr", "scan the qr", "phone number", "type the phone number", "activate technician", "activate the technician", "immediately", "whatsapp web", "why whatsapp", "how is the technician told", "told about his job", "no whatsapp button", "who is lead", "who is checking"] },
  { id: "cost-summary-locked", question: "Why can't I edit the Cost Summary? What can the Technician do there?", answer: "Only the Lead Technician named on the Work Order records and confirms the cost, and only while the work is Assigned or In progress: add any parts or materials used (optional for in-house work), for contractor work save the Final Cost Reconciliation, then press Confirm Actual Costing (for in-house work with no cost: Confirm Actual Costing: no cost, in-house work). Submit Physical Completion turns on only after that. Anyone else, including a Supervisor or the Super-Administrator, can read it but not change it; the grey lock line at the top of the cost box says why and who can act. Before the work starts it is not open yet; after submission, approval or cancellation it is locked.", keywords: ["cost summary", "cannot edit cost", "cost locked", "edit the cost", "confirm actual costing", "cost not editable", "who confirms cost", "cost box grey", "cost summary locked"] },
  { id: "supervisor-duties", question: "What does a Supervisor do on a Work Order, from start to finish?", answer: "1. Raise or receive it: a Draft from a Technician, or one raised by the maintenance plan. 2. Assign the Lead Technician (the one on duty is suggested) and name the Checking Technician, who must have signed in to FMWorks; copy anyone else who should be told (Copied parties). All three are right under the Workflow timeline. 3. Approve it (or return it with a reason); you cannot approve one you raised. 4. While the work is done: nothing to press; correct the Lead or Checking Technician if needed; authorise any cost above the approved amount when asked. 5. When it is Submitted for Review: after the Checking Technician endorses, check the photos, checklist and cost, then Approve as Completed (or Reject & Reopen with the reason). 6. Contractor work: approve No payment required when proposed; Finance records the payment. The timeline's blue Your part button always takes you to your next step.", keywords: ["supervisor duties", "what does a supervisor do", "supervisor role", "supervisor steps", "approver duties", "facility manager duties", "start to finish", "systematically", "my part"], roles: [...APPROVERS] },
  { id: "technician-duties", question: "What does a Technician do on a Work Order, as Lead or as Checking Technician?", answer: "As Lead Technician: 1. Open the Work Order from your notice; press Accept and Start work on site. 2. Follow the blue box Steps to submit in order: job checklist (OK or Not OK for each item), After photos, actual start and end times, the cost (Confirm Actual Costing; for contractor work first the Final Cost Reconciliation), the work record (statement and labour hours, Save Work Record). 3. Press Submit Physical Completion. 4. If it is reopened, read the reason, fix it and submit again. As Checking Technician: nothing to press until the Lead submits; then check the photos, checklist readings, work record and cost, tick the checks, write what you checked and press Endorse as authentic (or do not endorse and tell the Lead and the Supervisor). The timeline's blue Your part button always takes you to your part.", keywords: ["technician duties", "what does a technician do", "lead technician duties", "checking technician duties", "technician steps", "start to finish", "systematically", "my part"], roles: ["technician"] },
  { id: "which-guide-to-follow", question: "The timeline, the Steps box and Ollie say different things. Which do I follow?", answer: "They now say the same thing. During the work, the blue box Steps to submit is the list: done steps are ticked and the first open one says Do this now. The Workflow timeline's Do this now and my top box point to that same first open step, and my walk-through goes through only the open steps, in that order. Submit Physical Completion comes last and turns on only when every step is done. The equipment is for reference only: nothing needs updating there, and it opens in a new tab so you keep your place.", keywords: ["confusing", "conflict", "which to follow", "do this now", "ollie different", "timeline different", "steps to submit", "where do i go", "lost", "equipment update", "what to update on equipment"] },
  { id: "submit-greyed", question: "Why is Submit Physical Completion greyed out?", answer: "Only one button is active at a time. Submit Physical Completion stays grey until the work record is saved: type the work performed statement and the cumulative labour hours under Physical Completion and press Save Work Record; Submit Physical Completion then turns red and can be pressed. If you change the statement or hours again, save again first. In the cost box, Confirm Actual Costing likewise stays grey while cost lines are typed but not saved (save them, or clear them). Submit also waits for any item in the red Action needed box (After photo, job checklist, and Confirm Actual Costing in Cost Summary, also when there is no cost); each has a Go there link.", keywords: ["submit greyed", "submit physical completion grey", "cannot press submit", "submit disabled", "button grey", "button inactive", "save work record first", "save before submit", "two buttons", "which button"] },
  { id: "reading-range-required", question: "Why can't I save a checklist item with a reading?", answer: "Every reading must have its Normal range, so the Technician can judge OK or Not OK and the record shows what was expected. When you add or change an item with a reading unit (bar, °C, V, %, MΩ …), give the lowest normal value, the highest, or both (e.g. 7.0 to 11.0 bar; 100 MΩ or more). Tick-only items need no range. Take the values from the nameplate, the controller label or the O&M manual. This applies to job checklists and to the Daily round.", keywords: ["range required", "normal range", "cannot save checklist", "reading range", "set range", "limits", "low and high", "every reading", "range"] },
  { id: "checklist-out-of-range", question: "A reading on the job checklist is outside its Normal range. What do I do?", answer: "Check the reading again (right point, right meter, right units). If it is really outside the range the box turns amber: press Not OK and write what you found and what you did (e.g. discharge 6.2 bar, normal 7.0 to 11.0; pump re-tested). Tell the Supervisor at once if it affects safety (fire pumps, cold rooms, switchboards), and raise a separate Work Order for the repair. Do not press OK for a reading outside the range.", keywords: ["out of range", "outside the range", "outside normal", "abnormal reading", "reading too high", "reading too low", "amber", "job checklist reading"] },
  { id: "fire-pump-weekly", question: "How do I do the weekly sprinkler pump test, and what readings are normal?", answer: "Tell the Fire Command Centre first and check all three controllers are on Auto. Jockey pump: cut-in 8.0 to 9.0 bar, cut-out 9.0 to 10.0 bar. Open the test valve so the electric duty pump starts by itself (start pressure 7.0 to 8.5 bar); run 30 minutes: suction 0.3 to 2.0 bar, discharge 7.0 to 11.0 bar, current 40 to 100 % of nameplate, glands a slow drip. Diesel pump: fuel 75 to 100 %, batteries 24.0 to 28.8 V, starts by itself at 6.5 to 8.0 bar, discharge 7.0 to 11.0 bar, 1,450 to 1,550 rpm, oil 2.0 to 5.0 bar, coolant 70 to 95 °C, run 30 to 40 minutes. Then valves back, all on Auto, Fire Command Centre told. Record it on the weekly check or the Work Order checklist and attach the signed weekly test report (PDF). Typical values: the controller labels and nameplates come first.", keywords: ["sprinkler pump", "fire pump", "pump test", "weekly pump", "jockey pump", "diesel pump", "pump pressure", "cut-in", "cut-out", "fire pump readings"] },
  { id: "teach-ollie", question: "Ollie did not know the answer. How do I teach Ollie?", answer: "Ollie keeps every question people ask (with the role and page, not the name). The Facility Manager, a Facility Administrator or the Super-Administrator presses Teach Ollie the answer now under Ollie's reply (or opens Administration > Assistant), writes the answer with a few key words, and saves it. Ollie gives that answer to everyone from then on. Questions Ollie could not answer, or that people marked as not helpful, are listed first there. When nothing fits, Ollie also suggests the nearest answers (Did you mean).", keywords: ["teach ollie", "train ollie", "ollie did not know", "ollie wrong", "add answer", "improve ollie", "ollie learn", "ollie smarter", "did you mean"] },
  { id: "staff-names-posts", question: "Why do names end in (UAT), with a post such as Facility 2 - Supervisor 1 under them?", answer: "During testing the Facility 2 accounts have made-up names ending (UAT), so they are not confused with real people or with the job roles. The original account name is kept as the post shown under the name on Our team: Technicians 1 to 8 are Ahmad Rahim, Ben Tan, Chandra Kumar, David Lim, Eric Wong, Farid Ismail, Gary Ng and Hari Nair; Supervisors 1 to 4 are Samuel Koh, Siti Rahman, Steven Raj and Sharon Lee. Logins and passwords did not change. The (UAT) people are removed before going live.", keywords: ["uat", "names", "post", "supervisor 1", "technician 1", "facility 2 - supervisor", "facility 2 - technician", "who is", "staff label", "test names"] },
  { id: "add-photos", question: "How do I add photos (Before and After) to a Work Order?", answer: "Open the Work Order and go to Evidence (Field proof). Choose the Category: Before (the fault or site as found), After (the finished work) or Other supporting document (a report or certificate as PDF). Press the file box to take a photo or choose a file (photo, video, voice recording or PDF, up to 50 MB), add a short note and press Add evidence. The Lead Technician adds them while the job is Assigned or In progress (the person preparing a Draft can too). No upload box? You are not the Lead Technician: press Take over this job if it is held by a manager. After Submit physical completion the evidence is locked.", keywords: ["add photo", "add photos", "upload photo", "before photo", "after photo", "picture", "evidence", "attach", "take photo", "video", "voice note", "cannot add photos"] },
  { id: "start-work", question: "How do I start the work on my job?", answer: "Open the Work Order (from My work or the notice). Press Accept assignment if it is shown, then Start work when you begin on site; the start time is recorded and the job becomes In progress. Then add Before photos, do the job checklist if there is one, add After photos, record the work performed and labour hours, and press Submit Physical Completion. The red Action needed box lists anything still missing.", keywords: ["start work", "start the job", "begin", "accept assignment", "accept the job", "in progress", "what do I do first", "my job"], roles: ["technician"] },
  { id: "endorse-work", question: "I am the Checking Technician. How do I endorse the work?", answer: "Open the Work Order when you are told the endorsement is due (Submitted for Review, or before submission if the facility asks for that). Check the work on site, the After photos, the job checklist and the final cost. In the Checking Technician endorsement box tick each check, write a short statement (at least 10 characters) and press Endorse as authentic. Only the named Checking Technician can endorse, never the Lead Technician. Something wrong? Do not endorse; tell the Lead Technician and the Supervisor. If the final cost or the quotation changes after you endorsed, your endorsement no longer counts and was not accepted for the new figures: the app tells you and you endorse again.", keywords: ["endorse", "endorsement", "checking technician", "check the work", "endorse as authentic", "how to endorse", "checker"], roles: ["technician"] },
  { id: "raise-work-order", question: "How do I raise a new Work Order?", answer: "Press + New Work Order at the top. Write a clear title (what and where, e.g. Aircon leaking at Receiving Office 1.08), choose the facility, the Area / room and the equipment if known, the priority, and why the work is needed. Save it as a Draft, then add a Before photo, mark the location star on the drawing and, for contractor work, the quotation(s). Press Submit for approval. Something urgent and unsafe? Use Report Emergency Incident instead.", keywords: ["new work order", "raise", "create", "report a fault", "log a job", "open a job", "new job", "how to raise"] },
  { id: "add-report-after-submit", question: "The work is submitted and I cannot upload the report. How do I add it?", answer: "Evidence is locked once Submit physical completion is pressed (Submitted for Review). Two ways: the Lead Technician presses Withdraw Completion for Correction (Supporting-document correction box, give the reason), uploads the report as PDF under Evidence, then submits physical completion again; or a Supervisor or Facility Manager opens a Supporting-document correction with the reason, the Lead Technician uploads the PDF, and the Supervisor or Facility Manager checks it and presses Verify Documents & Close Correction. A Word file must be saved as PDF first.", keywords: ["cannot upload", "report cannot be submitted", "upload report", "add report", "evidence locked", "submitted for review", "missing document", "test report", "correction", "withdraw completion", "add document after"] },
  { id: "evidence-word-file", question: "Why can't I upload a Word document (report) to the Work Order?", answer: "Evidence takes photos (JPG, PNG, WebP), videos (MP4, WebM), voice notes and PDF files only, so everyone can open them on a phone and they cannot be changed afterwards. Save the Word report as PDF first: in Word press File > Save As (or Export) and choose PDF; on a phone use Share > Print > Save as PDF. Then upload the PDF under Evidence (choose After, or Other supporting document for a report).", keywords: ["word", "docx", "word document", "upload report", "cannot upload", "file type", "pdf", "report upload", "evidence upload", "excel"] },
  { id: "job-checklist-edit", question: "How do I set up or change a job checklist?", answer: "Open Maintenance, then the planned maintenance task (e.g. PM-2026-000001 Annual service and oil/insulation tests), and go to Job checklist. The Facility Manager or a Supervisor presses Add an item (or Change / Remove): what to check, the section, a reading unit and its Normal range if there is a reading (every reading must have a range: a low and/or a high limit, or it cannot be saved), and a short guide from the O&M manual. Every Work Order made for the task then shows the checklist.", keywords: ["set up checklist", "change checklist", "add checklist item", "edit checklist", "job checklist", "normal range"] },
  { id: "mark-location", question: "How do I mark the location on the drawing?", answer: "On the Work Order, go to Drawings & Documents. 1. It opens on the plan of the job's floor (e.g. room 1.13 is on PB-101 Level 1). For another plan, press Mark the location on this plan under that drawing, or choose it under Layout plan (Open Drawing only shows a plan, it does not mark). 2. Press ★ Location star. 3. Tap the exact spot on the drawing (on a phone, zoom in with two fingers first). 4. Press Save markup. The star then shows everyone where the work is. Wrong spot: press Undo before saving, or tap the saved star so it turns blue and press Delete.", keywords: ["mark location", "location star", "open drawing", "cannot mark", "which plan", "mark the location", "drawing", "layout plan", "pin", "star", "where is the work", "markup"] },
  { id: "facility-ready", question: "Is my facility ready?", answer: "Open Readiness (Facility readiness). It checks staff and roles, work mobiles, rooms, drawings, rooms placed on drawings, equipment, planned maintenance tasks, O&M manuals, the Daily round reading ranges, the duty roster, the SLA, the planned maintenance setting and the Designated Approver. Red must be fixed before go-live, amber should be; each has a Fix it link. Ask me and I also list what to fix first.", keywords: ["facility ready", "is my facility ready", "readiness", "go live", "go-live", "what is missing", "set up complete", "ready to start"] },
  { id: "hide-area", question: "How do I hide a room from the Area list?", answer: "Open Readiness, scroll to Rooms, and press Hide area beside the room; give a reason and press Hide. It is no longer offered as Area / room on new Work Orders; nothing is deleted and the change is logged. Show again brings it back. The Facility Manager or Facility Administrator (or the Super-Administrator) can do this.", keywords: ["hide area", "hide room", "remove room", "area list", "room list", "show room", "delete area"] },
  { id: "upload-sheet", question: "How do I upload a sheet of rooms, equipment, tasks or readings?", answer: "Open Readiness and press Upload sheets, then pick the tab (Rooms, Equipment, Planned maintenance tasks or Daily round readings). Download the template, fill it in Excel and save it as CSV (File > Save As > CSV UTF-8), then choose the file - or copy the cells in Excel and paste them. Press Check: it shows row by row what would be added, skipped or has a problem, and keeps nothing. Then press Import. Rooms are imported by the Facility Administrator, equipment and tasks by a Supervisor, readings by the Facility Manager or a Supervisor.", keywords: ["upload sheet", "upload", "import", "excel", "csv", "spreadsheet", "bulk", "template", "many rooms", "many assets"] },
  { id: "ollie-stop-talking", question: "How do I stop Ollie talking?", answer: "Press the red Stop Ollie talking button at the bottom left of the page (or Esc on a keyboard). Closing Ollie's panel also stops it. To stop reading aloud for good, open Ollie, then sounds and voice, and untick Speak in English.", keywords: ["stop talking", "stop ollie", "mute", "silence", "voice off", "reading aloud", "speak"] },
  { id: "emergency-duty", question: "Who is called when an emergency is reported?", answer: "The duty crew on the Duty roster: the first duty Technician is assigned and both duty Technicians and the duty Supervisor are alerted, together with the facility's Facility Manager, Supervisors and the Super-Administrator. The hand-kept On-call Roster is used only when the facility has no roster or nobody is on duty.", keywords: ["emergency", "on call", "on-call", "called", "alert", "incident", "who responds", "duty"] },
  { id: "round-out-of-range", question: "A reading is outside the normal range. What do I do?", answer: "Check the reading again. If it is really out of range, press Not OK and say what is wrong (e.g. supply 14 °C, normal 6–8). Then press Report this fault under the item: the form is filled in with the reading and the range; choose the priority and Save fault. It becomes a Draft Work Order and you carry on with the round. If it is out of range but still acceptable (e.g. door open for loading), press OK and say why.", keywords: ["out of range", "outside", "range", "reading", "too high", "too low", "temperature", "not ok", "abnormal", "daily round"] },
  { id: "round-fault", question: "How do I report a fault found on the Daily round or the weekly checks?", answer: "Under the Not OK item press Report this fault, check the title, what was found and the priority, then Save fault. A Draft Work Order is created at once (the duty Supervisor and Technicians are copied) and the item shows \"Fault reported: FW-…\". Finish the round first; then open each fault listed under the round, add a photo and the location star, and submit it.", keywords: ["report", "fault", "work order", "round", "checklist", "weekly", "found", "defect", "raise"] },
  { id: "round-is-not-work-order", question: "Is the Daily round a Work Order?", answer: "No. Since December 2026 the Daily round (DR-…) and the weekly checks (WC-…) are checklists kept as their own records. When every item is recorded you complete it and it is kept read-only. Only a fault found becomes a separate Work Order, linked both ways. Older rounds before then were Work Orders and stay as history.", keywords: ["daily round", "work order", "checklist", "record", "weekly checks", "weekly", "is it"] },
  { id: "print", question: "How do I print the maintenance tasks, the Daily round or the roster?", answer: "Maintenance plan: choose the tab (Daily, Weekly, Monthly …), the equipment or Only my tasks, then press Print — what is shown is printed with what is checked and who does it. Daily round: Print checklist (paper form) prints every check with its Normal range and boxes to write in; enter the results in FMWorks the same day. Duty roster: Print this week (use Next for later weeks). A manual: open it and print from the PDF viewer, or Download it first.", keywords: ["print", "printing", "paper", "printout", "daily", "weekly", "monthly", "roster", "checklist", "manual"] },
  { id: "tech-manual-sla", question: "Where do I find the equipment manual and the SLA times?", answer: "Manuals: Maintenance plan › the task › O&M manual and documents — click the title to read it or Download to keep a copy (once a Supervisor or the Facility Manager has filed it). SLA: Site SLA in the top menu shows how fast each priority must be acknowledged, attended, made safe and fixed; each Work Order also shows its own countdown (green on track, amber 75% used, red missed).", keywords: ["manual", "download", "o&m", "where", "find", "technician", "how fast"] },
  { id: "pm-settings", question: "What do Off, Plan only, Full for critical equipment only and Full mean?", answer: "They decide whether FMWorks creates the maintenance Work Orders by itself. Off: nothing is planned or created; the plan stays on file. Plan only: dates and reminders show, but no Work Orders are created (create them by hand) and nothing counts as overdue. Full for critical equipment only: Work Orders are created automatically on the due day for critical equipment (e.g. chillers, cold rooms, fire pumps); the rest stays a plan. Full: a Work Order is created automatically for every task when it falls due, already assigned, and overdue work is tracked. In every setting the plan covers the next month and weekend dates move to Friday or Monday; the Daily round is created every day unless the setting is Off.", keywords: ["plan only", "full", "critical", "off", "setting", "planned maintenance setting", "automatic", "work orders created", "pm mode", "mode"] },
  { id: "pm-settings-who", question: "Who can change the planned maintenance setting?", answer: "The Facility Manager for his own facility, and the Super-Administrator for every facility: Maintenance plan › Planned maintenance setting › Change the setting, choose, give a reason (at least 5 characters) and Save. The change and reason are recorded, and the other one is told in Notices. Everyone else at the facility sees which setting is in use but cannot change it.", keywords: ["who", "change", "setting", "planned maintenance setting", "plan only", "full", "critical", "facility manager", "super administrator", "pm mode"] },
  { id: "om-manual", question: "What does \"No manual filed yet\" mean?", answer: "Nobody has uploaded that equipment's O&M (Operation and Maintenance) manual into FMWorks yet. A Supervisor, the Facility Manager or the Super-Administrator uploads the PDF on the Maintenance plan (Upload O&M manual); the Technician then opens it from the task before doing the check.", keywords: ["manual", "o&m", "no manual", "filed", "upload", "pdf", "operation and maintenance"] },
  { id: "roster-not-enough", question: "I don't have enough people for the automatic roster.", answer: "The automatic roster needs 4 Supervisors (one per crew) and at least 8 Technicians (two per shift). Ask the Super-Administrator to add staff in Users. Until then roster by hand: Duty roster › \"Roster this facility by hand\" (or \"Stop automatic roster\"), then assign each shift with Change. One Technician on a shift is allowed only where the facility has too few.", keywords: ["roster", "enough", "not enough", "supervisors", "technicians", "eight", "four", "crew", "manual", "ready"], roles: ["facility_manager", "facility_administrator", "administrator"] },
  { id: "roster-wont-save", question: "The roster will not save.", answer: "Read the red line under the form: it says what is wrong. Usually a crew has no Supervisor, the same person is picked twice, someone is not on this facility's staff (add them in Users first), fewer than eight Technicians are ticked for the automatic roster, or no reason is given. A shift that is already over cannot be changed.", keywords: ["roster", "save", "won't save", "cannot save", "error", "refused", "set up", "shift"], roles: ["facility_manager", "facility_administrator", "administrator"] },
  { id: "roster-back-to-back", question: "It says someone would work two shifts back to back.", answer: "No one may work a day shift and the night next to it (24 hours without rest). Choose someone else, or first change the shift next to it so that person is free.", keywords: ["back to back", "24 hours", "rest", "two shifts", "roster", "shift"] },
  { id: "roster-pairs", question: "How are the Technicians paired, and when does it change?", answer: "In Automatic, FMWorks pairs the Technicians afresh each month so everyone works with everyone (with eight Technicians, all pairs within seven months). The Supervisor stays with his crew. A crew keeps its pair for its whole 2 days and 2 nights, even across a month end. Shifts set by hand are kept as set.", keywords: ["pair", "paired", "partner", "rotate", "rotation", "month", "crew", "roster"] },
  { id: "roster-manual-automatic", question: "Automatic or Manual roster — what is the difference?", answer: "Automatic: FMWorks makes every shift from the four crews; you can still change single shifts. Manual: you assign the Supervisor and Technicians of each shift yourself; switching copies the next eight weeks as a start, and later shifts show Not assigned until you fill them. Switching back to Automatic lets FMWorks take over from the next shift (your hand-set shifts are kept on record).", keywords: ["manual", "automatic", "auto", "stop", "roster", "by hand", "myself", "assign"] },
  { id: "two-accounts", question: "I was signed out, or a button does nothing.", answer: "Two accounts in the same browser sign each other out. Use your own device, another browser or a private window for each person.", keywords: ["signed out", "logout", "log out", "browser", "private", "incognito", "button nothing"] },
  { id: "cant-see-facility", question: "I can't see my facility, drawing or Work Orders.", answer: "Your account may not be staff of the facility yet. Ask your Facility Administrator or the Super-Administrator to add you under Facilities › Add a staff member. A new facility also has no Work Orders until the first one is created.", keywords: ["facility", "drawing", "empty", "no work orders", "can't see", "cannot see", "missing", "staff"] },
  { id: "first-password", question: "Every page sends me back to sign in.", answer: "A new account must set its own password first. After Sign in, the Set your password page opens; save a new password of at least 12 characters. Also check you are not signed in as someone else in the same browser.", keywords: ["sign in", "login", "password", "first time", "redirect", "back to sign in"] },
  { id: "refresh", question: "Someone acted but my page has not changed.", answer: "Refresh the page (F5).", keywords: ["refresh", "not updated", "changed", "stale"] },
  { id: "filter-no-change", question: "The list did not change after I chose a status.", answer: "Press Apply filters after choosing. The line at the bottom (Page 1 of 1 · N records) shows whether the list changed. Closed and Cancelled are hidden unless you choose them or \"Finished\".", keywords: ["filter", "status", "apply", "closed", "cancelled", "list"] },
  { id: "test-hidden", question: "A test Work Order is missing from the list.", answer: "Test data is hidden. Use the \"… test Work Orders hidden — show\" link at the bottom of the list, or open it by its link.", keywords: ["test", "hidden", "missing", "WO-TEST"] },
  { id: "good-title", question: "How do I write a good Work Order?", answer: "Title: <equipment> <tag> <fault>. Description: what you saw, since when, what you did to make it safe and what is needed. Pick the exact area and pin the spot on the drawing. Add a before photo at Draft and after photos at completion.", keywords: ["write", "title", "description", "good", "how to", "create"] },
  { id: "priority", question: "Which priority should I choose?", answer: "Critical = danger to people or a key service stopped. High = serious, fix within the day. Medium = fix within a few days. Low = cosmetic or can wait.", keywords: ["priority", "critical", "high", "medium", "low", "urgent"] },
  { id: "area-missing", question: "My room is not in the Area list.", answer: "The facility's areas have not been added yet. Type the room in Location, create the Draft, then pin the spot on the drawing. Ask your Facility Administrator to add the area.", keywords: ["area", "room", "location", "list", "missing", "pin"] },
  { id: "quotations-how-many", question: "How many quotations do I need?", answer: "The facility's rule decides, based on the amount before GST. Facility 2 test data uses 1 quotation below S$1,000 and 3 from S$1,000. Attach them to the Draft before submitting, or after approval when the contractor is chosen.", keywords: ["quotation", "quote", "how many", "three", "contractor", "attach"] },
  { id: "emergency", question: "Something urgent broke. What do I do first?", answer: "Make it safe and fix it first; take photos and note the start and end times. Then use the red Emergency work done button to record it. The Approver reviews it afterwards.", keywords: ["emergency", "urgent", "broke", "breakdown", "safe", "now"] },
  { id: "approve-work-order", question: "How do I approve a Work Order (Supervisor, Facility Manager or Approver)?", answer: "There are two approvals. 1. Before the work: when it is Submitted for approval, open it, check the description, the location star, the Before photo and the quotation(s) (over S$1,000 needs 3), then press Approve Work and Quotation (within your limit), or Return to Draft with a reason. 2. After the work: when it is Submitted for Review, the Checking Technician endorses first; then the Verification readiness box says Ready for verification. Check the After photos, the job checklist and the final cost, and press Approve as Completed, or Reject & Reopen with a reason. You cannot approve a job you raised or did. Ask me \"walk me through this Work Order\" on the job and I show you each place.", keywords: ["approve", "approve work order", "how to approve", "supervisor approve", "approval", "approve as completed", "review", "verify", "sign off", "close the job", "what should the supervisor do", "supervisor"], roles: [...APPROVERS] },
  { id: "approve-as-completed", question: "The work is Submitted for Review. What do I do?", answer: "1. Wait for the named Checking Technician to endorse (the Checking Technician box shows who; you are told when done). 2. Read the Verification readiness box: when it says Ready for verification the buttons appear. 3. Emergency work: the after-the-fact quotation must be submitted by the Lead Technician (Submit for Approval in the Proposal / Quotation box); while it is still a Draft, Approve as Completed is refused. 4. Check the After photos, the job checklist results, the test report and the final cost. 5. Press Approve as Completed, tick the checks and confirm, or Reject & Reopen with the reason so the Technician can fix it.", keywords: ["submitted for review", "approve as completed", "review the work", "completed work", "review", "verification readiness", "reject", "reopen", "endorse first"], roles: [...APPROVERS] },
  { id: "no-approve-button", question: "There is no Approve button although the Work Order is ready.", answer: "You raised it or you are its Lead Technician. A different Approver, Supervisor or Facility Manager must approve it.", keywords: ["approve", "button", "missing", "own"], roles: [...APPROVERS] },
  { id: "no-review-button", question: "\"Submitted for Review\" but there is no Review button.", answer: "Read the Verification readiness box: it lists what is missing, such as Checking Technician's endorsement or the final cost. If it says Ready for verification, you may be the person who raised the job or its Lead Technician; a different approver must review it.", keywords: ["review", "submitted for review", "verification", "readiness", "button"], roles: [...APPROVERS] },
  { id: "completion-greyed", question: "Physical completion is greyed out or refused.", answer: "Record the work times, the work statement, labour hours, an after photo and the final cost, and confirm the actual costing yourself as Lead Technician (Cost Summary › Confirm Actual Costing).", keywords: ["physical completion", "greyed", "refused", "labour", "final cost", "complete"], roles: ["technician"] },
  { id: "labour-hours", question: "I can't enter the labour hours.", answer: "Hours and work performed are entered in the work record section once the Work Order is in progress, by the assigned Technician.", keywords: ["labour", "hours", "work performed", "record"], roles: ["technician"] },
  { id: "tech2", question: "What does the Checking Technician do?", answer: "The Checking Technician checks the finished work and endorses it. An approver names Checking Technician on the Work Order; it must be another Technician of the facility, not Lead Technician. The named Checking Technician is notified. (These roles used to be called Technician 1 and Technician 2: the Lead Technician does and records the work; the Checking Technician checks it.) It is named automatically: when a job gets its Lead Technician (assigned, accepted, taken over or handed over at the shift change), his partner on the Duty roster becomes the Checking Technician, and both are told. The Work Order shows it in a purple box at the top and in the Checking Technician box. The Facility Manager, a Supervisor or the Approver can still choose another. Ask me \"who is my Checking Technician?\" and I list your jobs with the one named on each.", keywords: ["technician 2", "technician 1", "checking technician", "lead technician", "endorse", "checker", "second technician", "who is my checking technician", "my checker", "shift partner", "handed over", "next shift", "who checks"] },
  { id: "contractor-missing", question: "The contractor I want is not in the list.", answer: "Only contractors approved for the facility appear. A new contractor goes through contractor admission: recommended, pre-qualified, approved for 2 trial jobs, then admitted.", keywords: ["contractor", "vendor", "missing", "list", "admission"] },
  { id: "finance-cant-confirm", question: "Finance can't confirm the invoice.", answer: "Click Open the invoice first, then tick \"I have checked the invoice against the approved amount\", enter the date received and press Confirm Invoice Received.", keywords: ["invoice", "confirm", "finance", "received"], roles: ["finance"] },
  { id: "duplicate-reference", question: "The app refuses my invoice number or payment reference.", answer: "That number is already recorded on another Work Order. Check the document and type the right one; don't rely on browser autofill.", keywords: ["invoice number", "payment reference", "duplicate", "refused"], roles: ["finance", "technician"] },
  { id: "no-payment", question: "The job is Completed but there is no invoice.", answer: "If no contractor quotation was approved, Lead Technician (or a Supervisor or Facility Manager) uses Propose No Payment Required, and a different approver uses Approve No Payment Required. The Work Order then closes. Finance sees the approved decision under No payment required — approved evidence on the Finance page, with the reason, proposer, independent approver and approval note.", keywords: ["no payment", "no invoice", "close", "completed"] },
  { id: "no-payment-evidence", question: "Where do I see Work Orders that needed no payment?", answer: "Open Finance. Under No payment required — approved evidence, each Work Order shows the facility, contractor or in-house, the reason, who proposed it, who independently approved it and the approval note and date. The Completed work register and its CSV include the same evidence. A closed no-payment row without an approved disposition is labelled Closed — no payment evidence and outlined in red for you to check.", keywords: ["no payment", "no-payment", "no payment required", "evidence", "finance evidence", "closed no payment", "no invoice", "why no payment"], roles: ["finance", "administrator"] },
  { id: "cancelled-timeline", question: "How do I read the Workflow timeline of a cancelled Work Order?", answer: "The timeline shows only what really happened. Green steps were done, each with who did it (Raised by, Submitted by, Approved by). The red Cancelled card gives the date, who cancelled it and the reason. The steps after that are greyed out and say Not reached: they never happened and nobody is responsible for them. The Overall box shows how long after it was raised it was cancelled. The person who raised a Work Order is shown as Raised by, not as a Technician. A planned-maintenance job raised by the maintenance plan starts with one card, Raised automatically by the maintenance plan, instead of Create the Draft and Submit for approval, because nobody prepared or submitted it. The Work Orders cancelled on 20 Nov 2026 say Cancelled by the trial clean-up (owner decision D-68): the owner reduced Preview to 10 open Work Orders while the facility is not fully staffed; that run used the Super-Administrator account, but it was not a personal decision on each job.", keywords: ["trial clean-up", "maintenance plan raised", "raised automatically", "create the draft", "submit for approval", "super administrator", "cancelled timeline", "cancelled work order", "workflow timeline", "not reached", "who cancelled", "why cancelled", "cancellation reason", "pending after cancelled", "raised by", "creator"] },
  { id: "cancelled", question: "Can a Cancelled Work Order be resumed?", answer: "No. If the work is still needed, the Technician who prepared it can raise it again as a new Draft.", keywords: ["cancelled", "resume", "reopen"] },
  { id: "email-missing", question: "I did not receive the email notice.", answer: "Check Spam. Notices always also appear in the app under Notices (the bell).", keywords: ["email", "notice", "spam", "notification"] },
  { id: "one-role", question: "Can one person have two roles?", answer: "Each account has one role. A person who needs two roles uses two accounts with two different email addresses.", keywords: ["role", "two roles", "both"], roles: [...SETUP] },
  { id: "designated-approver", question: "The Designated Approver list only shows the Administrator.", answer: "No Approver, Supervisor or Facility Manager is staff of that facility yet. Create their accounts, add them under Add a staff member, then reopen Settings.", keywords: ["designated approver", "approver list", "settings"], roles: [...SETUP] },
  { id: "setup-order", question: "How do I set up a new facility?", answer: "In this order: add the facility; upload the drawings (one PDF per sheet); add the areas; create the accounts; add each person as staff; choose the Designated Approver in Settings; then raise one test Work Order.", keywords: ["set up", "setup", "new facility", "order", "steps"], roles: [...SETUP] },
  { id: "area-codes", question: "What area code should I use?", answer: "2–20 capital letters, numbers or dashes, no dots. Room 1.01 of Facility 2 becomes F2-1-01.", keywords: ["area code", "code", "dots", "area"], roles: [...SETUP] },
  { id: "remove-personal", question: "How do I remove a tester after testing?", answer: "Super-Administrator: Users › the person's row › Remove personal details. Their name, email and contact number are deleted and the email is freed; their records stay as \"Former user NNNN\".", keywords: ["delete", "remove", "tester", "personal details", "email"], roles: ["administrator"] },
  { id: "save-hidden", question: "I can't find the Save button in the Users list.", answer: "Save is in the Actions column at the right-hand side of each row. If the table is wider than your screen, scroll it sideways.", keywords: ["save", "users", "button", "scroll", "actions"], roles: [...SETUP] },
  { id: "incident-what", question: "What is Report Emergency Incident?", answer: "It starts an emergency response for something happening now — fire, flood, lift entrapment, gas leak, chemical spill, electrical failure, medical or security emergency. It alerts the on-call responders at once and tracks the response on the Incident Operations Board. Make people safe and call 995 or site security first if lives are at risk. The repair afterwards is done through a Work Order linked to the incident.", keywords: ["report emergency incident", "emergency incident", "incident", "report emergency", "fire", "flood", "lift entrapment", "gas leak", "995"] },
  { id: "incident-vs-work-order", question: "Incident or Work Order — which do I use?", answer: "Incident: an emergency happening now that needs people to respond (danger, a key service stopped). Work Order: work to be done — a repair, servicing or an emergency fix already done (Emergency work done). After an incident is made safe, the repair is raised as a corrective Work Order linked to it.", keywords: ["incident", "work order", "difference", "which", "versus", "vs"] },
  { id: "incident-steps", question: "What are the steps of an incident response?", answer: "Reported → Acknowledged (the responder accepts it, before the deadline) → Mobilising → On Site → Rescue In Progress (if people are trapped) → Safe → Recovery → Closed. Only the next step is offered under Response action. Each step is recorded in the Response timeline.", keywords: ["incident", "steps", "acknowledge", "mobilise", "on site", "safe", "recovery", "response", "phase"] },
  { id: "on-call", question: "Who gets alerted for an emergency incident?", answer: "The on-call responders on the Emergency roster (Administration › On-call Roster). Keep the roster up to date so the right people are alerted.", keywords: ["on-call", "roster", "alert", "who", "notified", "responder"] },
  { id: "sla", question: "What is an SLA?", answer: "SLA (service level agreement) is the time the facility promises to respond to and fix a fault, set per priority: time to acknowledge, respond, attend, make safe and fix. FMWorks starts the clock when a Work Order is submitted and shows a countdown on it: green on track, amber when 75 % of the time is used, red when missed. Site SLA lists the approved times; managers see the results under SLA.", keywords: ["sla", "service level", "response time", "countdown", "deadline", "overdue", "kpi"] },
  { id: "who-acts", question: "Whose turn is it on this Work Order?", answer: "The Workflow timeline at the top of the Work Order names the next person, and the section they must act on is outlined in red for them. When it is not your turn, the yellow box names the person and what he must do. If you are an Approver, Supervisor, Facility Manager or Administrator and the job is stuck, press Tell him to do his part now beside the Verification blocked box: he gets a notice at once, so you do not have to chase him by phone.", keywords: ["whose turn", "next", "who", "timeline", "waiting", "blocked", "stuck"] },
  // F2-77/F2-78 (owner, 8 Dec 2026): "the app must inform each individual" — Ollie explains the button and the notice.
  { id: "tell-the-blocker", question: "I am waiting for someone on this Work Order. How do I tell him to act?", answer: "Open the Work Order. When it is not your turn, the yellow box says who is blocking it and what he must do (for example: Waiting for Farid Ismail (Checking Technician) to check the work and final cost, then endorse). If you are an Approver, Supervisor, Facility Manager or Administrator, press Tell him to do his part now beside the Verification blocked box: he gets a notice at once, the same person is not told again within 30 minutes, and the Work Order history records that you told him. He can only do his own part: a Checking Technician endorses, the Lead Technician submits the quotation, an Approver approves.", keywords: ["tell him", "tell him to do his part", "how do I tell him", "tell the technician", "remind", "remind him", "nudge", "chase", "chase him", "waiting for", "waiting for the technician", "blocked", "stuck", "job is stuck", "not moving", "nothing happening", "no response", "inform", "notice"] },
  // F2-76/F2-78 (owner, 8 Dec 2026): an endorsement that no longer covers the current figures was not accepted.
  { id: "endorsement-not-counted", question: "My endorsement no longer counts. What happened, and what do I do?", answer: "Your endorsement was accepted when you pressed Endorse as authentic. After that, the final cost or the after-the-fact quotation changed (a re-saved Final Cost Reconciliation, a different amount or a revised quotation), so your endorsement no longer covers the figures the Approver will approve, and it was not accepted for them. The app tells you, and your page marks that endorsement This endorsement no longer counts — it was not accepted for the current figures. Open Final Cost Reconciliation and the Proposal / Quotation box, check what changed, then tick the checks and press Endorse as authentic again. Until you do, the Approver cannot approve the job.", keywords: ["endorsement no longer counts", "my endorsement no longer counts", "endorsement was not accepted", "endorsement not accepted", "not accepted", "no longer counts", "endorsement stopped counting", "endorse again", "final cost changed", "superseded", "endorsement rejected"], roles: ["technician"] },
];

export function roleGroup(role: UserRole | null | undefined): "technician" | "approver" | "finance" | "other" {
  if (role === "technician") return "technician";
  if (role && APPROVERS.includes(role)) return "approver";
  if (role === "finance") return "finance";
  return "other";
}

/** The guide for a path: exact "/" for home, otherwise the longest matching prefix. */
export function guideForPath(pathname: string): PageGuide | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  let best: PageGuide | null = null;
  let bestLength = -1;
  for (const guide of PAGE_GUIDES) {
    for (const prefix of guide.paths) {
      const matches = prefix === "/" ? path === "/" : prefix.endsWith("/") ? path.startsWith(prefix) && path.length > prefix.length : path === prefix || path.startsWith(`${prefix}/`);
      if (matches && prefix.length > bestLength) {
        best = guide;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

export function stepsFor(guide: PageGuide, role: UserRole | null | undefined): readonly string[] {
  const own = (role ? guide.steps[role] : undefined) ?? (roleGroup(role) === "approver" ? guide.steps.approver : undefined);
  if (!own) return guide.steps.all ?? [];
  return guide.roleStepsOnly ? own : [...own, ...(guide.steps.all ?? [])];
}

/** UAT 3 Dec 2026 (owner): "Ollie must learn who he is guiding." The viewer's part on the Work Order in front of him. */
export type JobPart = { part?: "lead" | "checker" | "approver" | "raiser" | "none"; lead?: string; checker?: string; viewerIsNext?: boolean;
  /** F2-76/78 (owner, 8 Dec 2026): an endorsement given before the final cost changed no longer counts. */
  endorsementSuperseded?: boolean;
  /** F2-77/78: who the app says is blocking the job, in words ("Farid Ismail (Checking Technician) to check the work and final cost, then endorse"). */
  blocker?: string | null;
  /** F2-73/78: the after-the-fact quotation is still a Draft. */
  quotationDraft?: boolean };

/** What the Checking Technician does at each stage (null: nothing special). */
export function checkerAdvice(status: string, inHouse: boolean, lead?: string, superseded = false): string | null {
  const who = lead ? `${lead} (the Lead Technician)` : "the Lead Technician";
  if (["draft", "submitted", "approved"].includes(status)) return `You are the Checking Technician on this job. Nothing for you yet: ${who} does the work once it is approved and assigned. You will be told when it is ready for you to check.`;
  if (["assigned", "in_progress"].includes(status)) return `You are the Checking Technician on this job. Nothing to press yet: wait for ${who} to submit Physical Completion (you will be told). Meanwhile you may look at the job checklist, the photos and the work record as they are added. Then you check the work and endorse it.`;
  // F2-78 (owner, 8 Dec 2026): say plainly that an endorsement given before the figures changed was not accepted.
  if (status === "completed" && superseded) return `Your earlier endorsement no longer counts, and it was not accepted for the current figures: the final cost or the after-the-fact quotation changed after you endorsed it. Open the Final Cost Reconciliation and the Proposal / Quotation box, see what changed, then check the work again against the new figures, tick the checks, write what you checked and press Endorse as authentic. The Approver cannot approve the job until you do.`;
  if (status === "completed") return `Your turn: you are the Checking Technician. Check the work independently: the After photos and any test report under Evidence, every job checklist item (readings inside their Normal range; any Not OK has a note), the work performed statement, start and end times and labour hours${inHouse ? ", and that the cost is confirmed as no cost (in-house work)" : ", and the final cost against the approved quotation"}. Then go to Checking Technician endorsement, tick each check you did, write what you checked, and press Endorse as authentic. If anything does not match, do not endorse: tell ${who} or the Approver.`;
  if (["reviewed", "closed"].includes(status)) return "You were the Checking Technician on this job. Nothing more for you: it has been approved.";
  return null;
}

export function stageAdvice(status: string, role: UserRole | null | undefined, inHouse: boolean, job: JobPart = {}): { label: string; meaning: string; advice: string } | null {
  const stage = STAGE_GUIDES[status];
  if (!stage) return null;
  const group = roleGroup(role);
  let advice = group === "technician" ? stage.technician : group === "approver" ? stage.approver : group === "finance" ? stage.finance ?? stage.other : stage.other;
  const checker = job.part === "checker" ? checkerAdvice(status, inHouse, job.lead, job.endorsementSuperseded) : null;
  if (checker) return { label: stage.label, meaning: stage.meaning, advice: checker };
  // Owner, 5 Dec 2026 (F2-38, "go through internally"): one honest next step for each person at each stage.
  const lead = job.lead ?? "the Lead Technician";
  if (status === "cancelled") {
    const canRaise = group === "technician" && (job.part === "lead" || job.part === "raiser");
    return { label: stage.label, meaning: stage.meaning, advice: `Nothing to do: this Work Order was cancelled (the red Cancelled card says when, by whom and why).${canRaise ? " If the work is still needed, raise it again as a new Draft." : ""}` };
  }
  if (group === "technician" && job.part === "none" && ["draft", "submitted", "approved"].includes(status)) {
    return { label: stage.label, meaning: stage.meaning, advice: `You are not named on this job${job.lead ? ` (Lead Technician: ${job.lead})` : ""}, so there is nothing for you to press. Only the Lead Technician (or whoever raised it) finishes ${status === "draft" ? "the Draft and submits it" : "it"}. If you should do it instead and ${job.lead ?? "the Lead"} is off duty while you are on duty, press Take over this job (amber box); otherwise ask the Supervisor to make you the Lead (Change ↓ beside Lead Technician in the header), or ask ${job.lead ?? "the Lead"} to hand it over.` };
  }
  if (inHouse && status === "approved" && group === "technician") advice = "Approved. The Supervisor now assigns the Lead Technician and the Checking Technician; you are told at once when you can start.";
  if (inHouse && status === "approved" && group === "approver") advice = "Assign the Lead Technician (the one on duty now is suggested) and the Checking Technician under Who does the work. Both are told at once.";
  if (inHouse && status === "in_progress" && group === "approver") advice = `Nothing for you now. ${lead} does the work${job.checker ? `, ${job.checker} checks it` : ""}; you review it when it is Submitted for Review.`;
  if (inHouse && status === "assigned" && group === "approver") advice = `Nothing for you until the work is submitted. ${job.checker ? `Checking Technician: ${job.checker}.` : "Name the Checking Technician now if not named yet."}`;
  // F2-73/F2-78: while the after-the-fact quotation is a Draft, the Lead Technician is the one who must submit it.
  if (job.part === "lead" && status === "completed" && job.quotationDraft) advice = "You are the Lead Technician. Submit the after-the-fact quotation now: Proposal / Quotation › Submit for Approval (with a short recommendation note). The Checking Technician endorses it next, then the Approver approves the work as Completed. Until it is submitted the Approver is refused.";
  if (job.part === "lead" && status === "completed" && !job.quotationDraft) advice = `You are the Lead Technician. Your work is submitted. ${job.checker ? `Your Checking Technician, ${job.checker}, checks and endorses it` : "The Checking Technician checks and endorses it"}, then the Approver reviews it. If it is reopened, read the reason, fix it and submit again.`;
  // F2-77/F2-78 (owner, 8 Dec 2026): the Approver is told by name who is blocking, and that one button tells him.
  if (group === "approver" && status === "completed" && !job.viewerIsNext && job.blocker) advice = `Waiting for ${job.blocker}. If it is urgent, press "Tell him to do his part now" beside the Verification blocked box: he gets a notice at once (one every 30 minutes), and the attempt is recorded. You will be told when it is your turn to approve.`;
  if (group === "technician" && job.part === "none" && ["assigned", "in_progress", "completed"].includes(status)) advice = `You are not named on this job${job.lead ? ` (Lead Technician: ${job.lead}${job.checker ? `, Checking Technician: ${job.checker}` : ""})` : ""}, so there is nothing for you to press. If you are on duty and the Lead is not (for example on leave), you may see Take over this job: press it to carry on the work yourself.`;
  if (inHouse && status === "reviewed") advice = "In-house work: nothing more to pay. The Work Order closes.";
  if (inHouse && status === "draft" && group === "technician") advice = "In-house work: add a before photo and pin the location on the drawing (no quotation), then press Submit for approval.";
  // F2-62 (owner, 7 Dec 2026): once both are named, the Supervisor is told plainly who acts next, by name.
  const appointed = group === "approver" && !job.viewerIsNext ? appointedTechniciansNext(status, job.lead, job.checker) : null;
  if (appointed) advice = `Nothing else for you to do now. You have appointed ${appointed.lead} (Lead) and ${appointed.checker} (Checking). Next: ${appointed.lead} ${appointed.action}. You will be told when it is your turn (${appointed.turn}).`;
  return { label: stage.label, meaning: stage.meaning, advice };
}

/** Every page guide can also answer "what is ..." questions, so a page's own words are searchable. */
const PAGE_ANSWERS: readonly Faq[] = PAGE_GUIDES.map((guide) => ({
  id: `page-${guide.id}`,
  question: `About the ${guide.title} page`,
  answer: [guide.intro, ...(guide.steps.all ?? Object.values(guide.steps)[0] ?? [])].join(" "),
  keywords: [guide.title.toLowerCase()],
}));

const STOP = new Set(["the", "a", "an", "i", "my", "is", "to", "of", "in", "on", "it", "do", "how", "can", "what", "and", "for", "this", "be", "not", "t", "explain", "tell", "me", "about", "mean", "means", "please", "does", "you", "are", "why", "where", "when", "who", "which", "page", "work", "order", "orders", "app", "fmworks", "there", "any", "or", "we", "our"]);
// Owner, 2 Dec 2026 ("Train Ollie to be SMARTER"): Ollie understands the site team's own words. Short forms and
// other words for the same thing count as one word, word endings are ignored (photos = photo, recorded = record),
// and a typing slip in a longer word (aprove, chekclist) still finds the answer. No AI is used (D-74).
const MORE_STOP = new Set(["would", "could", "will", "shall", "with", "from", "at", "by", "as", "if", "so", "its", "im", "get", "got", "into",
  "has", "have", "had", "was", "were", "been", "am", "then", "than", "that", "these", "those", "they", "them", "their", "he", "his", "him", "she", "her", "us", "your"]);
const SAME: Record<string, string> = {
  picture: "photo", pictures: "photo", pic: "photo", pics: "photo", image: "photo", images: "photo", photograph: "photo", snapshot: "photo", foto: "photo", fotos: "photo",
  attach: "upload", attaching: "upload", attached: "upload", load: "upload", loading: "upload",
  tech: "technician", techs: "technician", technican: "technician", technicain: "technician",
  sup: "supervisor", supv: "supervisor", supvr: "supervisor", supervisior: "supervisor",
  fm: "manager", mgr: "manager",
  wo: "job", task: "job", tasks: "job", jobs: "job",
  approval: "approve", authorise: "approve", authorize: "approve", endorsement: "endorse",
  unable: "cannot", cant: "cannot", couldnt: "cannot", unsuccessful: "cannot", fail: "cannot", fails: "cannot", failed: "cannot",
  value: "reading", values: "reading", readings: "reading",
  checker: "checking", appoint: "assign", allocate: "assign",
  pin: "star", layout: "drawing",
  switchroom: "switch", aircon: "aircon", ac: "aircon", mc: "leave", whatsapp: "whatsapp", wa: "whatsapp",
  remove: "delete", erase: "delete", undo: "undo",
};
function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && /(ch|sh|x|ss)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  if (w.length > 3 && w.endsWith("e")) w = w.slice(0, -1);
  return w;
}
function words(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ")
    .filter((word) => word.length > 1 && !STOP.has(word) && !MORE_STOP.has(word))
    .map((word) => stem(SAME[word] ?? word));
}
/** A typing slip: one letter missing, extra, changed or two letters swapped, in words of six letters or more (so "vault" is not "fault"). */
function nearlySame(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 5 || Math.max(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  const tail = (x: string, y: string) => x === y;
  return tail(a.slice(i + 1), b.slice(i + 1)) || tail(a.slice(i + 1), b.slice(i)) || tail(a.slice(i), b.slice(i + 1))
    || (a[i] === b[i + 1] && a[i + 1] === b[i] && tail(a.slice(i + 2), b.slice(i + 2)));
}

/** Simple keyword match over the prepared answers; best first. Role-relevant answers get a small lift. */
/** M33: an answer written by the site team, matched like the built-in ones. */
export type TeamAnswer = { id: string; question: string; answer: string; keywords: string[] };
export function teamFaqs(answers: readonly TeamAnswer[]): Faq[] {
  return answers.map((item) => ({ id: `team-${item.id}`, question: item.question, answer: item.answer, keywords: item.keywords.length ? item.keywords : words(item.question) }));
}

export function searchHelp(query: string, role?: UserRole | null, limit = 5, extra: readonly Faq[] = []): Faq[] {
  const terms = words(query);
  if (terms.length === 0) return [];
  const lowered = query.toLowerCase();
  return [...extra, ...FAQS, ...PAGE_ANSWERS].map((faq) => {
    let score = 0;
    const covered = new Set<string>();
    for (const keyword of faq.keywords) if (lowered.includes(keyword.toLowerCase())) { score += 4; for (const w of words(keyword)) covered.add(w); }
    const questionWords = new Set(words(faq.question));
    const keywordWords = new Set(faq.keywords.flatMap(words));
    const answerWords = new Set(words(faq.answer));
    for (const term of terms) {
      if (keywordWords.has(term)) score += 3;
      if (questionWords.has(term)) score += 2;
      if (answerWords.has(term)) score += 1;
      if (keywordWords.has(term) || questionWords.has(term) || answerWords.has(term)) covered.add(term);
      else if ([...keywordWords, ...questionWords].some((word) => nearlySame(term, word))) { score += 2; covered.add(term); }
    }
    if (score > 0 && role && faq.roles?.includes(role)) score += 1;
    // UAT 18 Nov 2026: one shared word ("room") is not an answer to "Is there a room to store morphine?".
    // At least half of the question's own words must be found in the answer.
    const coverage = terms.filter((term) => covered.has(term)).length;
    return { faq, score: coverage * 2 >= terms.length ? score : 0 };
  })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.faq);
}

/**
 * Owner, 2 Dec 2026 ("Educate Ollie to learn to be smart"): when no answer fits well, the nearest answers are offered
 * as "Did you mean …?" instead of nothing (same matching, without the half-the-words rule; at least one strong word).
 */
export function didYouMean(query: string, role?: UserRole | null, extra: readonly Faq[] = [], limit = 3): Faq[] {
  const terms = words(query);
  if (terms.length === 0) return [];
  return [...extra, ...FAQS].map((faq) => {
    let score = 0;
    let matched = 0;
    const keywordWords = new Set(faq.keywords.flatMap(words));
    const questionWords = new Set(words(faq.question));
    for (const term of terms) {
      const before = score;
      if (keywordWords.has(term)) score += 3;
      else if (questionWords.has(term)) score += 2;
      else if ([...keywordWords, ...questionWords].some((word) => nearlySame(term, word))) score += 2;
      if (score > before) matched += 1;
    }
    if (score > 0 && role && faq.roles?.includes(role)) score += 1;
    // Two of the question's words must match (one when the question is a single word), so one shared word is not enough.
    return { faq, score: matched >= Math.min(2, terms.length) ? score : 0 };
  }).filter((entry) => entry.score >= 3).sort((a, b) => b.score - a.score).slice(0, limit).map((entry) => entry.faq);
}

/**
 * Owner, 2 Dec 2026 ("generate intelligent questions that users may ask"): questions each role is likely to ask,
 * offered as "Try asking" in Ollie's panel. Each one is answered by a prepared answer (guarded by a test).
 */
export const STARTER_QUESTIONS: Record<"technician" | "approver" | "finance" | "other", string[]> = {
  technician: [
    "How do I start the work on my job?",
    "Who is my Checking Technician?",
    "The duty technician cannot add photos",
    "Where are the job checklist items not yet recorded?",
    "How do I mark the location on the drawing?",
    "A reading is outside the normal range on the checklist",
    "How do I do the weekly sprinkler pump test?",
    "How do I hand over a job to the next shift?",
  ],
  approver: [
    "How do I approve the work order?",
    "Who should I assign the work order to?",
    "Why does a planned job need approval?",
    "The work is Submitted for Review. What do I do?",
    "Is my facility ready?",
    "How do I teach Ollie an answer?",
    "How many quotations do I need?",
    "Who is called when an emergency is reported?",
  ],
  finance: [
    "Finance can't confirm the invoice",
    "The job is Completed but there is no invoice",
    "Where do I see Work Orders that needed no payment?",
    "The app refuses my invoice number",
  ],
  other: [
    "How do I raise a new Work Order?",
    "Something urgent broke. What do I do first?",
    "Whose turn is it on this Work Order?",
  ],
};
export function starterQuestions(role: UserRole | null | undefined): string[] {
  return STARTER_QUESTIONS[roleGroup(role)];
}

export function relatedFaqs(guide: PageGuide | null, role?: UserRole | null): Faq[] {
  const ids = guide?.related ?? [];
  const chosen = ids.map((id) => FAQS.find((faq) => faq.id === id)).filter((faq): faq is Faq => Boolean(faq));
  return chosen.filter((faq) => !faq.roles || !role || faq.roles.includes(role) || chosen.length <= 2);
}
