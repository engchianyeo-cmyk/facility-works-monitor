import { beforeEach, describe, expect, test, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({ getCurrentIdentity: vi.fn(), createClient: vi.fn(), buildSystemPrompt: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentIdentity: mocks.getCurrentIdentity }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
vi.mock("@/lib/assistant/settings", () => ({ loadAssistantSettings: vi.fn().mockResolvedValue({ name: "Ollie" }) }));
vi.mock("@/lib/assistant/prompt", () => ({ buildSystemPrompt: mocks.buildSystemPrompt }));
import { POST } from "@/app/api/assistant/draft/route";

function client() {
  const limit = vi.fn().mockResolvedValue({ data: [], error: null });
  const order = vi.fn().mockReturnValue({ limit });
  const eq = vi.fn().mockReturnValue({ order });
  const select = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ select });
  return { client: { from }, from };
}

function request(body: Record<string, unknown> = { question: "How do I mark the location on the drawing?", path: "/work-orders/abc" }) {
  return new NextRequest("http://localhost/api/assistant/draft", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FMW_ASSISTANT_AI", "on");
  vi.stubEnv("ANTHROPIC_API_KEY", " test-key ");
  mocks.getCurrentIdentity.mockResolvedValue({ userId: "manager-1", role: "facility_manager", displayName: "A Manager" });
  mocks.createClient.mockResolvedValue(client().client);
  mocks.buildSystemPrompt.mockReturnValue("draft prompt");
});

describe("POST assistant draft", () => {
  test("returns a draft answer, using the page and the draft instructions", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      content: [{ type: "text", text: "1. Open the drawing. 2. Press ★ Location star." }],
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ answer: "1. Open the drawing. 2. Press ★ Location star." });
    expect(mocks.buildSystemPrompt).toHaveBeenCalledWith(expect.objectContaining({
      role: "facility_manager", path: "/work-orders/abc", question: "How do I mark the location on the drawing?", draft: true,
    }));
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.headers).toMatchObject({ "x-api-key": "test-key" });
  });

  test("the Super-Administrator sees why the draft failed", async () => {
    mocks.getCurrentIdentity.mockResolvedValue({ userId: "admin-1", role: "administrator", displayName: "Super Administrator" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { type: "authentication_error", message: "invalid x-api-key" },
    }), { status: 401 })));

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "The AI assistant could not draft an answer. Anthropic said: 401 authentication_error: invalid x-api-key." });
    warn.mockRestore();
  });

  test("a Technician cannot use the teaching draft", async () => {
    mocks.getCurrentIdentity.mockResolvedValue({ userId: "tech-1", role: "technician", displayName: "A Technician" });
    const response = await POST(request());
    expect(response.status).toBe(403);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });
});
