import Link from "next/link";
import { redirect } from "next/navigation";
import FacilityButtons from "@/components/facility-buttons";
import OnDutyCard from "@/components/roster/on-duty-card";
import PrintButton from "@/components/print-button";
import { RosterMode, ShiftEditor } from "@/components/roster/roster-controls";
import RosterSetup from "@/components/roster/roster-setup";
import { RequestChange, RequestsPanel, type ShiftRequest } from "@/components/roster/shift-requests";
import { runShiftHandover } from "@/lib/roster-handover";
import { getCurrentIdentity } from "@/lib/auth";
import { facilityScope } from "@/lib/facility-scope-server";
import { addDays, dayLabel, mondayOf, onDuty, rosterPeriod, singaporeToday, type RosterShift } from "@/lib/roster";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const SHORT_VIEW = new Set(["technician", "finance"]);

/** M41 stage 1 (owner, 29 Nov 2026): the duty roster — who is on duty now, the week's shifts, and the set-up. */
export default async function RosterPage({ searchParams }: { searchParams: Promise<{ facility?: string; week?: string }> }) {
  const identity = await getCurrentIdentity();
  if (!identity) redirect("/login?next=/roster");
  const params = await searchParams;
  const supabase = await createClient();
  await runShiftHandover(supabase);
  const scope = await facilityScope(supabase, identity, params.facility ?? null);
  const facility = scope.facilities.find((f) => f.id === scope.current) ?? scope.facilities[0];
  if (!facility) return <main className="mx-auto max-w-3xl p-8"><h1 className="text-3xl font-black">Duty roster</h1><p className="mt-4 text-slate-600">You are not on the staff of a facility yet, so there is no roster to show.</p></main>;

  const maxWeeks = SHORT_VIEW.has(identity.role) ? 4 : 26;
  const week = Math.max(-4, Math.min(maxWeeks, Number.parseInt(params.week ?? "0", 10) || 0));
  const today = singaporeToday();
  const from = addDays(mondayOf(today), week * 7);
  const firstOfMonth = `${today.slice(0, 7)}-01`;

  const [{ data: rosterRow }, { data: crewRows }, { data: techRows }, { data: memberRows }, duty, shifts, monthShifts] = await Promise.all([
    supabase.from("facility_rosters").select("start_date, mode").eq("facility_id", facility.id).maybeSingle(),
    supabase.from("roster_crews").select("position, code, supervisor_id").eq("facility_id", facility.id).order("position"),
    supabase.from("roster_technicians").select("position, technician_id").eq("facility_id", facility.id).order("position"),
    supabase.rpc("visible_facility_memberships"),
    onDuty(supabase, facility.id),
    rosterPeriod(supabase, facility.id, from, 7),
    rosterPeriod(supabase, facility.id, firstOfMonth, 8),
  ]);
  const members = ((memberRows ?? []) as Array<{ profile_id: string; facility_id: string; membership_role: string; display_name: string }>).filter((m) => m.facility_id === facility.id);
  const people = (role: string) => members.filter((m) => m.membership_role === role).map((m) => ({ id: m.profile_id, name: m.display_name })).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const managesRoster = identity.role === "administrator" || members.some((m) => m.profile_id === identity.userId && ["facility_manager", "facility_administrator"].includes(m.membership_role));
  const configured = Boolean(rosterRow);
  const mode = (rosterRow?.mode ?? null) as "automatic" | "manual" | null;
  const hasCrews = ((crewRows ?? []) as unknown[]).length > 0;
  const supervisors = people("supervisor");
  const technicians = people("technician");
  // M43: leave and swap requests on this facility's roster (open ones, and those decided in the last 30 days).
  const { data: requestRows } = await supabase.from("roster_change_requests")
    .select("id,shift_date,kind,request_type,requester_id,requester_role,partner_id,note,status,back_to_back,partner_note,decision_reason,decided_by,created_at")
    .eq("facility_id", facility.id).gte("shift_date", addDays(today, -30)).order("shift_date").order("created_at");
  const requests = (requestRows ?? []) as ShiftRequest[];
  const myRole = members.find((m) => m.profile_id === identity.userId && ["supervisor", "technician"].includes(m.membership_role))?.membership_role ?? null;
  const colleagues = myRole === "supervisor" ? supervisors.filter((p) => p.id !== identity.userId) : technicians.filter((p) => p.id !== identity.userId);
  const nameMap = Object.fromEntries(members.map((m) => [m.profile_id, m.display_name]));
  const isSupervisorHere = members.some((m) => m.profile_id === identity.userId && m.membership_role === "supervisor");
  const gaps = shifts.filter((s) => s.source === "unassigned" && s.shift_date >= today).length;
  const crews = ["A", "B", "C", "D"].map((code) => monthShifts.find((s) => s.crew_code === code));
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const at = (date: string, kind: string) => shifts.find((s) => s.shift_date === date && s.kind === kind);
  const link = (w: number) => `/roster?week=${w}`;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8">
      <header>
        <p className="text-xs font-black uppercase tracking-widest text-blue-700">Duty roster</p>
        <h1 className="mt-1 text-3xl font-black text-slate-950">Who is on duty</h1>
        <p className="mt-2 max-w-3xl text-sm text-slate-600">Day shift 07:00–19:00, night shift 19:00–07:00. Each crew is a Supervisor and two Technicians and works 2 days, 2 nights, then 4 days off. Technicians are paired afresh each month. {SHORT_VIEW.has(identity.role) ? "You can look about four weeks ahead." : "You can look up to six months ahead."}</p>
      </header>
      {scope.showButtons && <div className="print:hidden"><FacilityButtons facilities={scope.facilities} current={facility.id} allowAll={false} /></div>}

      {!configured && <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">{facility.name} has no duty roster yet.{managesRoster ? " Choose below how to roster it." : " The Facility Manager sets it up."}</p>}
      {configured && !managesRoster && <p className="text-sm text-slate-600">This roster is {mode === "manual" ? "assigned by hand by the Facility Manager" : "made by FMWorks from the crews"}.</p>}
      {managesRoster && <div className="print:hidden"><RosterMode facilityId={facility.id} mode={mode} hasCrews={hasCrews} /></div>}
      {configured && gaps > 0 && <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-sm font-bold text-red-900">{gaps} shift{gaps === 1 ? "" : "s"} this week {gaps === 1 ? "has" : "have"} no one assigned.{managesRoster ? " Use Change to assign them." : " The Facility Manager has been asked to assign them."}</p>}
      {configured && <OnDutyCard facility={facility.name} duty={duty} />}

      {configured && (
        <section aria-label="This week" className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-black">{facility.name} · week of {dayLabel(from)}</h2>
            <nav aria-label="Weeks" className="flex gap-2 print:hidden">
              <PrintButton label="Print this week" />
              {week > -4 ? <Link href={link(week - 1)} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-bold">← Previous</Link> : null}
              {week !== 0 ? <Link href={link(0)} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-bold">This week</Link> : null}
              {week < maxWeeks ? <Link href={link(week + 1)} className="min-h-11 rounded-lg border px-4 py-2 text-sm font-bold">Next →</Link> : null}
            </nav>
          </div>
          {shifts.length === 0
            ? <p className="mt-3 text-sm text-slate-600">This week is beyond what you can see yet.</p>
            : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead><tr className="border-b text-xs uppercase text-slate-500"><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Day 07:00–19:00</th><th className="py-2">Night 19:00–07:00</th></tr></thead>
                  <tbody>{days.map((d) => (
                    <tr key={d} className={`border-b align-top ${d === today ? "bg-emerald-50" : ""}`}>
                      <td className="py-2 pr-3 font-bold">{dayLabel(d)}{d === today && <span className="ml-1 text-xs text-emerald-800">today</span>}</td>
                      {(["day", "night"] as const).map((kind) => {
                        const shift = at(d, kind);
                        return (
                          <td key={kind} className="py-2 pr-3">
                            <Shift shift={shift} you={identity.userId} />
                            {shift && myRole && d > today && (shift.supervisor_id === identity.userId || shift.technician_ids.includes(identity.userId)) && (
                              <RequestChange facilityId={facility.id} date={d} kind={kind} label={`${dayLabel(d)} ${kind} shift`} colleagues={colleagues} />
                            )}
                            {managesRoster && shift && d >= today && mode && (
                              <ShiftEditor facilityId={facility.id} date={d} kind={kind} label={`${dayLabel(d)} ${kind} shift`} supervisors={supervisors} technicians={technicians}
                                current={{ supervisor: shift.supervisor_id, technicians: shift.technician_ids }} byHand={shift.source === "by_hand"} mode={mode} />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
        </section>
      )}

      {configured && (
        <section aria-label="Leave and swap requests" className="rounded-xl border border-slate-200 bg-white p-4 print:hidden">
          <h2 className="text-lg font-black">Leave and swap requests</h2>
          <div className="mt-3"><RequestsPanel requests={requests} names={nameMap} me={identity.userId} canApproveSupervisorRequests={managesRoster} canApproveTechnicianRequests={managesRoster || isSupervisorHere} /></div>
        </section>
      )}

      {configured && hasCrews && mode === "automatic" && (
        <section aria-label="Crews this month" className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-black">Crews this month</h2>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {crews.map((c, i) => <li key={i} className="rounded-lg border border-slate-200 bg-slate-50 p-3"><p className="font-black">Crew {"ABCD"[i]}</p><p className="text-sm">Supervisor: {c?.supervisor_name ?? "—"}</p><p className="text-sm">Technicians: {c?.technician_names.join(" and ") || "—"}</p></li>)}
          </ul>
        </section>
      )}

      {managesRoster && mode !== "manual" && (
        <div className="print:hidden"><RosterSetup facilityId={facility.id} supervisors={supervisors} technicians={technicians}
          current={configured ? { start: String(rosterRow?.start_date), crewSupervisors: ((crewRows ?? []) as Array<{ supervisor_id: string }>).map((c) => c.supervisor_id), technicians: ((techRows ?? []) as Array<{ technician_id: string }>).map((t) => t.technician_id) } : null} /></div>
      )}
    </main>
  );
}

function Shift({ shift, you }: { shift: RosterShift | undefined; you: string }) {
  if (!shift) return <span className="text-slate-400">—</span>;
  const mine = shift.supervisor_id === you || shift.technician_ids.includes(you);
  return (
    <div className={mine ? "rounded border-l-4 border-blue-600 pl-2" : ""}>
      {shift.source === "unassigned"
        ? <p className="font-bold text-red-700">Not assigned</p>
        : <p className="font-semibold">{shift.crew_code ? `Crew ${shift.crew_code}: ` : ""}{shift.technician_names.join(" and ")}{shift.source === "by_hand" && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-bold text-amber-900">set by hand</span>}{shift.technician_names.length === 1 && <span className="ml-1 text-xs text-amber-800">(one Technician)</span>}</p>}
      <p className="text-xs text-slate-600">{shift.supervisor_name ? `Supervisor ${shift.supervisor_name}` : ""}{mine && <span className="ml-1 font-black text-blue-800">· you</span>}</p>
    </div>
  );
}
