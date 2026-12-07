import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { ASSISTANT_HOURLY_LIMIT, assistantAiEnabled, looksSensitive } from "@/lib/assistant/config";
import { askAnthropic, assistantFailureReason } from "@/lib/assistant/anthropic";
import { buildSystemPrompt } from "@/lib/assistant/prompt";
import { loadAssistantSettings } from "@/lib/assistant/settings";
import { createClient } from "@/lib/supabase/server";

/** F2-65: the site team asks Ollie for a first draft, then checks and saves it themselves. Ollie never saves it. */
const recent = new Map<string, number[]>();

function underLimit(userId: string, now = Date.now()): boolean {
  const hour = now - 60 * 60 * 1000;
  const times = (recent.get(userId) ?? []).filter((time) => time > hour);
  if (times.length >= ASSISTANT_HOURLY_LIMIT) {
    recent.set(userId, times);
    return false;
  }
  times.push(now);
  recent.set(userId, times);
  return true;
}

export async function POST(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity || !["administrator", "facility_administrator", "facility_manager"].includes(identity.role)) {
    return NextResponse.json({ error: "Only the Super-Administrator, a Facility Administrator or a Facility Manager can draft an answer." }, { status: 403 });
  }
  if (!assistantAiEnabled()) return NextResponse.json({ error: "The AI assistant is not switched on for this system. Write the answer yourself or ask the system manager." }, { status: 503 });
  if (!underLimit(identity.userId)) return NextResponse.json({ error: "You have asked for many drafts this hour. Please try again later." }, { status: 429 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const question = String(body.question ?? "").trim().slice(0, 1000);
  if (question.length < 5) return NextResponse.json({ error: "Write the question first." }, { status: 400 });
  if (looksSensitive(question)) return NextResponse.json({ error: "That looks like a password, code or card number. Remove it; never share these." }, { status: 400 });
  const path = typeof body.path === "string" && body.path.startsWith("/") ? body.path.slice(0, 200) : "/";

  const supabase = await createClient();
  const [settings, team] = await Promise.all([
    loadAssistantSettings(supabase),
    supabase.from("assistant_answers").select("question,answer").eq("active", true).order("updated_at", { ascending: false }).limit(60),
  ]);
  const teamAnswers = ((team as { data: unknown }).data ?? []) as Array<{ question: string; answer: string }>;

  try {
    const result = await askAnthropic(buildSystemPrompt({
      role: identity.role, displayName: identity.displayName, path, question, assistantName: settings.name, teamAnswers, draft: true,
    }), question, 900);
    if (!result.ok) {
      console.warn("[assistant] AI draft error", { status: result.status, type: result.type, message: result.message });
      return NextResponse.json({
        error: identity.role === "administrator"
          ? `The AI assistant could not draft an answer. Anthropic said: ${assistantFailureReason(result)}.`
          : "The AI assistant could not draft an answer just now. Write it yourself or try again.",
      }, { status: 502 });
    }
    return NextResponse.json({ answer: result.answer.slice(0, 3000) }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The AI assistant could not be reached. Write the answer yourself or try again." }, { status: 504 });
  }
}
