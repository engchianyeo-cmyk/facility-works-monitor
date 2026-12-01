import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { memberFacilities } from "@/lib/daily-round-data";
import { loadReadiness } from "@/lib/facility-readiness-data";
import { asksAboutFacilityReadiness, readinessChecks, readinessSummary } from "@/lib/facility-readiness";

/** Release 3 / M45: Ollie answers "Is my facility ready?" for each facility the person is on the staff of. */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ asked: false, facilities: [] }, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 200);
  if (!asksAboutFacilityReadiness(query)) return NextResponse.json({ asked: false, facilities: [] });
  const supabase = await createClient();
  const facilities = (await memberFacilities(supabase)).slice(0, 5);
  const canAdminister = identity.role === "administrator" || identity.role === "facility_administrator";
  const out = [];
  for (const facility of facilities) {
    const readiness = await loadReadiness(supabase, facility.id);
    if (!readiness) continue;
    const checks = readinessChecks(readiness, canAdminister);
    const summary = readinessSummary(checks);
    const order = { red: 0, amber: 1, green: 2 } as const;
    const todo = checks.filter((c) => c.light !== "green").sort((a, b) => order[a.light] - order[b.light]).slice(0, 4)
      .map((c) => ({ title: c.title, light: c.light, detail: c.detail }));
    out.push({ facility: facility.name, href: `/facility-readiness?facility=${facility.id}`, ...summary, todo });
  }
  return NextResponse.json({ asked: true, facilities: out });
}
