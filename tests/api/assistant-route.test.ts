import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ getCurrentIdentity: vi.fn(), createClient: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentIdentity: mocks.getCurrentIdentity }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/assistant/settings", () => ({ loadAssistantSettings: vi.fn().mockResolvedValue({ name: "Ollie" }) }));
vi.mock("@/lib/assistant/prompt", () => ({ buildSystemPrompt: vi.fn().mockReturnValue("You are Ollie.") }));
import { POST } from "@/app/api/assistant/route";
import { buildSystemPrompt } from "@/lib/assistant/prompt";

function client() {
  const limit = vi.fn().mockResolvedValue({ data: [], error: null });
  const order = vi.fn().mockReturnValue({ limit });
  const eq = vi.fn().mockReturnValue({ order });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  const rpc = vi.fn().mockImplementation((name: string) => Promise.resolve({ data: name === "work_order_learning_matches" ? [] : { id: "question-1" }, error: null }));
  return { client: { from, rpc }, rpc };
}

function request(question = "How do I approve a Work Order?") {
  return new NextRequest("http://localhost/api/assistant", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, path: "/work-orders/1" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FMW_ASSISTANT_AI", "on");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  mocks.getCurrentIdentity.mockResolvedValue({ userId: "admin-1", role: "administrator", displayName: "Super Administrator" });
  mocks.createClient.mockResolvedValue(client().client);
});

describe("POST assistant", () => {
  test("the Super-Administrator sees Anthropic's reason when the answer fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      type: "error", error: { type: "authentication_error", message: "invalid x-api-key" },
    }), { status: 401, headers: { "content-type": "application/json" } })));

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The AI assistant could not answer just now. Anthropic said: 401 authentication_error: invalid x-api-key." });
    expect(warn).toHaveBeenCalledWith("[assistant] AI service error", { status: 401, type: "authentication_error", message: "invalid x-api-key" });
    warn.mockRestore();
  });

  test("everyone else keeps the plain message", async () => {
    mocks.getCurrentIdentity.mockResolvedValue({ userId: "tech-1", role: "technician", displayName: "A Technician" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { type: "invalid_request_error", message: "credit balance too low" },
    }), { status: 400 })));

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The AI assistant could not answer just now. Use the prepared answers or try again." });
  });

  test("says why even when Anthropic sends no error details", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not json", { status: 429, statusText: "Too Many Requests" })));

    const response = await POST(request());

    expect(await response.json()).toEqual({ error: "The AI assistant could not answer just now. Anthropic said: 429 unknown_error: Too Many Requests." });
    expect(warn).toHaveBeenCalledWith("[assistant] AI service error", { status: 429, type: "unknown_error", message: "Too Many Requests" });
    warn.mockRestore();
  });

  test("sends the right headers and model, and logs the answered question", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      content: [{ type: "text", text: "Open the Work Order and press Approve Work and Quotation." }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answer: "Open the Work Order and press Approve Work and Quotation.", questionId: "question-1" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers).toEqual({ "content-type": "application/json", "x-api-key": "test-key", "anthropic-version": "2023-06-01" });
    expect(JSON.parse(String(init.body))).toMatchObject({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "How do I approve a Work Order?" }] });
  });
  // F2-81 (owner, 10 Dec 2026): the page's facts reach Ollie, so he names people instead of guessing.
  test("passes the page's facts (who is on the job, whose turn, what is missing) to Ollie", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ content: [{ type: "text", text: "Finance has the invoice." }] }), { status: 200 })));
    const request = new NextRequest("http://localhost/api/assistant", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "What happens next?", path: "/work-orders/1", workOrder: {
        id: "a5da186d-f95e-417e-b25b-40d32a6689b0", reference: "FW-2026-0619", status: "reviewed", inHouse: false,
        part: "approver", lead: "Hari Nair", checker: "Farid Ismail", viewerIsNext: false,
        blocker: "Finance has the invoice", quotationDraft: true,
        todo: [{ label: "Upload the contractor invoice", href: "#invoice" }], missing: ["the contractor invoice"],
      } }),
    });

    expect((await POST(request)).status).toBe(200);
    expect(buildSystemPrompt).toHaveBeenCalledWith(expect.objectContaining({ workOrder: expect.objectContaining({
      reference: "FW-2026-0619", part: "approver", lead: "Hari Nair", checker: "Farid Ismail", viewerIsNext: false,
      blocker: "Finance has the invoice", quotationDraft: true, todo: ["Upload the contractor invoice"], missing: ["the contractor invoice"],
    }) }));
  });
});
