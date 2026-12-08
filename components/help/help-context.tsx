"use client";

import { useEffect } from "react";

/** D-58: a page tells the Help panel which Work Order stage it shows (no data leaves the page). */
/** UAT 3 Dec 2026 (owner): "Ollie must learn who he is guiding" — the viewer's part on this Work Order. */
export type WorkOrderPart = "lead" | "checker" | "approver" | "raiser" | "none";
export type HelpWorkOrderContext = { id: string; reference: string; status: string; inHouse: boolean; missing?: string[]; checklist?: boolean; part?: WorkOrderPart; lead?: string; checker?: string; todo?: Array<{ label: string; href: string }>;
  /** F2-62: true when the next step on the timeline is this viewer's, so Ollie does not say "nothing else to do". */
  viewerIsNext?: boolean;
  /** F2-76/78: an endorsement given before the final cost changed no longer counts. */
  endorsementSuperseded?: boolean;
  /** F2-77/78: who the app says is blocking the job, in words. */
  blocker?: string | null;
  /** F2-73/78: the after-the-fact quotation is still a Draft. */
  quotationDraft?: boolean;
  /** Owner, 6 Dec 2026 (F2-48): who is responsible for what on this Work Order, each linked to their Our team card. */
  people?: Array<{ part: string; name: string; id: string | null }>;
  /** F2-58: this Work Order is a copy (Duplicate as draft). */
  duplicate?: boolean };

type Listener = (context: HelpWorkOrderContext | null) => void;
let current: HelpWorkOrderContext | null = null;
const listeners = new Set<Listener>();

export function subscribeHelpContext(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

function publish(next: HelpWorkOrderContext | null) {
  current = next;
  for (const listener of listeners) listener(next);
}

export default function HelpContext({ id, reference, status, inHouse, missing = [], checklist = false, part, lead, checker, viewerIsNext = false, endorsementSuperseded = false, blocker = null, quotationDraft = false, todo, people, duplicate = false }: HelpWorkOrderContext) {
  const missingKey = missing.join("|");
  // Owner, 5 Dec 2026 (F2-35): the Lead Technician's open steps, so Ollie walks the same list as the page, from the first open one.
  const todoKey = todo ? JSON.stringify(todo) : "";
  const peopleKey = people ? JSON.stringify(people) : "";
  useEffect(() => {
    publish({ id, reference, status, inHouse, missing: missingKey ? missingKey.split("|") : [], checklist, part, lead, checker, viewerIsNext, endorsementSuperseded, blocker, quotationDraft, todo: todoKey ? JSON.parse(todoKey) as Array<{ label: string; href: string }> : undefined, people: peopleKey ? JSON.parse(peopleKey) as Array<{ part: string; name: string; id: string | null }> : undefined, duplicate });
    return () => publish(null);
  }, [id, reference, status, inHouse, missingKey, checklist, part, lead, checker, viewerIsNext, endorsementSuperseded, blocker, quotationDraft, todoKey, peopleKey, duplicate]);
  return null;
}
