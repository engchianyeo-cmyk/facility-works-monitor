import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { ChecklistItem, ChecklistResult } from "@/lib/job-checklist";

type Supabase = Awaited<ReturnType<typeof createClient>>;
const ITEM_COLUMNS = "id,requirement_id,position,section,label,reading_unit,reading_min,reading_max,guide,active";

/** M44: the checklist items of a planned maintenance task (active only unless asked). */
export async function loadChecklistItems(supabase: Supabase, requirementId: string, includeInactive = false): Promise<ChecklistItem[]> {
  let query = supabase.from("maintenance_checklist_items").select(ITEM_COLUMNS).eq("requirement_id", requirementId).order("position");
  if (!includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  return error ? [] : ((data ?? []) as ChecklistItem[]);
}

/** M44: a planned maintenance Work Order's checklist and what has been recorded on it. */
export async function loadWorkOrderChecklist(supabase: Supabase, workOrderId: string, pmOccurrenceId: string | null) {
  if (!pmOccurrenceId) return { requirementId: null, items: [] as ChecklistItem[], results: [] as ChecklistResult[] };
  const { data: occurrence } = await supabase.from("pm_occurrences").select("requirement_id").eq("id", pmOccurrenceId).maybeSingle();
  const requirementId = (occurrence as { requirement_id?: string } | null)?.requirement_id ?? null;
  if (!requirementId) return { requirementId: null, items: [] as ChecklistItem[], results: [] as ChecklistResult[] };
  const [items, { data: results }] = await Promise.all([
    loadChecklistItems(supabase, requirementId),
    supabase.from("work_order_checklist_results").select("item_id,ok,reading,note,recorded_by,recorded_at").eq("work_order_id", workOrderId),
  ]);
  return { requirementId, items, results: (results ?? []) as ChecklistResult[] };
}
