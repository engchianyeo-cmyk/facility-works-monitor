"use client";

import { createClient } from "@/lib/supabase/client";
import { useEffect, useState } from "react";
import PasswordInput from "@/components/password-input";

type AuthFormProps = {
  mode?: "login";
  nextPath?: string;
};

export default function AuthForm({ nextPath = "/" }: AuthFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // UAT 1 Dec 2026: Sign in waits until the page is ready, so the password is never sent by the browser's plain
  // form fallback (which would put it in the address bar).
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    const supabase = createClient();

    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) {
        const lowerMessage = signInError.message.toLowerCase();
        setError(
          lowerMessage.includes("email not confirmed")
            ? "Confirm your email before signing in. Check your inbox for the confirmation link."
            : lowerMessage.includes("rate limit")
              ? "Too many attempts. Wait a few minutes before trying again."
              : "Email or password is incorrect.",
        );
        return;
      }

      const completeUrl = new URL("/auth/complete", window.location.origin);
      completeUrl.searchParams.set("next", nextPath);
      // A full page load, so the header (root layout) is rebuilt for the account that just signed in.
      window.location.assign(`${completeUrl.pathname}${completeUrl.search}`);
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200";

  return (
    <form method="post" onSubmit={handleSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required className={inputClass} />
      </div>
      <div>
        <label htmlFor="password" className="text-sm font-medium">Password</label>
        <PasswordInput id="password" name="password" autoComplete="current-password" className={inputClass} />
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={submitting || !ready}
        className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
