"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { roleLabel } from "@/lib/product-terminology";

type Person = { id: string; name: string; role: string; ready?: boolean; post?: string | null };
/** Owner, 4 Dec 2026: only this Work Order's facility staff (by role), never another facility's. */
export type CopyGroup = { title: string; people: Person[] };

/** People copied on a Work Order are notified at each stage and when the invoice is uploaded. */
export default function CopiedParties({ workOrderId, people, selected, canEdit, groups = null, automatic = {} }: { workOrderId: string; people: Person[]; selected: string[]; canEdit: boolean; groups?: CopyGroup[] | null;
  /** M55 (owner, 4 Dec 2026): people copied automatically (Lead, Checking Technician, Finance); a save never removes them. */
  automatic?: Record<string, string> }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(selected);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const byId = useMemo(() => new Map([...people, ...(groups ?? []).flatMap((g) => g.people)].map((person) => [person.id, person])), [people, groups]);
  const choosable = people.filter((person) => person.role !== "finance");
  const shownGroups: CopyGroup[] = groups ?? [{ title: "", people: choosable }];
  const current = selected.map((id) => byId.get(id)).filter((person): person is Person => Boolean(person));

  async function save() {
    setSaving(true); setError(null);
    try {
      const response = await fetch(`/api/work-orders/${workOrderId}/copied-parties`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ profile_ids: chosen.filter((id) => byId.get(id)?.role !== "finance") }),
      });
      const result = await response.json();
      if (!response.ok) { setError(result.message ?? "Copied parties could not be saved."); return; }
      setEditing(false);
      router.refresh();
    } catch { setError("Unable to reach the Work Order service."); }
    finally { setSaving(false); }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="copied-parties-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="copied-parties-title" className="font-semibold text-slate-900">Copied parties</h2>
          <p className="mt-1 text-sm text-slate-600">Notified at each stage and when the contractor invoice is uploaded. The Lead Technician and the Checking Technician are told automatically, and Finance is copied when the Work Order is Completed. Only this facility&apos;s staff can be copied. The preparer can also add the second Technician here beforehand with Change.</p>
        </div>
        {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-bold">Change</button>}
      </div>
      {!editing && (current.length === 0
        ? <p className="mt-3 text-sm text-slate-500">No one is copied.</p>
        : <ul className="mt-3 flex flex-wrap gap-2">{current.map((person) => <li key={person.id} className="rounded-full bg-slate-100 px-3 py-1 text-sm">{person.name} · {roleLabel(person.role)}</li>)}</ul>)}
      {editing && (
        <div className="mt-4 space-y-3">
          <fieldset className="space-y-1 rounded-lg border border-slate-200 p-3" data-testid="copy-all-groups">
            <legend className="px-1 text-sm font-bold">Choose people to copy</legend>
            {shownGroups.filter((g) => g.people.length).map((group) => <div key={group.title || "all"} className="pt-1">
              {group.title && <p className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-500">{group.title}</p>}
              {group.people.map((person) => (
                <label key={person.id} className={`flex min-h-10 items-center gap-3 text-sm ${person.ready === false ? "text-slate-400" : ""}`}>
                  <input type="checkbox" disabled={person.ready === false || Boolean(automatic[person.id])} checked={Boolean(automatic[person.id]) || chosen.includes(person.id)} onChange={(event) => setChosen((list) => event.target.checked ? [...list, person.id] : list.filter((id) => id !== person.id))} />
                  <span>{person.name} <span className="text-slate-500">· {roleLabel(person.role)}{person.post ? ` · ${person.post}` : ""}</span>
                    {automatic[person.id] ? <span className="block text-xs text-emerald-800">Copied automatically ({automatic[person.id]})</span>
                      : person.ready === false && <span className="block text-xs">Has not signed in yet: can be copied after the first sign-in.</span>}</span>
                </label>
              ))}
            </div>)}
          </fieldset>
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          <div className="flex gap-3">
            <button type="button" disabled={saving} onClick={save} className="min-h-11 rounded-lg bg-blue-700 px-4 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving…" : "Save copied parties"}</button>
            <button type="button" disabled={saving} onClick={() => { setChosen(selected); setEditing(false); }} className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-bold">Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
