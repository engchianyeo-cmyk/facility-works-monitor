"use client";

import { asksWhoOnJob, checkerSummary, type CheckerAnswer } from "@/lib/help/checker";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FoundArea, FoundPlace, PlaceDrawing } from "@/lib/help/places";
import { facilityDrawingSrc } from "@/lib/facility-drawings";
import WorkOrderTour from "@/components/help/work-order-tour";
import { asksForGuidance, placeAsked, roadAhead, workOrderTour, type PagePlace, type TourStep } from "@/lib/help/work-order-tour";
import type { UserRole } from "@/lib/auth";
import { didYouMean, guideForPath, relatedFaqs, searchHelp, starterQuestions, stageAdvice, stepsFor, teamFaqs, type Faq, type TeamAnswer } from "@/lib/help/guide-content";
import { subscribeHelpContext, type HelpWorkOrderContext } from "@/components/help/help-context";
import { AssistantAvatar } from "@/components/help/mascot";
import { canSpeak, playTune, readPrefs, shouldRemind, speak, stopSpeaking, writePrefs, type OlliePrefs } from "@/lib/help/ollie-voice";
import OllieStop from "@/components/help/ollie-stop";

/**
 * D-58 option B: the built-in Help guide. A button at the bottom right opens "Help on this page": steps for the
 * person's role on this page, what to do next on an open Work Order, and a search over prepared answers.
 * Prepared answers never leave the device. Option A: when the system has the AI assistant switched on, "Ask the AI
 * assistant" sends only the question, the role, the page and the open Work Order's number and status.
 */
/** Owner, 6 Dec 2026 (F2-40): the walk-through never ends on a bare "That's it"; the last card says what happens next for this person. */
function withNextStep(steps: TourStep[], advice: string | undefined, todo: Array<{ label: string }> | undefined, status = ""): TourStep[] {
  const last = steps[steps.length - 1];
  if (!last || last.target !== null || steps.length < 2) return steps;
  const next = todo && todo.length ? `Now: ${todo[0].label}. The blue box Steps to submit shows it with a Do this now button.` : advice;
  // F2-59: then the road ahead, stage by stage, to Closed.
  const road = roadAhead(status);
  return [...steps.slice(0, -1),
    { target: null, title: "What happens next", text: `${next ?? "Nothing more for you on this Work Order."}` },
    ...(road.length > 1 ? [{ target: null, title: "The road ahead, to Closed", text: road.map((step, index) => `${index + 1}. ${step}`).join(" ") + " At every stage, the Workflow timeline's Your part button takes each person to their part. Ask me any time with the Help button." }] : [])];
}

