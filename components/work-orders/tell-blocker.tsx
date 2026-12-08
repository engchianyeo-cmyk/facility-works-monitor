"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * F2-77 (owner, 8 Dec 2026): the person blocking the Work Order is told directly, instead of the Approver waiting
 * in silence. The database decides who that person is (public.work_order_blocker), so the button cannot name the
 * wrong one.
 */
export default function TellBlocker({ workOrderId, name }: { workOrderId: string; name: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const who = name?.trim() || "the person blocking this Work Order";
  async function tell() {
    setBusy(true); setMessage(null); setFailed(false);
    try {
      const response = await fetch(`/api/work-orders/${workOrderId}/nudge`, { method: "POST" });
      const result = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; person?: string; already?: boolean };
      if (!response.ok || result.ok === false) {
        setFailed(true); setMessage(result.message ?? "The reminder could not be sent."); return;
      }
      setMessage(result.already ? (result.message ?? `${who} was already told in the last 30 minutes.`) : `${result.person ?? who} has been told: it is his turn now.`);
      router.refresh();
    } catch { setFailed(true); setMessage("Unable to reach the Work Order service."); }
    finally { setBusy(false); }
  }
  return <div className="mt-2">
    <button type="button" onClick={() => void tell()} disabled={busy} data-testid="tell-blocker"
      className="flex min-h-11 w-full items-center justify-center rounded-lg border-2 border-violet-700 bg-white px-4 font-black text-violet-900 disabled:opacity-60">
      {busy ? "Telling…" : `Tell ${who} to do his part now`}
    </button>
    {message && <p role={failed ? "alert" : "status"} className={`mt-1 text-sm font-semibold ${failed ? "text-red-800" : "text-emerald-800"}`}>{message}</p>}
  </div>;
}
