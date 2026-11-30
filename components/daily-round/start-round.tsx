"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** M36/M42: start today's round or this week's checks by hand (the daily run normally does it). */
export default function StartRound({ facilityId, kind = "daily" }: { facilityId: string; kind?: "daily" | "weekly" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function start() {
    setBusy(true); setError("");
    const response = await fetch("/api/daily-round/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ facility_id: facilityId, kind }) });
    const body = await response.json().catch(() => ({})) as { error?: string };
    setBusy(false);
    if (!response.ok) { setError(body.error ?? "Not started."); return; }
    router.refresh();
  }
  return <div><button type="button" disabled={busy} onClick={() => void start()} className="min-h-11 rounded-lg bg-blue-700 px-4 font-black text-white disabled:opacity-50">{busy ? "Starting…" : kind === "weekly" ? "Start this week's checks now" : "Start today's round now"}</button>{error && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{error}</p>}</div>;
}