export default function HelpPanel({ role, aiEnabled = false, name = "Ollie", pictureUrl = null }: { role: UserRole | null; aiEnabled?: boolean; name?: string; pictureUrl?: string | null }) {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  // M33: questions are kept (role and page only) so the team can teach the assistant; the team's answers are used too.
  const [team, setTeam] = useState<TeamAnswer[]>([]);
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [rated, setRated] = useState<boolean | null>(null);
  const [teamLoaded, setTeamLoaded] = useState(false);
  useEffect(() => {
    if (!open || teamLoaded) return;
    setTeamLoaded(true);
    fetch("/api/assistant/answers", { cache: "no-store" }).then((response) => response.json()).then((result: { answers?: TeamAnswer[] }) => setTeam(result.answers ?? [])).catch(() => undefined);
  }, [open, teamLoaded]);

  async function keepQuestion(answeredBy: "prepared" | "none", matched: string | null) {
    setQuestionId(null); setRated(null);
    try {
      const response = await fetch("/api/assistant/questions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: query.trim(), path: pathname, answered_by: answeredBy, matched }) });
      const result = (await response.json().catch(() => ({}))) as { id?: string | null };
      setQuestionId(result.id ?? null);
    } catch { /* keeping the question is best effort */ }
  }
  async function rate(helpful: boolean) {
    if (!questionId) return;
    setRated(helpful);
    await fetch("/api/assistant/questions", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: questionId, helpful }) }).catch(() => undefined);
  }
  // UAT 18 Nov 2026: places in the person's facilities (equipment locations and areas) that match the question.
  const [places, setPlaces] = useState<{ places: FoundPlace[]; areas: FoundArea[]; note: string | null } | null>(null);
  async function findPlaces() {
    setPlaces(null);
    try {
      const response = await fetch(`/api/assistant/places?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setPlaces(await response.json());
    } catch { /* places are a best-effort extra */ }
  }
  // Owner, 23 Nov 2026: "who are the users in Facility 2?" — the facility's staff (and who is on call), as permitted.
  type PeopleAnswer = { intent: { roles: string[]; onCall: boolean; rosterHelp?: boolean } | null; facilities: Array<{ name: string; people: Array<{ name: string; role: string; trade: string | null; phone: string | null }>; onCall: Array<{ name: string; order: number }>;
    onDuty?: { shift: string; technicians: string[]; supervisor: string | null; byHand: boolean; next: { technicians: string[]; supervisor: string | null } } | null; readiness?: { ready: boolean; text: string } | null }>; superAdministrators?: Array<{ name: string; phone: string | null }> };
  const [people, setPeople] = useState<PeopleAnswer | null>(null);
  async function findPeople() {
    setPeople(null);
    try {
      const response = await fetch(`/api/assistant/people?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setPeople(await response.json());
    } catch { /* people are a best-effort extra */ }
  }
  // Owner, 29 Nov 2026: "can you share the SLA for facility one?" — the approved SLA times.
  type SlaAnswer = { asked: boolean; sections: Array<{ title: string; rows: Array<{ priority: string; times: Array<{ stage: string; within: string }> }> }>; note?: string | null };
  const [sla, setSla] = useState<SlaAnswer | null>(null);
  async function findSla() {
    setSla(null);
    try {
      const response = await fetch(`/api/assistant/sla?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setSla(await response.json());
    } catch { /* the SLA is a best-effort extra */ }
  }
  const slaFound = Boolean(sla?.asked);
  // Owner, 30 Nov 2026: "bring me the daily checklist which was done halfway" — a link to today's round and its progress.
  type RoundAnswer = { asked: boolean; rounds: Array<{ facility: string; href: string; number: string | null; started: boolean; finished: boolean; done: number; total: number; faults: number;
    faultList?: Array<{ id: string; number: string | null; title: string; status: string }>; unreported?: number }> };
  const [round, setRound] = useState<RoundAnswer | null>(null);
  async function findRound() {
    setRound(null);
    try {
      const response = await fetch(`/api/assistant/daily-round?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setRound(await response.json());
    } catch { /* the round link is a best-effort extra */ }
  }
  const roundFound = Boolean(round?.asked);
  // Release 3 / M45: "Is my facility ready?" — red / amber / green summary and what to fix first, with the readiness page.
  type ReadyAnswer = { asked: boolean; facilities: Array<{ facility: string; href: string; red: number; amber: number; green: number; text: string; todo: Array<{ title: string; light: string; detail: string }> }> };
  const [ready, setReady] = useState<ReadyAnswer | null>(null);
  async function findReadiness() {
    setReady(null);
    try {
      const response = await fetch(`/api/assistant/readiness?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setReady(await response.json());
    } catch { /* best-effort extra */ }
  }
  const readyFound = Boolean(ready?.asked);
  // Owner, 2 Dec 2026: "Who is the Checking Technician for me?" — from the reader's own Work Orders and the Duty roster.
  const [checker, setChecker] = useState<CheckerAnswer | null>(null);
  async function findChecker() {
    setChecker(null);
    try {
      const response = await fetch(`/api/assistant/checker?q=${encodeURIComponent(query.trim())}`, { cache: "no-store" });
      if (response.ok) setChecker(await response.json());
    } catch { /* best-effort extra */ }
  }
  const checkerFound = Boolean(checker?.asked);
  const peopleFound = Boolean(people?.intent && (people.facilities.length > 0 || (people.superAdministrators ?? []).length > 0));
  // UAT 21 Nov 2026: a step-by-step walk through the Work Order on screen, and "what should I do now?" answered from it.
  const [tour, setTour] = useState(false);
  const [guidance, setGuidance] = useState(false);
  const [place, setPlace] = useState<PagePlace | null>(null);
  // F2-58: a part asked for that is not on this Work Order (e.g. no job checklist) is explained, not ignored.
  const [placeMissing, setPlaceMissing] = useState<PagePlace | null>(null);
  const [whoOnJob, setWhoOnJob] = useState<"lead" | "checker" | "both" | null>(null);
  // F2-45: scroll to the part of the page asked for, outline it for a few seconds, and close the panel.
  function goTo(target: PagePlace) {
    const el = target.ids.map((id) => document.getElementById(id)).find(Boolean);
    if (!el) return;
    const box = (el.closest("section") as HTMLElement | null) ?? el;
    setOpen(false);
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    const before = box.style.outline;
    box.style.outline = "4px solid #7c3aed"; box.style.outlineOffset = "4px";
    window.setTimeout(() => { box.style.outline = before; }, 4000);
  }
  // Owner, 29 Nov 2026: "what needs to be done here?" on any page is answered with that page's steps for the reader's role.
  const [pageGuidance, setPageGuidance] = useState(false);
  const [firstTip, setFirstTip] = useState(false);
  function startTour() {
    setOpen(false); setFirstTip(false); setTour(true);
    try { window.localStorage.setItem("fmw-ollie-tour-seen", "1"); } catch { /* per-device convenience only */ }
  }
  function ask() {
    if (query.trim().length < 2) return;
    setAsked(true);
    setGuidance(Boolean(workOrder) && asksForGuidance(query));
    setWhoOnJob(workOrder ? asksWhoOnJob(query) : null);
    const wanted = workOrder ? placeAsked(query) : null;
    const onPage = Boolean(wanted && wanted.ids.some((id) => document.getElementById(id)));
    setPlace(wanted && onPage ? wanted : null);
    setPlaceMissing(wanted && !onPage ? wanted : null);
    setPageGuidance(!workOrder && asksForGuidance(query));
    void findPlaces();
    void findPeople();
    void findSla();
    void findRound();
    void findReadiness();
    void findChecker();
    if (aiEnabled) void askAi();
    else void keepQuestion(results.length ? "prepared" : "none", results[0]?.id ?? null);
  }
  const [workOrder, setWorkOrder] = useState<HelpWorkOrderContext | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // D-58 option A: the AI answer, only when the system has it switched on.
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  async function askAi() {
    if (!aiEnabled || aiBusy || query.trim().length < 3) return;
    setAiBusy(true);
    setAiAnswer(null);
    setAiError(null);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: query.trim(), path: pathname, workOrder }),
      });
      const result = (await response.json().catch(() => ({}))) as { answer?: string; error?: string; questionId?: string | null };
      if (!response.ok || !result.answer) throw new Error(result.error ?? "The AI assistant could not answer just now.");
      setAiAnswer(result.answer);
      setQuestionId(result.questionId ?? null);
      setRated(null);
      speak(result.answer);
    } catch (error) {
      setAiError(error instanceof Error ? error.message : "The AI assistant could not answer just now.");
    } finally {
      setAiBusy(false);
    }
  }

  useEffect(() => subscribeHelpContext(setWorkOrder), []);
  // First time a Technician opens a Work Order on this device, Ollie offers the walk-through.
  useEffect(() => {
    if (!workOrder || role !== "technician") { setFirstTip(false); return; }
    let seen = false;
    try { seen = window.localStorage.getItem("fmw-ollie-tour-seen") === "1"; } catch { seen = true; }
    setFirstTip(!seen);
  }, [workOrder, role]);

  // D-58: sounds and spoken English (this device only). After sound has been off for a day, offer to turn it on.
  const [prefs, setPrefs] = useState<OlliePrefs>({ sound: true, voice: false, offSince: null, remindedAt: null });
  const [remind, setRemind] = useState(false);
  useEffect(() => {
    const current = readPrefs();
    setPrefs(current);
    setRemind(shouldRemind(current));
    const onChange = (event: Event) => setPrefs((event as CustomEvent<OlliePrefs>).detail);
    window.addEventListener("fmw-ollie-prefs", onChange);
    return () => window.removeEventListener("fmw-ollie-prefs", onChange);
  }, []);
  function updatePrefs(change: Partial<OlliePrefs>) {
    const next = { ...prefs, ...change };
    if (change.sound === false && prefs.sound) next.offSince = Date.now();
    if (change.sound === true) next.offSince = null;
    writePrefs(next);
    setPrefs(next);
  }
  useEffect(() => {
    setQuery("");
    setExpanded(null);
    setAiAnswer(null);
    setAiError(null);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const guide = useMemo(() => guideForPath(pathname), [pathname]);
  const steps = guide ? stepsFor(guide, role) : [];
  const stage = workOrder ? stageAdvice(workOrder.status, role, workOrder.inHouse, { part: workOrder.part, lead: workOrder.lead, checker: workOrder.checker, viewerIsNext: workOrder.viewerIsNext, endorsementSuperseded: workOrder.endorsementSuperseded, blocker: workOrder.blocker, quotationDraft: workOrder.quotationDraft }) : null;
  const teamList = useMemo(() => teamFaqs(team), [team]);
  const results = useMemo(() => searchHelp(query, role, 5, teamList), [query, role, teamList]);
  const nearest = useMemo(() => (results.length ? [] : didYouMean(query, role, teamList)), [results, query, role, teamList]);
  const canTeach = role === "administrator" || role === "facility_administrator" || role === "facility_manager";
  const suggestions = relatedFaqs(guide, role);
  const answers: Faq[] = query.trim() ? results : suggestions;

  return (
    <>
      <OllieStop name={name} />
      {remind && !open && (
        <div role="status" className="fixed bottom-20 right-4 z-40 w-72 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm shadow-lg print:hidden">
          <p className="font-semibold text-amber-950">{name}&apos;s sounds have been off for a day. Turn them on so you don&apos;t miss urgent alerts?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => { updatePrefs({ sound: true }); setRemind(false); playTune("test", true); }} className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white">Turn on</button>
            <button type="button" onClick={() => { updatePrefs({ remindedAt: Date.now() }); setRemind(false); }} className="rounded-lg border border-amber-400 px-3 py-1.5 font-semibold text-amber-900">Not now</button>
          </div>
        </div>
      )}
      {tour && workOrder && <WorkOrderTour steps={withNextStep(workOrderTour(workOrder.status, role, workOrder.inHouse, Boolean(workOrder.checklist), { part: workOrder.part, lead: workOrder.lead, checker: workOrder.checker, viewerIsNext: workOrder.viewerIsNext, todo: workOrder.todo }), stage?.advice, workOrder.todo, workOrder.status)} name={name} onClose={() => setTour(false)} />}
      {firstTip && !open && !tour && !remind && (
        <div role="status" className="fixed bottom-20 right-4 z-40 w-72 rounded-2xl border border-violet-300 bg-violet-50 p-3 text-sm shadow-lg print:hidden">
          <p className="font-semibold text-violet-950">First time on a Work Order? I can walk you through this one, step by step.</p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={startTour} className="rounded-lg bg-violet-700 px-3 py-1.5 font-semibold text-white">Show me</button>
            <button type="button" onClick={() => { setFirstTip(false); try { window.localStorage.setItem("fmw-ollie-tour-seen", "1"); } catch { /* ignore */ } }} className="rounded-lg border border-violet-400 px-3 py-1.5 font-semibold text-violet-900">No thanks</button>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen((value) => !value);
          window.setTimeout(() => searchRef.current?.focus(), 50);
        }}
        aria-expanded={open}
        aria-controls="fmw-help-panel"
        className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full bg-blue-700 py-1.5 pl-1.5 pr-4 text-sm font-semibold text-white shadow-lg hover:bg-blue-800 focus:outline-none focus:ring-4 focus:ring-blue-300 print:hidden"
      >
        <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-white"><AssistantAvatar size={32} name={name} pictureUrl={pictureUrl} decorative /></span>
        {open ? "Close help" : `Help · ${name}`}
      </button>

      {open && (
        <aside
          id="fmw-help-panel"
          role="dialog"
          aria-label="Help on this page"
          className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85vh] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:bottom-20 sm:right-4 sm:w-[26rem] sm:rounded-2xl print:hidden"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-blue-50 px-4 py-3">
            <div className="flex items-center gap-3">
              <AssistantAvatar size={48} name={name} pictureUrl={pictureUrl} />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">{name} · Help on this page</p>
                <h2 className="text-lg font-bold text-slate-900">{guide?.title ?? "FMWorks"}</h2>
              </div>
            </div>
            <button type="button" onClick={() => { setOpen(false); stopSpeaking(); }} className="rounded-md px-2 py-1 text-sm font-semibold text-slate-600 hover:bg-white" aria-label="Close help">
              ✕
            </button>
          </div>

          <div className="space-y-4 overflow-y-auto px-4 py-4 text-sm">
            {stage && workOrder && (
              <section className="rounded-lg border-2 border-amber-300 bg-amber-50 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{workOrder.reference} · {stage.label}</p>
                <p className="mt-1 text-slate-700">{stage.meaning}</p>
                <p className="mt-2 font-semibold text-slate-900">What you do next</p>
                {/* Owner, 5 Dec 2026 (F2-35): the Lead Technician sees the same open steps as the page, the first one first. */}
                {(workOrder.todo ?? []).length > 0
                  ? <>
                    <p className="text-slate-800" data-testid="ollie-next-step">Now: <a href={workOrder.todo![0].href} className="font-bold text-blue-800 underline">{workOrder.todo![0].label}</a></p>
                    {workOrder.todo!.length > 1 && <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-slate-700">{workOrder.todo!.slice(1).map((item) => <li key={item.label}>{item.label}</li>)}</ol>}
                    <p className="mt-1 text-xs text-slate-600">The same steps, in the same order, as the blue box Steps to submit on the page.</p>
                  </>
                  : <p className="text-slate-800">{stage.advice}</p>}
                {(workOrder.missing ?? []).length > 0 && <>
                  <p className="mt-2 font-semibold text-slate-900">Still missing on this Work Order</p>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-slate-800">{(workOrder.missing ?? []).map((item) => <li key={item}>{item}</li>)}</ol>
                </>}
                {canSpeak() && <button type="button" onClick={() => speak(`${workOrder.reference} is ${stage.label}. ${stage.advice}`, true)} className="mt-1 rounded border border-amber-400 px-2 py-0.5 text-xs font-semibold text-amber-900">🔊 Read aloud</button>}
                <button type="button" onClick={startTour} className="mt-2 block w-full rounded-lg bg-violet-700 px-3 py-2 font-semibold text-white hover:bg-violet-800">Walk me through this Work Order, step by step</button>
              </section>
            )}

            {!workOrder && (
              // UAT 3 Dec 2026 (owner: "Ollie now does not have the prompt to guide user through the work order"): the
              // walk-through belongs to a Work Order, so on other pages Ollie says where to find it.
              <section className="rounded-lg border border-violet-200 bg-violet-50 p-3">
                <p className="font-semibold text-violet-900">Want me to walk you through a Work Order?</p>
                <p className="mt-1 text-slate-700">Open the Work Order first (from <Link href="/work-orders" className="font-semibold text-blue-800 underline">Work Orders</Link> or the bell, Notices), then press Help: the button <strong>Walk me through this Work Order, step by step</strong> is at the top, with what you do next for your part on it.</p>
              </section>
            )}

            {guide && (
              <section>
                <p className="text-slate-600">{guide.intro}</p>
                {canSpeak() && steps.length > 0 && (
                  <button type="button" onClick={() => speak(`${guide.intro} ${steps.map((step, index) => `Step ${index + 1}. ${step}`).join(" ")}`, true)} className="mt-2 rounded border border-slate-300 px-2 py-1 text-xs font-semibold text-slate-700">🔊 Read aloud</button>
                )}
                {steps.length > 0 && (
                  <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-slate-800">
                    {steps.map((step) => <li key={step}>{step}</li>)}
                  </ol>
                )}
              </section>
            )}

            <section>
              <label htmlFor="fmw-help-search" className="block font-semibold text-slate-900">Ask a question</label>
              <input
                id="fmw-help-search"
                ref={searchRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setExpanded(null);
                  setAsked(false);
                  setQuestionId(null);
                  setRated(null);
                  setPlaces(null);
                  setGuidance(false);
                  setPageGuidance(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    ask();
                  }
                }}
                placeholder="e.g. no approve button, quotation, password"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
              />
              <button
                type="button"
                onClick={() => ask()}
                disabled={aiBusy || query.trim().length < 2}
                className="mt-2 w-full rounded-lg bg-violet-700 px-3 py-2 font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
              >
                {aiBusy ? `${name} is thinking…` : aiEnabled ? `Ask ${name} (AI assistant)` : `Ask ${name}`}
              </button>
              {asked && questionId && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  {rated === null ? <>
                    <span>Did this help?</span>
                    <button type="button" onClick={() => void rate(true)} className="rounded border border-emerald-300 px-2 py-0.5 font-semibold text-emerald-800">Yes</button>
                    <button type="button" onClick={() => void rate(false)} className="rounded border border-red-300 px-2 py-0.5 font-semibold text-red-800">No</button>
                  </> : <span>{rated ? "Thank you." : `Thank you — the team will see this question and can teach ${name} a better answer.`}{!rated && canTeach && <> <a href={`/administration/assistant?teach=${encodeURIComponent(query.trim())}#teach`} className="font-semibold text-violet-700 underline">Teach {name} now</a></>}</span>}
                </div>
              )}
              {aiError && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">{aiError}</p>}
              {aiAnswer && (
                <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">{name} (AI) — check it against the app</p>
                  <p className="mt-1 whitespace-pre-line text-slate-800">{aiAnswer}</p>
                  {canSpeak() && <button type="button" onClick={() => speak(aiAnswer, true)} className="mt-1 rounded border border-violet-300 px-2 py-0.5 text-xs font-semibold text-violet-900">🔊 Read aloud</button>}
                </div>
              )}
              {asked && peopleFound && people && (
                <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3" data-testid="ollie-people">
                  <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">{people.intent?.onCall ? "On call and staff" : "Staff"} at your facilities</p>
                  {(people.superAdministrators ?? []).length > 0 && (
                    <div className="mt-2">
                      <p className="font-semibold text-slate-900">All facilities</p>
                      <ul className="mt-1 space-y-0.5 text-sm">{(people.superAdministrators ?? []).map((admin, index) => <li key={`${admin.name}-${index}`} className="text-slate-800"><span className="font-semibold">{admin.name}</span> · Super-Administrator (sets up every facility, its users, SLA times and approval limits){admin.phone ? <> · <a href={`tel:${admin.phone}`} className="text-blue-700 underline">{admin.phone}</a></> : null}</li>)}</ul>
                    </div>
                  )}
                  {people.facilities.map((facility) => (
                    <div key={facility.name} className="mt-2">
                      <p className="font-semibold text-slate-900">{facility.name}</p>
                      {facility.readiness && <p className={`text-sm font-semibold ${facility.readiness.ready ? "text-emerald-800" : "text-amber-800"}`} data-testid="ollie-roster-readiness">{facility.readiness.text}</p>}
                      {facility.onDuty && <p className="text-sm text-slate-800">On duty now ({facility.onDuty.shift} shift{facility.onDuty.byHand ? ", set by hand" : ""}): {facility.onDuty.technicians.join(" and ") || "no one assigned"}{facility.onDuty.supervisor ? `, duty Supervisor ${facility.onDuty.supervisor}` : ""}. Next: {facility.onDuty.next.technicians.join(" and ") || "not assigned yet"}{facility.onDuty.next.supervisor ? `, Supervisor ${facility.onDuty.next.supervisor}` : ""}.</p>}
                      {people.intent?.onCall && (facility.onCall.length
                        ? <p className="text-sm text-slate-800">On call now: {facility.onCall.map((entry) => entry.name).join(", then ")}</p>
                        : <p className="text-sm text-amber-800">No one on call — see On-call Roster.</p>)}
                      {facility.people.length ? (
                        <ul className="mt-1 space-y-0.5 text-sm">
                          {facility.people.map((person, index) => <li key={`${person.name}-${index}`} className="text-slate-800"><span className="font-semibold">{person.name}</span> · {person.role}{person.trade ? ` (${person.trade})` : ""}{person.phone ? <> · <a href={`tel:${person.phone}`} className="text-blue-700 underline">{person.phone}</a></> : null}</li>)}
                        </ul>
                      ) : !facility.readiness && <p className="text-sm text-slate-600">No {people.intent?.roles.length ? "one in that role" : "staff"} listed.</p>}
                    </div>
                  ))}
                  {people.intent?.onCall && <p className="mt-2 text-xs text-slate-600">On duty comes from the Duty roster; emergency alerts still use the On-call Roster until the next stage, when they follow the duty crew.</p>}
                  <p className="mt-2 text-xs text-slate-600">From each facility&apos;s staff list; you see only the facilities you are staff of. Full structure: <a href="/facility-team" className="font-semibold text-blue-700 underline">Our team</a>.</p>
                </div>
              )}
              {asked && places && (places.places.length > 0 || places.areas.length > 0) && (
                <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Found in your facilities</p>
                  <ul className="mt-1 space-y-1.5">
                    {places.places.map((place) => <li key={`${place.facility}|${place.location}`} className="text-slate-800"><span className="font-semibold">{place.location}</span>{place.facility ? ` · ${place.facility}` : ""}<span className="block text-xs text-slate-600">Equipment there: {place.equipment.join("; ")}</span>{place.drawing && <DrawingLink drawing={place.drawing} />}</li>)}
                    {places.areas.map((area) => <li key={`${area.facility}|${area.code}`} className="text-slate-800"><span className="font-semibold">{area.name}</span> ({area.code}){area.facility ? ` · ${area.facility}` : ""}{area.drawing && <DrawingLink drawing={area.drawing} />}</li>)}
                  </ul>
                  {places.note && <p className="mt-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{places.note}</p>}
                  <p className="mt-1 text-xs text-slate-600">From the facility&apos;s equipment and area lists. Check on the facility drawings.</p>
                </div>
              )}
              {asked && checkerFound && checker && (
                <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3" data-testid="ollie-checker">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">Your Checking Technician</p>
                  <p className="mt-1 text-sm text-slate-800">{checkerSummary(checker)}</p>
                  {checker.lead.length > 0 && <ul className="mt-1 space-y-0.5 text-sm">{checker.lead.map((j) => <li key={j.id}><a href={`/work-orders/${j.id}`} className="font-semibold text-blue-700 underline">{j.number ?? "Work Order"}</a> {j.title}: <span className="font-semibold">{j.checker ?? "not named yet"}</span></li>)}</ul>}
                  {checker.checking.length > 0 && <><p className="mt-2 text-xs font-semibold text-violet-900">You are the Checking Technician on:</p>
                    <ul className="space-y-0.5 text-sm">{checker.checking.map((j) => <li key={j.id}><a href={`/work-orders/${j.id}`} className="font-semibold text-blue-700 underline">{j.number ?? "Work Order"}</a> {j.title} (Lead: {j.lead ?? "not assigned"})</li>)}</ul></>}
                  <p className="mt-1 text-xs text-slate-600">The Checking Technician is named on each Work Order (not fixed to a person); it is always another Technician of the facility, not the Lead Technician.</p>
                </div>
              )}
              {asked && readyFound && ready && (
                <div className="mt-2 rounded-lg border border-blue-200 bg-blue-50 p-3" data-testid="ollie-readiness">
                  <p className="text-xs font-semibold uppercase tracking-wide text-blue-800">Facility readiness</p>
                  {ready.facilities.length === 0 && <p className="mt-1 text-sm text-slate-700">You are not on the staff of a facility, so there is nothing to check.</p>}
                  {ready.facilities.map((f) => (
                    <div key={f.href} className="mt-2">
                      <p className="text-sm font-bold text-slate-900">{f.facility}: {f.text}</p>
                      <p className="text-xs"><span className="font-black text-red-700">{f.red} red</span> · <span className="font-black text-amber-700">{f.amber} amber</span> · <span className="font-black text-emerald-700">{f.green} green</span></p>
                      {f.todo.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-800">{f.todo.map((t) => <li key={t.title}><span className={t.light === "red" ? "font-black text-red-700" : "font-black text-amber-700"}>{t.title}:</span> {t.detail}</li>)}</ul>}
                      <a href={f.href} className="mt-1 inline-block text-sm font-semibold text-blue-700 underline">Open Facility readiness (with Fix it links)</a>
                    </div>
                  ))}
                </div>
              )}
              {asked && roundFound && round && (
                <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3" data-testid="ollie-daily-round">
                  <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Today&apos;s Daily round</p>
                  {round.rounds.length === 0 && <p className="mt-1 text-sm text-slate-700">No Daily round found for your facilities. <a href="/daily-round" className="font-semibold text-blue-700 underline">Open Daily round</a></p>}
                  <ul className="mt-1 space-y-2 text-sm">{round.rounds.map((r) => (
                    <li key={r.href} className="text-slate-800">
                      <span className="font-semibold">{r.facility}:</span>{" "}
                      {!r.started ? "today's round has not been created yet." : r.finished ? `completed (${r.done} of ${r.total} items${r.faults ? `, ${r.faults} Not OK` : ""}).` : `${r.done} of ${r.total} items recorded${r.faults ? `, ${r.faults} Not OK` : ""} — everything you recorded is saved; carry on from the first item not yet ticked.`}
                      <a href={r.href} className="ml-1 inline-block rounded bg-emerald-700 px-2 py-1 text-xs font-bold text-white">{r.finished ? "View the round" : "Open the round"}{r.number ? ` ${r.number}` : ""}</a>
                      {(r.faultList ?? []).length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{(r.faultList ?? []).map((f) => <li key={f.id}><a href={`/work-orders/${f.id}`} className="font-semibold text-blue-700 underline">{f.number ?? "Work Order"}</a> {f.title} · {f.status === "draft" ? "Draft — add a photo and the location star, then submit" : f.status.replace(/_/g, " ")}</li>)}</ul>}
                      {(r.unreported ?? 0) > 0 && <p className="mt-1 text-xs font-semibold text-red-800">{r.unreported} Not OK item(s) not reported as a fault yet — use Report this fault under the item.</p>}
                    </li>
                  ))}</ul>
                </div>
              )}
              {asked && slaFound && sla && (
                <div className="mt-2 rounded-lg border border-teal-200 bg-teal-50 p-3" data-testid="ollie-sla">
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-800">Approved SLA times</p>
                  {sla.note && <p className="mt-1 text-sm text-slate-800">{sla.note}</p>}
                  {sla.sections.length === 0 && <p className="mt-1 text-sm text-slate-700">No SLA has been approved yet.</p>}
                  {sla.sections.map((section) => (
                    <div key={section.title} className="mt-2">
                      <p className="font-semibold text-slate-900">{section.title}</p>
                      <ul className="mt-1 space-y-1 text-sm">{section.rows.map((row) => <li key={row.priority} className="text-slate-800"><span className="font-semibold">{row.priority}:</span> {row.times.map((t) => `${t.stage} ${t.within}`).join(" · ")}</li>)}</ul>
                    </div>
                  ))}
                  <p className="mt-2 text-xs text-slate-600">Each Work Order shows its own countdown against these times. Full table: <a href="/sla" className="font-semibold text-blue-700 underline">Site SLA</a>.</p>
                </div>
              )}
              {asked && pageGuidance && guide && steps.length > 0 && (
                <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3" data-testid="ollie-page-guidance">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">What to do on {guide.title}, for your role</p>
                  <p className="mt-1 text-slate-800">{guide.intro}</p>
                  <ol className="mt-1 list-decimal space-y-1 pl-5 text-slate-800">{steps.map((step) => <li key={step}>{step}</li>)}</ol>
                  <p className="mt-2 font-semibold text-slate-900">Start with step 1. Anything waiting for you is also outlined in red on the page and listed in Notices.</p>
                  {canSpeak() && <button type="button" onClick={() => speak(`${guide.intro} ${steps.map((step, index) => `Step ${index + 1}. ${step}`).join(" ")}`, true)} className="mt-1 rounded border border-violet-300 px-2 py-0.5 text-xs font-semibold text-violet-900">🔊 Read aloud</button>}
                </div>
              )}
              {asked && query.trim() && answers.length === 0 && !aiEnabled && !peopleFound && !slaFound && !roundFound && !readyFound && !pageGuidance && !guidance && !(places && (places.places.length > 0 || places.areas.length > 0)) && (
                <div className="mt-2 rounded-lg bg-slate-50 p-2 text-slate-700" data-testid="ollie-no-answer">
                  <p>{name} has no prepared answer for that yet. Your question is passed on so the team can teach {name} the answer.</p>
                  {/* Owner, 2 Dec 2026: "Educate Ollie to learn to be smart" — the nearest answers, and teaching on the spot. */}
                  {nearest.length > 0 && <div className="mt-2" data-testid="ollie-did-you-mean"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Did you mean</p>
                    <ul className="mt-1 space-y-1">{nearest.map((faq) => <li key={faq.id}><button type="button" onClick={() => setQuery(faq.question)} className="text-left font-semibold text-blue-700 underline">{faq.question}</button></li>)}</ul></div>}
                  {canTeach && <a href={`/administration/assistant?teach=${encodeURIComponent(query.trim())}#teach`} className="mt-2 inline-block font-semibold text-violet-700 underline" data-testid="ollie-teach-now">Teach {name} the answer now</a>}
                </div>
              )}
              {asked && whoOnJob && workOrder && (
                <div className="mt-2 rounded-lg border-2 border-violet-400 bg-violet-50 p-3 text-sm text-slate-800" data-testid="ollie-who-on-job">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">On {workOrder.reference}</p>
                  {(workOrder.people ?? []).filter((p) => whoOnJob === "both" || (whoOnJob === "lead" ? p.part.startsWith("Lead") : p.part.startsWith("Checking"))).map((p) => <p key={p.part} className="mt-1"><strong>{p.part}:</strong> {p.id ? <a href={`/facility-team#person-${p.id}`} className="font-semibold text-blue-800 underline" data-testid="ollie-person-link">{p.name}</a> : p.name}</p>)}
                  {!(workOrder.people ?? []).length && <>
                    {whoOnJob !== "checker" && <p className="mt-1"><strong>Lead Technician (does the work):</strong> {workOrder.lead ?? "not assigned yet"}</p>}
                    {whoOnJob !== "lead" && <p className="mt-1"><strong>Checking Technician (checks and endorses):</strong> {workOrder.checker ?? "not named yet (a Supervisor names one)"}</p>}
                  </>}
                  <p className="mt-1 text-xs text-slate-600">Press a name to open their card in Our team: email (Send email) and phone.</p>
                  {workOrder.part === "lead" && whoOnJob !== "checker" && <p className="mt-1 font-semibold">That is you.</p>}
                  {workOrder.part === "checker" && whoOnJob !== "lead" && <p className="mt-1 font-semibold">That is you.</p>}
                </div>
              )}
              {asked && placeMissing && workOrder && (
                <div className="mt-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-950" data-testid="ollie-place-missing">
                  {placeMissing.ids.includes("job-checklist")
                    ? <p><strong>{workOrder.reference} has no job checklist.</strong> Job checklists come with planned maintenance Work Orders raised by the maintenance plan (for example the weekly sprinkler pump test). This one was {workOrder.duplicate ? "copied from another Work Order (Duplicate as draft), and a copy does not carry the checklist" : "not raised by the maintenance plan"}. Use the Work Order the plan raised for this week, or ask a Supervisor.</p>
                    : <p><strong>{placeMissing.label}</strong> is not on {workOrder.reference} at this stage ({workOrder.status.replaceAll("_", " ")}). It appears when that step is reached; the Workflow timeline shows who acts next.</p>}
                </div>
              )}
              {asked && place && (
                <div className="mt-2 rounded-lg border-2 border-violet-400 bg-violet-50 p-3" data-testid="ollie-take-me">
                  <p className="text-sm text-slate-800">It is on this page: <strong>{place.label}</strong>.</p>
                  <button type="button" onClick={() => goTo(place)} className="mt-2 min-h-11 w-full rounded-lg bg-violet-700 px-3 text-sm font-black text-white">Take me there ↓</button>
                </div>
              )}
              {asked && guidance && stage && workOrder && (
                <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-800">On {workOrder.reference} ({stage.label})</p>
                  <p className="mt-1 text-slate-800">{(workOrder.todo ?? []).length > 0 ? `Now: ${workOrder.todo![0].label}.${workOrder.todo!.length > 1 ? ` Then: ${workOrder.todo!.slice(1).map((item) => item.label).join("; ")}.` : ""}` : stage.advice}</p>
                  {(workOrder.missing ?? []).length > 0 && <p className="mt-1 text-slate-800">Still missing: {(workOrder.missing ?? []).join("; ")}.</p>}
                  <button type="button" onClick={startTour} className="mt-2 rounded-lg bg-violet-700 px-3 py-1.5 text-sm font-semibold text-white">Show me on the page, step by step</button>
                </div>
              )}
              {/* Owner, 2 Dec 2026: questions people in this role often ask. */}
              {!query.trim() && (
                <div className="mt-2" data-testid="ollie-try-asking">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Try asking</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">{starterQuestions(role).map((q) => (
                    <button key={q} type="button" onClick={() => setQuery(q)} className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-left text-xs font-semibold text-blue-800 hover:bg-blue-100">{q}</button>
                  ))}</div>
                </div>
              )}
              {answers.length > 0 && !(asked && guidance && stage) && (
                <div className="mt-2">
                  {!query.trim() ? <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Common questions here</p> : <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Prepared answers</p>}
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {answers.map((faq) => (
                      <li key={faq.id}>
                        <button
                          type="button"
                          onClick={() => setExpanded((expanded ?? (query.trim() ? answers[0]?.id : null)) === faq.id ? "" : faq.id)}
                          aria-expanded={(expanded ?? (query.trim() ? answers[0]?.id : null)) === faq.id}
                          className="flex w-full items-start justify-between gap-2 px-3 py-2 text-left font-medium text-slate-900 hover:bg-slate-50"
                        >
                          <span>{faq.question}</span>
                          <span aria-hidden="true" className="text-slate-400">{(expanded ?? (query.trim() ? answers[0]?.id : null)) === faq.id ? "−" : "+"}</span>
                        </button>
                        {(expanded ?? (query.trim() ? answers[0]?.id : null)) === faq.id && (
                          <div className="px-3 pb-3 text-slate-700">
                            <p>{faq.answer}</p>
                            {canSpeak() && <button type="button" onClick={() => speak(faq.answer, true)} className="mt-1 rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold">🔊 Read aloud</button>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <details className="rounded-lg border border-slate-200 p-3">
              <summary className="cursor-pointer font-semibold text-slate-900">{name}&apos;s sounds and voice</summary>
              <div className="mt-2 space-y-2">
                <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.sound} onChange={(event) => updatePrefs({ sound: event.target.checked })} className="h-4 w-4" /> Sounds for alerts and when {name} asks what you learnt</label>
                {canSpeak() && <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.voice} onChange={(event) => updatePrefs({ voice: event.target.checked })} className="h-4 w-4" /> Speak in English (alerts and AI answers read aloud)</label>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => playTune("test", true)} className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold">▶ Test sound</button>
                  <button type="button" onClick={() => playTune("alert", true)} className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold">▶ Test alert</button>
                  {canSpeak() && <button type="button" onClick={() => speak(`Hello, I am ${name}, your FMWorks assistant. I will tell you when something needs your attention.`, true)} className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold">▶ Test voice</button>}
                  {canSpeak() && <button type="button" onClick={() => stopSpeaking()} className="rounded border border-slate-300 px-2 py-1 text-xs font-semibold">■ Stop talking</button>}
                </div>
                {!prefs.sound && <p className="text-xs text-amber-800">Sounds are off. You may miss urgent alerts; {name} will remind you after a day.</p>}
                <p className="text-xs text-slate-500">Saved on this device only. Sound plays after you have tapped the page once.</p>
              </div>
            </details>

            <p className="border-t border-slate-100 pt-3 text-xs text-slate-500">
              {role && ["administrator", "facility_administrator", "facility_manager"].includes(role) && <><Link href="/administration/assistant#questions" className="font-semibold text-blue-700 underline" onClick={() => setOpen(false)}>Questions people asked {name}</Link>. </>}
              {role === "administrator" && <><Link href="/administration/assistant" className="font-semibold text-blue-700 underline" onClick={() => setOpen(false)}>Change {name}&apos;s name or picture</Link>. </>}
              Full guide: <Link href="/help/work-orders" className="font-semibold text-blue-700 underline" onClick={() => setOpen(false)}>How to fill in a Work Order</Link>.
              {aiEnabled
                ? "Questions you ask are kept with your role and this page (not your name) so the team can improve the answers; AI questions also go to the AI service. Never type passwords."
                : "Questions you ask are kept with your role and this page (not your name) so the team can improve the answers. Never type passwords."}
            </p>
          </div>
        </aside>
      )}
    </>
  );
}

/** UAT 1 Dec 2026: the layout plan that shows a place found by Ollie, opened in a new tab. */
function DrawingLink({ drawing }: { drawing: PlaceDrawing }) {
  return (
    <a href={facilityDrawingSrc(drawing.id)} target="_blank" rel="noopener" className="mt-0.5 block text-xs font-bold text-blue-700 underline" data-testid="place-drawing">
      Shown on drawing {drawing.code} — {drawing.title}{drawing.revision ? ` (Rev ${drawing.revision})` : ""} · open
    </a>
  );
}
