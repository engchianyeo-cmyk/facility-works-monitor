import { assistantModel } from "@/lib/assistant/config";

/** F2-61: the one place that talks to Anthropic, so the answer route and the draft route report failures the same way. */
export type AnthropicFailure = { status: number; type: string; message: string };
export type AnthropicResult = { ok: true; answer: string } | ({ ok: false } & AnthropicFailure);

export async function askAnthropic(system: string, question: string, maxTokens = 700): Promise<AnthropicResult> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // A key copied from a password manager or Vercel can carry a trailing space or newline; trim it before use.
      "x-api-key": String(process.env.ANTHROPIC_API_KEY ?? "").trim(),
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: assistantModel(),
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: question }],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = (await response.json().catch(() => null)) as {
    content?: Array<{ type: string; text?: string }>;
    error?: { type?: unknown; message?: unknown };
  } | null;
  const answer = result?.content?.filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n").trim();
  if (!response.ok || !answer) {
    const failure = result?.error;
    const type = typeof failure?.type === "string" && failure.type.trim() ? failure.type.trim().slice(0, 80) : response.ok ? "empty_answer" : "unknown_error";
    const message = typeof failure?.message === "string" && failure.message.trim() ? failure.message.trim().slice(0, 300) : response.ok ? "Anthropic returned no text" : response.statusText || "no message";
    // F2-61: log the status, type and message (never the key) so a failed connection can be explained.
    console.warn("[assistant] AI service error", { status: response.status, type, message });
    return { ok: false, status: response.status, type, message };
  }
  return { ok: true, answer };
}

export function assistantFailureReason(failure: AnthropicFailure): string {
  return `${failure.status} ${failure.type}: ${failure.message}`;
}
