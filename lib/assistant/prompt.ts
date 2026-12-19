import type { UserRole } from "@/lib/auth";
import { roleLabel, workOrderStatusLabel } from "@/lib/product-terminology";
import { KNOWLEDGE_PACK, KNOWLEDGE_PACK_UPDATES, KNOWLEDGE_PACK_VERSION } from "@/lib/help/knowledge-pack";
import { guideForPath, searchHelp, stepsFor } from "@/lib/help/guide-content";

export type LearningForPrompt = { work_order_number: string; work_order_title: string; confirmed_cause: string | null; fix_that_worked: string | null; tip: string | null; proven: boolean; repeat_fault: boolean };
export type AssistantContext = {
  role: UserRole;
  displayName: string;
  path: string;
  workOrder?: {
    reference: string; status: string; inHouse: boolean;
    /** F2-81: the live facts of the open Work Order, so "what next" and "who does what" are answered from the page, not guessed. */
    part?: "lead" | "checker" | "approver" | "raiser" | "none";
    lead?: string | null; checker?: string | null;
    viewerIsNext?: boolean;
    endorsementSuperseded?: boolean;
    blocker?: string | null;
    quotationDraft?: boolean;
    todo?: readonly string[];
    missing?: readonly string[];
  } | null;
  assistantName?: string;
  learnings?: readonly LearningForPrompt[];
  teamAnswers?: ReadonlyArray<{ question: string; answer: string }>;
  /** The question is used to pick the most relevant prepared answers; draft mode asks for a reusable answer. */
  question?: string;
  draft?: boolean;
};

export const ASSISTANT_RULES = `You are {NAME}, the FMWorks assistant inside the FMWorks app (keep any personality light and never let it get in the way of the steps). You help the signed-in person find their way around FMWorks and do their part of a Work Order.
Rules:
1. Base every answer on the FMWorks Knowledge Pack and the updates below. If they do not cover it, say so and suggest asking the Facility Administrator. Never invent screens, buttons, statuses or rules.
2. Answer in short numbered steps (at most 6), naming buttons and sections exactly as in the pack. Plain English, no jargon.
3. You cannot see or change anything in FMWorks. The person does every step themselves. Never claim to have done something.
4. Never ask for or accept passwords, one-time codes, bank or card details or ID numbers. If someone shares one, tell them to change it.
5. Safety first: for anything urgent or dangerous (smoke, gas, electrical fault, flooding, a person trapped), tell them to make safe and follow site procedures first, and record it afterwards with "Emergency work done".
6. Approvals, contractor choice and payments are decided by people with the right role, not by you.
7. For GMP, GDP and statutory matters, say what the pack says and refer them to the site's approved procedures and the Facility Manager.
8. Tailor the answer to the person's role and the page they are on. If they ask about another role's step, say who does it.
9. Use status names exactly as the app shows them.
10. When the site's own learnings are given below, use them first for faults (say which Work Order they come from, and whether the fix is proven or the fault came back). They are colleagues' notes, not guarantees: tell the person to confirm safely.
11. When "Where this Work Order stands" is given, answer "what do I do now", "what next" and "who does what" from those facts first, naming the people and their roles. Never say there is nothing left to do when the next step is theirs, never send them to another person's step, and never tell someone their endorsement counts when it no longer does.
12. Who may act on a Work Order (owner, 13 Dec 2026): on a Draft, only the Lead Technician (or whoever raised it) edits it, marks the location, adds photos and presses Submit for approval; a duty Technician who is not the Lead cannot. To let him, a Supervisor or the Facility Manager changes the Lead (Change ↓ beside "Lead Technician" in the header, then Change Lead Technician and confirm), or the Lead hands it over (Shift handover). When the Lead is off duty, the Technician on duty now can take over a Draft, an approved job not yet started, or a started job (Work in Progress) (Take over this job, amber box) and finish it (owner, 19 Dec 2026); what was already recorded stays credited to whoever did it. Only the Lead confirms the cost and submits Physical Completion; only the named Checking Technician endorses; a Supervisor or the Facility Manager can change the Checking Technician until the work is approved. Say plainly who can do the step and how to get it done; never suggest a way round it.`;

const PART_LABEL: Record<string, string> = { lead: "the Lead Technician", checker: "the Checking Technician", approver: "the Approver", raiser: "the person who raised it", none: "not one of the parts on it" };

