import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { ASSISTANT_HOURLY_LIMIT, ASSISTANT_MAX_QUESTION, assistantAiEnabled, looksSensitive } from "@/lib/assistant/config";
import { askAnthropic, assistantFailureReason } from "@/lib/assistant/anthropic";
import { buildSystemPrompt, type LearningForPrompt } from "@/lib/assistant/prompt";
import { loadAssistantSettings } from "@/lib/assistant/settings";
import { createClient } from "@/lib/supabase/server";

/**
 * D-58 option A: the in-app AI assistant. Off unless FMW_ASSISTANT_AI=on and ANTHROPIC_API_KEY are set.
 * It only explains and guides: it receives the question, the person's role, the page and (if open) the Work Order's
 * number, status and the facts the page already shows (who is on it, whose turn it is, what is missing), never their
 * data, passwords or other facilities. Questions are not stored by FMWorks.
 */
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
  if (!identity) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!assistantAiEnabled()) return NextResponse.json({ error: "The AI assistant is not switched on for this system. Use the prepared answers." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const question = String(body.question ?? "").trim();
  if (question.length < 3) return NextResponse.json({ error: "Please type a question." }, { status: 400 });
  if (question.length > ASSISTANT_MAX_QUESTION) return NextResponse.json({ error: `Please keep the question under ${ASSISTANT_MAX_QUESTION} characters.` }, { status: 400 });
  if (looksSensitive(question)) return NextResponse.json({ error: "That looks like a password, code or card number. Remove it; never share these. If it was a real password, change it now." }, { status: 400 });
  if (!underLimit(identity.userId)) return NextResponse.json({ error: "You have asked many questions this hour. Please try again later or use the prepared answers." }, { status: 429 });

  const path = typeof body.path === "string" && body.path.startsWith("/") ? body.path.slice(0, 200) : "/";
  const raw = body.workOrder as Record<string, unknown> | null | undefined;
  // F2-81 (owner, 10 Dec 2026): the page already knows who is on the job and whose turn it is; Ollie answers from that.
  const words = (value: unknown, max: number) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  const list = (value: unknown, max = 6, each = 160) => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim().slice(0, each)).slice(0, max)
    : [];
  const part = ["lead", "checker", "approver", "raiser", "none"].includes(String(raw?.part)) ? raw?.part as "lead" | "checker" | "approver" | "raiser" | "none" : undefined;
  const workOrder = raw && typeof raw.reference === "string" && typeof raw.status === "string"
    ? {
        reference: raw.reference.slice(0, 40), status: raw.status.slice(0, 40), inHouse: raw.inHouse === true,
        part,
        lead: words(raw.lead, 80), checker: words(raw.checker, 80),
        viewerIsNext: raw.viewerIsNext === true,
        endorsementSuperseded: raw.endorsementSuperseded === true,
        blocker: words(raw.blocker, 240),
        quotationDraft: raw.quotationDraft === true,
        // The page sends each step as { label, href }; Ollie needs the label only.
        todo: Array.isArray(raw.todo) ? raw.todo.map((item) => typeof item === "string" ? item : String((item as { label?: unknown } | null)?.label ?? "")).filter((item) => item.trim().length > 0).map((item) => item.trim().slice(0, 160)).slice(0, 6) : [],
        missing: list(raw.missing),
      }
    : null;

  // D-59a: what the team learnt on similar jobs (row security: only Work Orders this person may see).
  const supabase = await createClient();
  const workOrderId = raw && typeof raw.id === "string" && /^[0-9a-f-]{36}$/i.test(raw.id) ? raw.id : null;
  const [settings, matches, team] = await Promise.all([
    loadAssistantSettings(supabase),
    workOrderId ? supabase.rpc("work_order_learning_matches", { p_work_order_id: workOrderId, p_limit: 5 }) : Promise.resolve({ data: [] }),
    supabase.from("assistant_answers").select("question,answer").eq("active", true).order("updated_at", { ascending: false }).limit(60),
  ]);
  const teamAnswers = ((team as { data: unknown }).data ?? []) as Array<{ question: string; answer: string }>;
  const learnings = (((matches as { data: unknown }).data ?? []) as LearningForPrompt[]).slice(0, 5);

  try {
    const result = await askAnthropic(buildSystemPrompt({ role: identity.role, displayName: identity.displayName, path, workOrder, question, assistantName: settings.name, learnings, teamAnswers }), question);
    if (!result.ok) {
      console.warn("[assistant] AI service error", { status: result.status, type: result.type, message: result.message });
      const reason = assistantFailureReason(result);
      return NextResponse.json({
        error: identity.role === "administrator"
          ? `The AI assistant could not answer just now. Anthropic said: ${reason}.`
          : "The AI assistant could not answer just now. Use the prepared answers or try again.",
      }, { status: 502 });
    }
    const answer = result.answer;
    // M33: keep the question and the AI's answer (role and page only) so the team can check and improve it.
    const { data: kept } = await supabase.rpc("log_assistant_question", { p_question: question, p_path: path, p_answered_by: "ai", p_matched: null, p_ai_answer: answer.slice(0, 8000) });
    return NextResponse.json({ answer, questionId: (kept as { id?: string } | null)?.id ?? null }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "The AI assistant could not be reached. Use the prepared answers or try again." }, { status: 504 });
  }
}
