import Link from "next/link";
import { timeLabel, type OnDuty } from "@/lib/roster";

/** M41 (owner, 29 Nov 2026): "who is on duty now" — the two duty Technicians and the duty Supervisor, and who is next. */
export default function OnDutyCard({ facility, duty, compact = false }: { facility: string; duty: OnDuty | null; compact?: boolean }) {
  if (!duty) return null;
  const shift = duty.shift === "day" ? "Day shift" : "Night shift";
  return (
    <section aria-label={`On duty now at ${facility}`} className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-4" data-testid="on-duty-now">
      <p className="text-xs font-black uppercase tracking-wide text-emerald-800">On duty now · {facility}</p>
      <p className="mt-1 text-lg font-black text-slate-950">{duty.technicians.map((t) => t.name).join(" and ") || "No one assigned to this shift"}</p>
      <p className="text-sm text-slate-800">Duty Supervisor: <span className="font-bold">{duty.supervisor.name ?? "not assigned"}</span>{duty.crew ? ` · Crew ${duty.crew}` : ""} · {shift} {timeLabel(duty.starts_at)}–{timeLabel(duty.ends_at)}{duty.source === "by_hand" ? " · set by hand" : ""}</p>
      {!compact && duty.next && <p className="mt-1 text-sm text-slate-600">Next at {timeLabel(duty.next.starts_at)}: {(duty.next.technicians ?? []).length ? `${duty.next.crew ? `Crew ${duty.next.crew} — ` : ""}${(duty.next.technicians ?? []).join(" and ")}, Supervisor ${duty.next.supervisor ?? "not assigned"}` : "no one assigned yet"}</p>}
      {compact && <p className="mt-1 text-sm"><Link href="/roster" className="font-semibold text-emerald-900 underline">Duty roster</Link></p>}
    </section>
  );
}