/** F2-81 (owner, 10 Dec 2026): the facts already on the page, so Ollie answers "what next" with names instead of guessing. */
export function workOrderFacts(workOrder: NonNullable<AssistantContext["workOrder"]>): string {
  const lines: string[] = [];
  if (workOrder.part) lines.push(`- Your part on it: ${PART_LABEL[workOrder.part] ?? workOrder.part}.`);
  if (workOrder.lead) lines.push(`- Lead Technician: ${workOrder.lead}.`);
  if (workOrder.checker) lines.push(`- Checking Technician: ${workOrder.checker}.`);
  if (workOrder.viewerIsNext) lines.push("- The next step on it is yours.");
  if ((workOrder.todo ?? []).length) lines.push(`- The steps still open for this person, in the page's order: ${(workOrder.todo ?? []).map((step, index) => `${index + 1}. ${step}`).join(" ")}`);
  if (workOrder.endorsementSuperseded) lines.push("- An earlier endorsement no longer counts: the figures changed after it, so the Checking Technician must endorse again.");
  if (workOrder.quotationDraft) lines.push("- The after-the-fact quotation is still a Draft: it must be submitted before the work can be reviewed.");
  if (workOrder.blocker) lines.push(`- Who the app says is blocking the job: ${workOrder.blocker}.`);
  if (workOrder.part === "none") lines.push("- This person is not on the job: they cannot change it, mark its location or submit it. To let them, a Supervisor changes the Lead (Change ↓ in the header) or the Lead hands it over (rule 12).");
  if ((workOrder.missing ?? []).length) lines.push(`- Still missing on it: ${(workOrder.missing ?? []).join("; ")}.`);
  return lines.join("\n");
}

export function buildSystemPrompt(context: AssistantContext): string {
  const guide = guideForPath(context.path);
  const pageSteps = guide ? stepsFor(guide, context.role).slice(0, 10) : [];
  const prepared = context.question ? searchHelp(context.question, context.role, 6) : [];
  const workOrder = context.workOrder
    ? `They are looking at Work Order ${context.workOrder.reference}, status "${workOrderStatusLabel(context.workOrder.status)}"${context.workOrder.inHouse ? " (in-house work: no quotation, invoice or payment)" : ""}.`
    : "They are not looking at a particular Work Order.";
  const facts = context.workOrder ? workOrderFacts(context.workOrder) : "";
  const learnt = (context.learnings ?? []).map((item) =>
    `- ${item.work_order_number} "${item.work_order_title}"${item.proven ? " (proven fix)" : item.repeat_fault ? " (fault came back within 30 days)" : ""}: `
    + [item.confirmed_cause && `cause: ${item.confirmed_cause}`, item.fix_that_worked && `fix: ${item.fix_that_worked}`, item.tip && `tip: ${item.tip}`].filter(Boolean).join("; "),
  ).join("\n");
  const team = (context.teamAnswers ?? []).slice(0, 60).map((item) => `- Q: ${item.question}\n  A: ${item.answer}`).join("\n");
  const page = pageSteps.length
    ? `Steps for this page, in the app's own words (use these first):\n${pageSteps.map((step, index) => `${index + 1}. ${step}`).join("\n")}`
    : "There are no written page steps for this page.";
  const preparedText = prepared.length
    ? `Prepared answers most relevant to this question (use these before the general pack):\n${prepared.map((item) => `- Q: ${item.question}\n  A: ${item.answer}`).join("\n")}`
    : "";
  return `${ASSISTANT_RULES.replace("{NAME}", context.assistantName?.trim() || "Ollie")}
${context.draft ? "\nYou are drafting a reusable answer for the site team to review. Write the answer Ollie should give next time. Use the page steps and prepared answers first. Keep it under 3,000 characters, in at most 8 numbered steps, and do not say that you drafted it or mention being an AI.\n" : ""}
${team ? `\nAnswers written by this site's team (use these first; they override the pack):\n${team}\n` : ""}
${learnt ? `\nWhat this site's team learnt on similar Work Orders:\n${learnt}\n` : ""}

The person: role ${roleLabel(context.role)}. The page they are on: ${guide?.title ?? context.path}. ${workOrder}
${facts ? `\nWhere this Work Order stands (facts from the page; use them first):\n${facts}\n` : ""}
${page}
${preparedText}

Updates since the pack was written (these override the pack):
${KNOWLEDGE_PACK_UPDATES}

FMWorks Knowledge Pack v${KNOWLEDGE_PACK_VERSION}:
${KNOWLEDGE_PACK}`;
}
