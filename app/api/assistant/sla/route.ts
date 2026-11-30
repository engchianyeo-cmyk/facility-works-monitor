import { NextResponse } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { facilityScope } from "@/lib/facility-scope-server";
import { facilitiesNamed } from "@/lib/help/people";
import { asksAboutSla } from "@/lib/help/sla-answer";
import { durationLabel, groupRules, ruleMinutes, SLA_STAGES, type SlaRuleRow } from "@/lib/sla/card";

const PRIORITY: Record<string, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

/**
 * Ollie (owner, 29 Nov 2026): "can you share the SLA for facility one?" — the approved times, read as the signed-in
 * person: the facility's own SLA when it has one, otherwise the standard SLA that applies to every facility.
 */
export async function GET(request: Request) {
  const identity = await getCurrentIdentity();
  if (!identity) return NextResponse.json({ asked: false, sections: [] }, { status: 401 });
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 300);
  if (!asksAboutSla(query)) return NextResponse.json({ asked: false, sections: [] });
  try {
    const supabase = await createClient();
    const scope = await facilityScope(supabase, identity);
    const named = facilitiesNamed(query, scope.facilities);
    const chosen = named.length === scope.facilities.length ? [] : named; // none named = the standard and every own SLA
    const { data } = await supabase.from("sla_rules")
      .select("id,priority_class,work_order_priority,acknowledgement_minutes,response_minutes,attendance_minutes,make_safe_minutes,rectification_minutes,kpi_target_percent,source_clause,service_category:service_categories(code,name),version:sla_agreement_versions(version_number,effective_from,effective_to,agreement:sla_agreements(name,counterparty,facility_id,facility:sites(name)))")
      .eq("is_active", true);
    const rules = ((data ?? []) as unknown as SlaRuleRow[]);
    const own = (id: string) => rules.filter((rule) => rule.version?.agreement?.facility_id === id);
    const standard = rules.filter((rule) => !rule.version?.agreement?.facility_id);
    const pick = chosen.length
      ? chosen.flatMap((facility) => own(facility.id).length ? own(facility.id) : standard)
      : rules;
    const unique = Array.from(new Map(pick.map((rule) => [rule.id, rule])).values());
    const sections = groupRules(unique).map((group) => ({
      title: group.category,
      rows: group.rules.map((rule) => ({
        priority: `${rule.priority_class} · ${PRIORITY[rule.work_order_priority] ?? rule.work_order_priority}`,
        times: SLA_STAGES.map((stage) => ({ stage: stage.label, within: durationLabel(ruleMinutes(rule, stage.key)) })).filter((t) => t.within !== "—"),
      })),
    }));
    const note = chosen.length && chosen.every((facility) => own(facility.id).length === 0)
      ? `${chosen.map((f) => f.name).join(" and ")} has no SLA of its own, so the standard SLA applies.` : null;
    return NextResponse.json({ asked: true, sections, note });
  } catch {
    return NextResponse.json({ asked: true, sections: [], note: null });
  }
}
