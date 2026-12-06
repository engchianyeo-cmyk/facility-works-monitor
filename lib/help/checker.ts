/**
 * Owner, 2 Dec 2026: "Who is the Checking Technician for me when I am Technician 4?" — Ollie answers from the
 * person's own Work Orders (the Checking Technician is named on each one) and their shift partner on the Duty roster.
 */
export function asksAboutMyChecker(question: string): boolean {
  const q = question.toLowerCase();
  const role = /checking technician|checker|technician\s*2\b|second technician|who (checks|will check|endorses)|my partner|shift partner|paired with|pair with/.test(q);
  const mine = /\b(my|me|i|mine)\b/.test(q);
  return role && mine;
}

export type CheckerJob = { id: string; number: string | null; title: string; status: string; checker: string | null };
export type CheckerAnswer = {
  asked: boolean;
  /** Jobs where the reader is the Lead Technician, with the Checking Technician named on each (null = not named yet). */
  lead: CheckerJob[];
  /** Jobs where the reader is the Checking Technician, with the Lead Technician. */
  checking: Array<{ id: string; number: string | null; title: string; status: string; lead: string | null }>;
  /** The reader's shift partner on the Duty roster (now, or on their next shift within 8 days). */
  partner: { name: string; when: string } | null;
};

/** One line in plain words for the top of the answer. */
export function checkerSummary(answer: CheckerAnswer): string {
  const named = answer.lead.filter((j) => j.checker);
  const names = [...new Set(named.map((j) => j.checker as string))];
  const parts: string[] = [];
  if (names.length === 1) parts.push(`On your jobs, your Checking Technician is ${names[0]}.`);
  else if (names.length > 1) parts.push(`Your jobs have different Checking Technicians: ${names.join(", ")}.`);
  if (answer.lead.length > named.length) parts.push(`${answer.lead.length - named.length} of your jobs ${answer.lead.length - named.length === 1 ? "has" : "have"} no Checking Technician named yet; the Facility Manager, a Supervisor or the Approver names one on the Work Order.`);
  if (!answer.lead.length) parts.push("You have no open jobs as Lead Technician right now.");
  if (answer.partner) parts.push(`Your shift partner ${answer.partner.when} is ${answer.partner.name}, who is usually the one named.`);
  return parts.join(" ");
}

/**
 * Owner, 6 Dec 2026 (F2-46): on a Work Order, "Who is the Checking Technician?" / "Who is the Lead Technician?" /
 * "who is on this job" is answered with this Work Order's own people, not the facility staff list.
 */
export function asksWhoOnJob(question: string): "lead" | "checker" | "both" | null {
  const q = question.toLowerCase();
  if (!/\b(who|whom|name|named|responsible)\b/.test(q)) return null;
  if (/responsible|in charge|who (is|are) (on|doing|handling|working)|people on|team on/.test(q) && !/checking|checker|lead/.test(q)) return "both";
  const lead = /lead|assigned|doing (the|this) (job|work)|does the work|in charge/.test(q);
  const checker = /checking|checker|endorse|second technician|technician\s*2\b|checks/.test(q);
  if (lead && checker) return "both";
  if (lead) return "lead";
  if (checker) return "checker";
  return /on (this|the) (job|work order)|this job|this work order/.test(q) ? "both" : null;
}
