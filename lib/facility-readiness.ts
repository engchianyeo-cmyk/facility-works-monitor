/**
 * Release 3 / M45 (owner, agreed 30 Nov 2026): is a facility ready for FMWorks? Each check is red (must fix before go-live),
 * amber (should fix) or green, with where to fix it. Pure: built from the counts of facility_readiness().
 */
export type Readiness = {
  ok: boolean; facility_id: string; code: string; name: string;
  staff: Partial<Record<"facility_manager" | "facility_administrator" | "supervisor" | "technician" | "approver" | "finance", number>>;
  staff_without_mobile: number; areas: number; areas_hidden: number; areas_with_level: number; areas_placed: number; drawings: number;
  assets: number; assets_critical: number; assets_without_room: number; assets_with_manual: number; critical_without_manual: number;
  tasks: number; critical_without_task: number; tasks_with_checklist: number; daily_round_enabled: boolean; round_items: number;
  round_readings_without_range: number; roster: { mode: string; technicians: number } | null; sla_agreements: number; sla_own: number;
  pm_mode: string; designated_approver: boolean | null;
};
export type Light = "red" | "amber" | "green";
export type ReadinessCheck = { key: string; title: string; light: Light; detail: string; fix: { label: string; href: string } | null };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function readinessChecks(r: Readiness, canAdminister = false): ReadinessCheck[] {
  const s = (role: keyof Readiness["staff"]) => r.staff?.[role] ?? 0;
  const users = canAdminister ? { label: "Add or change staff", href: "/administration/users" } : { label: "See who is listed", href: "/facility-team" };
  const checks: ReadinessCheck[] = [];
  const missingRoles = [s("facility_manager") ? null : "a Facility Manager", s("supervisor") ? null : "a Supervisor", s("technician") ? null : "Technicians", s("finance") ? null : "Finance"].filter(Boolean);
  checks.push({
    key: "staff", title: "Staff and roles",
    light: !s("facility_manager") || !s("technician") ? "red" : missingRoles.length || s("technician") < 2 ? "amber" : "green",
    detail: `${plural(s("facility_manager"), "Facility Manager")}, ${plural(s("supervisor"), "Supervisor")}, ${plural(s("technician"), "Technician")}, ${plural(s("finance"), "Finance user")}`
      + (missingRoles.length ? `. Missing: ${missingRoles.join(", ")}.` : s("technician") < 2 ? ". A second Technician is needed to check the work." : "."),
    fix: users,
  });
  checks.push({
    key: "mobiles", title: "Work mobiles (Tel. and WhatsApp)", light: r.staff_without_mobile ? "amber" : "green",
    detail: r.staff_without_mobile ? `${plural(r.staff_without_mobile, "person", "people")} (Facility Manager, Supervisors, Technicians) without a work mobile.` : "Everyone has a work mobile.",
    fix: r.staff_without_mobile ? users : null,
  });
  checks.push({
    key: "rooms", title: "Rooms (Area / room list)",
    light: !r.areas ? "red" : r.areas_with_level < r.areas ? "amber" : "green",
    detail: !r.areas ? "No rooms listed: Work Orders cannot name the room." : `${plural(r.areas, "room")} listed${r.areas_with_level < r.areas ? `, ${r.areas - r.areas_with_level} without a storey` : ""}${r.areas_hidden ? `; ${r.areas_hidden} hidden` : ""}.`,
    fix: { label: "Rooms below (hide or show)", href: "#rooms" },
  });
  checks.push({
    key: "drawings", title: "Layout drawings", light: r.drawings ? "green" : "red",
    detail: r.drawings ? `${plural(r.drawings, "drawing")} uploaded.` : "No drawings: locations cannot be marked.",
    fix: { label: r.drawings ? "See the drawings" : "Upload drawings", href: canAdminister ? "/administration/facilities" : "/drawings" },
  });
  checks.push({
    key: "rooms-on-drawings", title: "Rooms placed on the drawings",
    light: !r.areas ? "amber" : r.areas_placed >= r.areas ? "green" : "amber",
    detail: `${r.areas_placed} of ${r.areas} rooms pinned on a drawing. Until then Ollie finds the floor plan from the room number.`,
    fix: canAdminister ? { label: "Place rooms on the drawings", href: "/administration/facility-locations" } : null,
  });
  checks.push({
    key: "equipment", title: "Equipment (asset register)",
    light: !r.assets ? "red" : r.assets_without_room ? "amber" : "green",
    detail: !r.assets ? "No equipment listed." : `${plural(r.assets, "item")} (${r.assets_critical} critical)${r.assets_without_room ? `; ${r.assets_without_room} with a location that names none of the listed rooms` : ""}.`,
    fix: { label: "Open Assets", href: "/assets" },
  });
  checks.push({
    key: "tasks", title: "Planned maintenance tasks",
    light: !r.tasks ? "red" : r.critical_without_task ? "amber" : "green",
    detail: !r.tasks ? "No active maintenance tasks." : `${plural(r.tasks, "active task")}${r.critical_without_task ? `; ${r.critical_without_task} critical equipment without any task` : "; every critical item has one"}. ${r.tasks_with_checklist} with a job checklist.`,
    fix: { label: "Open the Maintenance plan", href: "/maintenance-plan" },
  });
  // D-84 (owner, 3 Dec 2026): every routine planned maintenance task has a job checklist (ad-hoc Work Orders have none).
  const withoutChecklist = Math.max(0, (r.tasks ?? 0) - (r.tasks_with_checklist ?? 0));
  checks.push({
    key: "checklists", title: "Job checklists on planned maintenance",
    light: !r.tasks ? "amber" : withoutChecklist ? "amber" : "green",
    detail: !r.tasks ? "No active maintenance tasks yet." : withoutChecklist
      ? `${plural(withoutChecklist, "active task")} without a job checklist. Every planned task needs one (each reading with its Normal range); its Work Orders then carry it.`
      : `Every active task (${r.tasks}) has a job checklist.`,
    fix: { label: "Open the Maintenance plan (task > Job checklist)", href: "/maintenance-plan" },
  });
  checks.push({
    key: "manuals", title: "O&M manuals", light: !r.assets_critical ? "green" : r.critical_without_manual ? "amber" : "green",
    detail: r.critical_without_manual ? `${r.critical_without_manual} of ${r.assets_critical} critical items have no O&M manual uploaded.` : "Every critical item has its O&M manual.",
    fix: { label: "Open Assets (upload on each item)", href: "/assets" },
  });
  checks.push({
    key: "round", title: "Daily round and reading ranges",
    light: !r.daily_round_enabled || !r.round_items ? "amber" : r.round_readings_without_range ? "amber" : "green",
    detail: !r.daily_round_enabled ? "The Daily round is switched off." : !r.round_items ? "No checklist items yet."
      : `${plural(r.round_items, "item")}${r.round_readings_without_range ? `; ${r.round_readings_without_range} readings without a Normal range` : "; every reading has a Normal range"}.`,
    fix: { label: "Set up the round", href: `/daily-round/setup?facility=${r.facility_id}` },
  });
  checks.push({
    key: "roster", title: "Duty roster", light: !r.roster ? "red" : "green",
    detail: !r.roster ? "No duty roster: on-duty alerts, recommendations and handovers need one." : `${r.roster.mode === "manual" ? "Manual" : "Automatic"} roster with ${plural(r.roster.technicians, "Technician")}.`,
    fix: { label: "Open the Duty roster", href: "/roster" },
  });
  checks.push({
    key: "sla", title: "Service levels (SLA)", light: r.sla_agreements ? "green" : "amber",
    detail: r.sla_own ? `${plural(r.sla_own, "SLA")} for this facility.` : r.sla_agreements ? "Using the general SLA (no facility-specific one)." : "No SLA: response and repair times are not measured.",
    fix: { label: "Open Site SLA", href: "/sla" },
  });
  checks.push({
    key: "pm-mode", title: "Planned maintenance setting",
    light: r.pm_mode === "off" ? "red" : r.pm_mode === "plan_only" ? "amber" : "green",
    detail: r.pm_mode === "off" ? "Off: no planned maintenance runs." : r.pm_mode === "plan_only" ? "Plan only: tasks are planned but no Work Orders are made."
      : r.pm_mode === "full_critical" ? "Full for critical equipment: Work Orders are made for critical items." : "Full: Work Orders are made for all planned tasks.",
    fix: { label: "Change the setting", href: "/maintenance" },
  });
  checks.push({
    key: "approver", title: "Designated Approver", light: r.designated_approver ? "green" : "amber",
    detail: r.designated_approver ? "Set." : "Not set: approvals go to anyone within their limit.",
    fix: canAdminister ? { label: "Facility settings", href: "/administration/facilities" } : null,
  });
  return checks;
}

export function readinessSummary(checks: ReadinessCheck[]): { red: number; amber: number; green: number; text: string } {
  const red = checks.filter((c) => c.light === "red").length, amber = checks.filter((c) => c.light === "amber").length, green = checks.length - red - amber;
  const text = red ? `Not ready yet: ${red} must be fixed${amber ? `, ${amber} should be` : ""}.` : amber ? `Nearly ready: ${amber} to improve.` : "Ready: every check is green.";
  return { red, amber, green, text };
}

/** Ollie: "Is my facility ready?", "readiness", "what is missing in my facility?", "go-live check". */
export function asksAboutFacilityReadiness(question: string): boolean {
  const q = question.toLowerCase();
  if (/\brost(er|ers|ering)\b|\bshifts?\b|\bcrews?\b/.test(q)) return false; // the roster question has its own answer
  return /\breadiness\b|\bgo[- ]?live\b/.test(q)
    || (/\b(facility|site|building|warehouse|set ?up|setup)\b/.test(q) && /\bready\b|\bmissing\b|\bcomplete\b|\bnot done\b|\bstill to do\b|\bset up\b/.test(q));
}
