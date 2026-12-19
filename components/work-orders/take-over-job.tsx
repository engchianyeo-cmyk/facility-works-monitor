"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * M48 (owner, 1 Dec 2026): "it must always allow the right Technician to do the necessary work". Shown to a Technician
 * of the facility when the job is held by someone who is not a Technician (e.g. the Facility Manager pressed Accept).
 */
export function TakeOverJob({ workOrderId, holderName, holderRole, notTechnician = true, draft = false, started = false }: { workOrderId: string; holderName: string; holderRole: string; notTechnician?: boolean; draft?: boolean; started?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function takeOver() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/work-orders/${workOrderId}/transition`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "accept" }),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) {
        setError(result.message ?? "The job could not be taken over. Nothing was changed.");
        return;
      }
      router.refresh();
    } catch {
      setError("No connection. Nothing was changed; try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="take-over-job" data-testid="take-over-job" className="scroll-mt-24 rounded-xl border-2 border-amber-300 bg-amber-50 p-5">
      <h2 className="font-semibold text-amber-950">You can do this job</h2>
      <p className="mt-1 text-sm text-amber-900">
        This job is held by <strong>{holderName}</strong> ({holderRole}){notTechnician ? ", not by a Technician" : ""}. As {notTechnician ? "a Technician of this facility" : "the Technician on duty now"} you can take it
        over. You then become the Lead Technician and can {draft ? "finish the Draft (location, photo, anything still missing) and submit it for approval" : started ? "carry on the work: add the photos, mark the location, fill in the checklist and complete it. What has already been recorded stays credited to whoever did it" : "start the work, add photos, fill in the checklist and complete it"}.
        {" "}{holderName} is told.
      </p>
      <button type="button" onClick={takeOver} disabled={busy}
        className="mt-3 min-h-11 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
        {busy ? "Taking over…" : "Take over this job"}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </section>
  );
}
