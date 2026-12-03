"use client";

import { whatsappNumber } from "@/components/facility-team/message-staff";

/**
 * UAT 1 Dec 2026 (owner): besides the in-app notice and email, the manager may tell the assigned Technician on WhatsApp.
 * FMWorks does not connect to WhatsApp (D-74: no outside connection): this opens WhatsApp on the manager's own phone or
 * computer with the message written; he picks the Technician and presses Send himself.
 */
export function whatsappText(name: string, reference: string, title: string, link: string): string {
  return `Hi ${name}, you have been assigned Work Order ${reference}: ${title}. Please open it in FMWorks and carry out the work: ${link}`;
}

// Owner, 4 Dec 2026: with the Technician's work mobile recorded, the chat opens straight with him (no picking him).
export default function WhatsAppTell({ name, reference, title, contact = null }: { name: string; reference: string; title: string; contact?: string | null }) {
  const link = typeof window === "undefined" ? "" : window.location.href.split("#")[0];
  const number = whatsappNumber(contact);
  const text = encodeURIComponent(whatsappText(name, reference, title, link));
  const href = number ? `https://wa.me/${number}?text=${text}` : `https://wa.me/?text=${text}`;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" data-testid="whatsapp-tell"
      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-emerald-600 bg-white px-4 text-sm font-bold text-emerald-800 hover:bg-emerald-50">
      Also tell {name} on WhatsApp
    </a>
  );
}
