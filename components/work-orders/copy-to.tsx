"use client";

import { useEffect, useMemo, useState } from "react";
import { operationalLabel } from "@/lib/product-terminology";

type Person = { id: string; name: string; role: string };

/**
 * Owner, 30 Nov 2026: Copy to — the chosen facility's Supervisors, Technicians and managers are listed; the duty
 * Supervisor and duty Technicians (Duty roster) are ticked for you; everyone else is the decision of the person raising
 * the job. Finance is copied automatically on completion.
 */
export default function CopyTo({ facilityId, staffByFacility, dutyByFacility, others }: {
  facilityId: string; staffByFacility: Record<string, Person[]>; dutyByFacility: Record<string, string[]>; others: Person[];
}) {
  const staff = useMemo(() => staffByFacility[facilityId] ?? [], [staffByFacility, facilityId]);
  const duty = useMemo(() => new Set(dutyByFacility[facilityId] ?? []), [dutyByFacility, facilityId]);
  const [checked, setChecked] = useState<Set<string>>(new Set(duty));
  useEffect(() => { setChecked(new Set(duty)); }, [duty]);
  const list = [...staff, ...others.filter((o) => !staff.some((s) => s.id === o.id))];
  const groups: Array<[string, Person[]]> = [
    ["Supervisors", list.filter((p) => p.role === "supervisor")],
    ["Technicians", list.filter((p) => p.role === "technician")],
    ["Managers and others", list.filter((p) => !["supervisor", "technician"].includes(p.role))],
  ];
  const toggle = (id: string, on: boolean) => setChecked((c) => { const n = new Set(c); if (on) n.add(id); else n.delete(id); return n; });
  const tickAll = (people: Person[]) => setChecked((c) => { const n = new Set(c); people.forEach((p) => n.add(p.id)); return n; });
  if (list.length === 0) return null;
  return (
    <fieldset className="rounded-lg border border-slate-200 p-4" data-testid="copy-to">
      <legend className="px-1 text-sm font-medium">Copy to (notified at each stage and on invoice upload)</legend>
      <p className="text-xs text-slate-500">{duty.size > 0 ? "The duty Supervisor and duty Technicians are ticked for you; tick or untick anyone else. " : ""}Finance is copied automatically when the Work Order is Completed.</p>
      {groups.filter(([, people]) => people.length > 0).map(([title, people]) => (
        <div key={title} className="mt-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase text-slate-500">{title}</p>
            {people.length > 1 && <button type="button" onClick={() => tickAll(people)} className="text-xs font-bold text-blue-700 underline">Tick all {title.toLowerCase()}</button>}</div>
          <div className="mt-1 grid gap-1 sm:grid-cols-2">
            {people.map((p) => (
              <label key={p.id} className="flex min-h-10 items-center gap-3 text-sm">
                <input type="checkbox" name="copied_party_ids" value={p.id} checked={checked.has(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
                {p.name} <span className="text-slate-500">· {operationalLabel(p.role)}{duty.has(p.id) ? " · on duty" : ""}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}
