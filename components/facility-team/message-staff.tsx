"use client";

import { useState } from "react";

/** Singapore work mobiles are 8 digits (8xxx xxxx / 9xxx xxxx); WhatsApp needs the country code (65). */
export function whatsappNumber(contact: string | null): string | null {
  if (!contact) return null;
  const digits = contact.replace(/[^0-9]/g, "");
  if (/^[89]\d{7}$/.test(digits)) return `65${digits}`;
  return digits.length >= 10 ? digits : null;
}

/**
 * UAT 1 Dec 2026 (owner): message any colleague on WhatsApp from Our team — Supervisor to Technician, the other way
 * round, or Technician to Technician. FMWorks does not connect to WhatsApp (D-74): this opens WhatsApp on the sender's
 * own phone or computer with the message written; the sender presses Send there. With a work mobile recorded, the chat
 * opens with that person; without one, the sender picks him in WhatsApp.
 */
export default function MessageStaff({ name, contact, from }: { name: string; contact: string | null; from: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const number = whatsappNumber(contact);
  const body = `Hi ${name}, ${text.trim()} — ${from} (FMWorks)`;
  const href = number ? `https://wa.me/${number}?text=${encodeURIComponent(body)}` : `https://wa.me/?text=${encodeURIComponent(body)}`;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} data-testid="message-staff"
        className="mt-2 min-h-9 rounded-lg border border-emerald-600 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50">
        Message on WhatsApp
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <label className="block text-xs font-bold text-slate-700">Message to {name}
        <textarea value={text} onChange={(event) => setText(event.target.value)} rows={3} maxLength={1000} autoFocus
          className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" placeholder="e.g. Please check the AHU-2 alarm in 2-07 when you can." />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <a href={text.trim() ? href : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!text.trim()}
          onClick={() => { if (text.trim()) { setOpen(false); setText(""); } }}
          className={`inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-bold text-white ${text.trim() ? "bg-emerald-700 hover:bg-emerald-800" : "pointer-events-none bg-slate-400"}`}>
          Send on WhatsApp
        </a>
        <button type="button" onClick={() => { setOpen(false); setText(""); }} className="min-h-9 rounded-lg border border-slate-300 px-3 text-xs font-bold">Cancel</button>
      </div>
      <p className="text-[11px] text-slate-500">{number ? "WhatsApp opens with this person's chat and your message; press Send there." : "No work mobile is recorded for this person: WhatsApp opens with your message; choose them there and press Send."}</p>
    </div>
  );
}
