"use client";

import { useEffect, useState } from "react";
import { isSpeaking, SPEAKING_EVENT, stopSpeaking } from "@/lib/help/ollie-voice";

/**
 * UAT 1 Dec 2026 (owner): "Ollie started reading aloud but no button to stop its talking." While Ollie is talking,
 * a Stop button shows at the bottom of every page (the Help panel may be closed); Escape stops it too.
 */
export default function OllieStop({ name = "Ollie" }: { name?: string }) {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const onSpeaking = (event: Event) => setSpeaking(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(SPEAKING_EVENT, onSpeaking);
    return () => window.removeEventListener(SPEAKING_EVENT, onSpeaking);
  }, []);

  useEffect(() => {
    if (!speaking) return;
    // Some browsers do not report the end of speech; check every second as well.
    const timer = window.setInterval(() => { if (!isSpeaking()) setSpeaking(false); }, 1000);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") stopSpeaking(); };
    window.addEventListener("keydown", onKey);
    return () => { window.clearInterval(timer); window.removeEventListener("keydown", onKey); };
  }, [speaking]);

  if (!speaking) return null;
  return (
    <button
      type="button"
      onClick={() => stopSpeaking()}
      data-testid="ollie-stop-talking"
      className="fixed bottom-4 left-4 z-50 flex min-h-11 items-center gap-2 rounded-full bg-red-700 px-4 text-sm font-bold text-white shadow-lg hover:bg-red-800 focus:outline-none focus:ring-4 focus:ring-red-300 print:hidden"
    >
      <span aria-hidden="true">■</span> Stop {name} talking
    </button>
  );
}
