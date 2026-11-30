/**
 * Ollie (owner, 23 Nov 2026): "who are the users in Facility 2?" — answered from the facility's own staff list,
 * which each person may see only for their own facilities (the Super-Administrator for all).
 */
export type PeopleIntent = { roles: string[]; onCall: boolean; rosterHelp: boolean };

const ROLE_WORDS: Array<[RegExp, string]> = [
  [/\btechnicians?\b|\btechs?\b/, "technician"],
  [/\bsupervisors?\b/, "supervisor"],
  [/\bfacility managers?\b|\bfm\b|\bmanagers?\b/, "facility_manager"],
  [/\bapprovers?\b/, "approver"],
  [/\bfinance\b|\baccounts?\b/, "finance"],
  [/\bfacility administrators?\b|\bfacility admins?\b/, "facility_administrator"],
  // Owner, 29 Nov 2026: "Ollie does not know the Super Administrator".
  [/\bsuper[- ]?admin(istrator)?s?\b|(?<!facility )\badmin(istrator)?s?\b|\bsystem owner\b/, "administrator"],
];

/** Does the question ask about people? Returns the roles asked about (none = everyone) and whether it asks who is on call. */
export function peopleIntent(question: string): PeopleIntent | null {
  const q = ` ${question.toLowerCase()} `;
  // Owner, 29 Nov 2026: "who is on roster today" — the roster, shift and duty words count as asking who is on call.
  const onCall = /\bon[- ]?call\b|\bstandby\b|\bon duty\b|\bduty\b|\brost(er|ered|ering)\b|\bon shift\b|\bshifts?\b|\bworking (today|tonight|now)\b|\bemergency contact/.test(q);
  const roles = ROLE_WORDS.filter(([pattern]) => pattern.test(q)).map(([, role]) => role)
    // "facility manager" also matches "manager"; keep one.
    .filter((role, index, list) => list.indexOf(role) === index);
  const asksWho = /\bwho\b|\bwhom\b|\busers?\b|\bstaff\b|\bteam\b|\bpeople\b|\bpersonnel\b|\bcontacts?\b|\bphone\b|\bnumbers?\b|\blist\b|\bnames?\b/.test(q);
  // Owner, 29 Nov 2026: help for a Facility Manager making the roster ("is my facility ready", "I can't make the roster").
  const rosterHelp = /\brost(er|ers|ering)\b|\bshifts?\b|\bcrews?\b/.test(q)
    && /\bready\b|\bset ?up\b|\bmake\b|\bcreate\b|\bbuild\b|\bplan\b|\bhow\b|\bhelp\b|\bdifficult|\bproblem|\bcan'?t\b|\bcannot\b|\bunable\b|\bwon'?t\b|\bsave\b|\benough\b|\bmanual|\bautomatic|\bassign/.test(q);
  if (rosterHelp) return { roles, onCall: true, rosterHelp };
  if (!onCall && !(asksWho && (roles.length > 0 || /\busers?\b|\bstaff\b|\bteam\b|\bpeople\b|\bpersonnel\b|\bwho works\b/.test(q)))) return null;
  return { roles, onCall, rosterHelp: false };
}

const NUMBER_WORDS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
const normalise = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, (word) => NUMBER_WORDS[word])} `;

/** The facilities a question names ("Facility 2", "facility one", a code such as F2-PW); none named = all. */
export function facilitiesNamed<T extends { name: string; code?: string | null }>(question: string, facilities: T[]): T[] {
  const q = normalise(question);
  const named = facilities.filter((facility) => {
    const name = normalise(facility.name).trim();
    const short = name.split(" ").slice(0, 2).join(" "); // "facility 2" from "Facility 2 — Pharma Warehouse"
    const code = facility.code ? normalise(facility.code).trim() : "";
    const number = short.split(" ")[1];
    // A misspelt "Fcility 2" or "fac 2" still names Facility 2 (a word starting with f, then its number).
    const misspelt = /^\d+$/.test(number ?? "") && new RegExp(` f[a-z]* ${number} `).test(q);
    return (name && q.includes(` ${name} `)) || (short.split(" ").length === 2 && q.includes(` ${short} `)) || (code.length >= 2 && q.includes(` ${code} `)) || misspelt;
  });
  return named.length ? named : facilities;
}

export const ROLE_TITLES: Record<string, string> = {
  facility_administrator: "Facility Administrator", facility_manager: "Facility Manager", supervisor: "Supervisor",
  technician: "Technician", approver: "Approver", finance: "Finance", administrator: "Super-Administrator",
};
export const ROLE_ORDER = ["facility_administrator", "facility_manager", "supervisor", "technician", "approver", "finance"];

/** M41: can a facility be rostered automatically, and what to do if not (Ollie's roster help, owner 29 Nov 2026). */
export function rosterReadiness(supervisors: number, technicians: number, mode: "automatic" | "manual" | null): { ready: boolean; text: string } {
  const has = `${supervisors} Supervisor${supervisors === 1 ? "" : "s"} and ${technicians} Technician${technicians === 1 ? "" : "s"}`;
  if (mode === "manual") return { ready: true, text: `Rostered by hand (Manual), with ${has}. Assign each shift on Duty roster › Change; shifts marked "Not assigned" still need people.` };
  if (mode === "automatic") return { ready: true, text: `FMWorks makes this roster (Automatic), with ${has}. To change one shift use Change; to plan every shift yourself choose "Stop automatic roster".` };
  if (supervisors >= 4 && technicians >= 8) return { ready: true, text: `Ready for an automatic roster: ${has}. Open Duty roster › Set up the roster, pick a start date and a Supervisor for each crew, tick the Technicians, give a reason and save.` };
  const missing = [supervisors < 4 ? `${4 - supervisors} more Supervisor${4 - supervisors === 1 ? "" : "s"}` : "", technicians < 8 ? `${8 - technicians} more Technician${8 - technicians === 1 ? "" : "s"}` : ""].filter(Boolean).join(" and ");
  return { ready: false, text: `Not enough people for an automatic roster yet: ${has}; it needs 4 Supervisors and 8 Technicians (${missing}). Ask the Super-Administrator to add them in Users, or roster the facility by hand now: Duty roster › "Roster this facility by hand".` };
}
