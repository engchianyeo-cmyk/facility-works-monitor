import Link from "next/link";
import type { WorkOrderDecisionModel } from "@/lib/work-orders/decision-header";

type Props = {
  reference: string;
  title: string;
  location: string;
  workType: string;
  department: string | null;
  model: WorkOrderDecisionModel;
  incidentHref: string | null;
  nextAction: string | null;
  nextActionHref?: string;
  /** Owner, 6 Dec 2026 (F2-55): links to where this viewer assigns the Lead / names the Checking Technician, when he may. */
  assignLeadHref?: string | null;
  assignCheckerHref?: string | null;
  /** D-12: who may change this Work Order, named so every viewer can see it. */
  responsibility?: {
    technician: string | null; viewer: string; viewerRole: string; viewerResponsible: boolean; draftToFinish: boolean; waitingFor?: string | null;
    /** Owner, 2 Dec 2026: the Checking Technician, whether the Lead Technician is on this shift, and who is on duty now. */
    checker?: string | null; workSubmitted?: boolean; leadOnDuty?: boolean | null; leadShift?: string | null;
    onDuty?: { shift: string; technicians: string[]; supervisor: string | null } | null;
    /** Owner, 3 Dec 2026: who raised it and who approved it; finished jobs say so instead of duty tags. */
    raisedBy?: string | null; approvedBy?: string | null; completedBy?: string | null; status?: string;
    /** F2-63 (owner, 7 Dec 2026): the same next step the timeline uses, by name and role. */
    nextBy?: string | null;
  };
};

const EXCEPTION_STYLES: Record<string, string> = {
  critical: "border-red-300 bg-red-50 text-red-950",
  rework: "border-orange-300 bg-orange-50 text-orange-950",
  overdue: "border-red-300 bg-red-50 text-red-950",
  unassigned: "border-amber-300 bg-amber-50 text-amber-950",
  incident: "border-orange-300 bg-orange-50 text-orange-950",
  unavailable: "border-slate-400 bg-slate-100 text-slate-950",
  review: "border-violet-300 bg-violet-50 text-violet-950",
  approval: "border-blue-300 bg-blue-50 text-blue-950",
};

function Fact({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      <dt className="text-xs font-black uppercase tracking-[0.12em] text-slate-500">{label}</dt>
      <dd className="mt-2 break-words text-base font-black text-slate-950">{value}</dd>
      {detail && <dd className="mt-1 break-words text-sm text-slate-600">{detail}</dd>}
    </div>
  );
}

