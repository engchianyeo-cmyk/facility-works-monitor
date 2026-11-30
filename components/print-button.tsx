"use client";

/** Owner, 30 Nov 2026: print what is on screen (the header, menus, buttons and Ollie are left off the paper). */
export default function PrintButton({ label = "Print", className = "" }: { label?: string; className?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:bg-slate-50 print:hidden ${className}`}>
      <span aria-hidden>🖨</span> {label}
    </button>
  );
}
