import "server-only";
import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** M41: run one roster function as the signed-in person; the database decides who may and explains a refusal. */
export async function rosterRpc(name: string, args: Record<string, unknown>, fallback: string) {
  if (!(await getCurrentIdentity())) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const { data, error } = await (await createClient()).rpc(name, args);
  if (error) return NextResponse.json({ error: "Not saved right now. Please try again." }, { status: 503 });
  const r = data as { ok?: boolean; message?: string } | null;
  if (!r?.ok) return NextResponse.json({ error: r?.message ?? fallback }, { status: 409 });
  return NextResponse.json(r);
}

export const list = (value: unknown) => (Array.isArray(value) ? value.map(String).filter(Boolean) : []);
export const text = (value: unknown) => (value == null || value === "" ? null : String(value));