export default function WorkOrderDecisionHeader({
  reference,
  title,
  location,
  workType,
  department,
  model,
  incidentHref,
  nextAction,
  nextActionHref = "#execution-title",
  assignLeadHref = null,
  assignCheckerHref = null,
  responsibility,
}: Props) {
  const leadException = model.exceptions[0] ?? null;
  const finished = ["reviewed", "closed", "cancelled"].includes(responsibility?.status ?? "");
  return (
    <section aria-labelledby="work-order-title" className="overflow-hidden rounded-2xl border border-slate-300 bg-slate-50 shadow-sm">
      <header className="bg-slate-950 px-5 py-6 text-white sm:px-7 sm:py-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-sm font-black tracking-wide text-blue-300">{reference}</p>
          <p className="rounded-full border border-slate-600 px-3 py-1 text-xs font-black uppercase tracking-wide">
            {leadException ? `Primary exception · ${leadException.label}` : "Normal operations"}
          </p>
        </div>
        <h1 id="work-order-title" className="mt-4 max-w-4xl break-words text-3xl font-black leading-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 break-words text-base text-slate-200">{location}</p>
      </header>

      <div className="space-y-5 p-4 sm:p-6">
        {model.exceptions.length > 0 ? (
          <section aria-labelledby="decision-exceptions-title">
            <h2 id="decision-exceptions-title" className="text-xs font-black uppercase tracking-[0.14em] text-slate-600">Requires attention</h2>
            <ol className="mt-2 grid gap-2 md:grid-cols-2">
              {model.exceptions.map((exception) => (
                <li key={exception.kind} className={`rounded-xl border p-3 ${EXCEPTION_STYLES[exception.kind]}`}>
                  <p className="font-black">{exception.label}</p>
                  <p className="mt-1 text-sm">{exception.detail}</p>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600">
            No current operational exception is identified from the available Work Order data.
          </p>
        )}

        <dl aria-label="Work Order decision facts" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="Priority" value={model.priority} />
          <Fact label="Status" value={model.status} />
          <Fact label="Owner" value={model.ownership.label} detail={model.ownership.detail} />
          <Fact label="Time exposure" value={model.due.label} detail={model.due.detail} />
        </dl>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.42fr)]">
          <dl className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-3">
            <div className="min-w-0"><dt className="font-bold text-slate-500">Work type</dt><dd className="mt-1 break-words text-slate-900">{workType}</dd></div>
            <div className="min-w-0"><dt className="font-bold text-slate-500">Department</dt><dd className="mt-1 break-words text-slate-900">{department ?? "Not recorded"}</dd></div>
            <div className="min-w-0"><dt className="font-bold text-slate-500">Evidence</dt><dd className="mt-1 break-words text-slate-900">{model.evidence.label}</dd></div>
            {model.incident && (
              <div className="min-w-0 sm:col-span-3">
                <dt className="font-bold text-slate-500">Related incident</dt>
                <dd className="mt-1 break-words text-slate-900">
                  {model.incident.available && incidentHref ? (
                    <Link href={incidentHref} className="inline-flex min-h-11 items-center rounded-lg font-bold text-blue-700 underline decoration-2 underline-offset-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">
                      Open incident {model.incident.reference} · {model.incident.severity ?? "Severity unavailable"} · {model.incident.status}
                    </Link>
                  ) : "Related incident details are unavailable for this view."}
                </dd>
              </div>
            )}
          </dl>

          <aside aria-label="Next permitted action" className="order-first rounded-xl border-2 border-blue-200 bg-blue-50 p-4 text-blue-950 lg:order-last">
            <p className="text-xs font-black uppercase tracking-[0.14em] text-blue-700">Next action</p>
            <p className="mt-2 font-black">{nextAction
              ?? (assignLeadHref && !responsibility?.technician && !finished ? "Assign the Lead Technician"
                : responsibility?.draftToFinish ? "Finish the next steps below, then submit for approval"
                : responsibility?.nextBy ? responsibility.nextBy
                : responsibility && !responsibility.viewerResponsible ? "No action for you on this Work Order"
                : responsibility?.waitingFor ? `Waiting for ${responsibility.waitingFor}`
                : "No action needed from you right now")}</p>
            {/* Owner, 22 Nov 2026: the assigned Technician must know why there is nothing to press and what comes next. */}
            {!nextAction && responsibility?.viewerResponsible && responsibility.waitingFor && (
              <div className="mt-2 rounded-lg border border-blue-300 bg-white p-3 text-sm" data-testid="assigned-waiting">
                <p className="font-bold">You are the assigned Technician — nothing to press yet.</p>
                {responsibility.workSubmitted
                  ? <p className="mt-1 text-slate-700">Your work is submitted. Nothing more to do unless it is returned to you; you will be told.</p>
                  : <p className="mt-1 text-slate-700">Your next button (for example <span className="font-semibold">Start the work</span>) appears here as soon as this step is done. Meanwhile, read the scope, get the tools, parts and access ready, and check the drawings for the location.</p>}
              </div>
            )}
            {responsibility && (
              <div className="mt-2 rounded-lg border border-blue-200 bg-white p-3 text-sm" data-testid="work-order-responsibility">
                {responsibility.raisedBy && <p className="mb-1"><span className="font-bold">Raised by:</span> {responsibility.raisedBy}</p>}
                {responsibility.approvedBy && <p className="mb-1"><span className="font-bold">Approved to proceed by:</span> {responsibility.approvedBy}</p>}
                <p><span className="font-bold">Lead Technician (does the work):</span> {responsibility.technician ?? "Not yet assigned"}{assignLeadHref && !finished && <a href={assignLeadHref} data-testid="header-assign-lead" className="ml-2 font-bold text-blue-800 underline">{responsibility.technician ? "Change ↓" : "Assign ↓"}</a>}
                {responsibility.technician && !finished && responsibility.leadOnDuty === true && <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-900">on duty now</span>}
                  {responsibility.technician && !finished && responsibility.leadOnDuty === false && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{responsibility.leadShift ?? "not on this shift (specially appointed)"}</span>}</p>
                <p className="mt-1"><span className="font-bold">Checking Technician (checks and endorses):</span> {responsibility.checker ?? "Not named yet"}{assignCheckerHref && !finished && <a href={assignCheckerHref} data-testid="header-assign-checker" className="ml-2 font-bold text-blue-800 underline">{responsibility.checker ? "Change ↓" : "Name ↓"}</a>}</p>
                {responsibility.completedBy && <p className="mt-1"><span className="font-bold">Approved as Completed by:</span> {responsibility.completedBy}</p>}
                {responsibility.onDuty && !finished && (
                  <p className="mt-1" data-testid="on-duty-now"><span className="font-bold">On duty now ({responsibility.onDuty.shift} shift):</span> {responsibility.onDuty.technicians.length ? responsibility.onDuty.technicians.join(" and ") : "no Technician rostered"}{responsibility.onDuty.supervisor ? `; Supervisor ${responsibility.onDuty.supervisor}` : ""}</p>
                )}
                <p className="mt-1 text-slate-700">{finished
                  ? "This Work Order is finished: nothing on it can be changed. The full record is in the Job Completion Report."
                  : "Only the assigned Technician (or the superior who created it, while a Draft) can change the details, evidence, quotation and work record."}</p>
                {!responsibility.viewerResponsible && <p className="mt-1 text-slate-700">You are signed in as {responsibility.viewer} ({responsibility.viewerRole}).</p>}
              </div>
            )}
            <p className="mt-2 text-sm">The execution panel below remains the authoritative place to perform workflow actions.</p>
            {nextAction && (
              <a href={nextActionHref} className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-blue-700 px-4 py-2 text-sm font-black text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300">
                Continue to {nextAction}
              </a>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
