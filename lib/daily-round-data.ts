import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { RoundCheck, RoundResult, RoundSettings, WeeklyResult, WeeklyTask } from "@/lib/daily-round";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The facilities this person is staff of (row security decides what is visible). */
export async function memberFacilities(supabase: Supabase) {
  const { data: sites } = await supabase.from("sites").select("id,name").eq("is_active", true).order("name");
  const list = (sites ?? []) as Array<{ id: string; name: string }>;
  const allowed = await Promise.all(list.map(async (site) => (await supabase.rpc("facility_member", { p_facility_id: site.id })).data === true));
  return list.filter((_, index) => allowed[index]);
}

export async function loadChecklist(supabase: Supabase, facilityId: string, includeInactive = false): Promise<RoundCheck[]> {
  const { data } = await supabase.from("daily_round_checks")
    .select("id,title,equipment,position,active,items:daily_round_items(id,label,reading_unit,reading_min,reading_max,reading_guide,position,active)")
    .eq("facility_id", facilityId).order("position").order("title");
  return ((data ?? []) as Array<{ id: string; title: string; equipment: string | null; position: number; active: boolean; items: Array<{ id: string; label: string; reading_unit: string | null; reading_min: number | string | null; reading_max: number | string | null; reading_guide: string | null; position: number; active: boolean }> }>)
    .filter((c) => includeInactive || c.active)
    .map((c) => ({ id: c.id, title: c.title, equipment: c.equipment, position: c.position, active: c.active,
      items: c.items.filter((i) => includeInactive || i.active).sort((a, b) => a.position - b.position || a.label.localeCompare(b.label))
        .map((i) => ({ id: i.id, label: i.label, unit: i.reading_unit, position: i.position, active: i.active,
          min: i.reading_min == null ? null : Number(i.reading_min), max: i.reading_max == null ? null : Number(i.reading_max), guide: i.reading_guide })) }));
}

export async function loadRoundSettings(supabase: Supabase, facilityId: string): Promise<RoundSettings> {
  const { data } = await supabase.from("facility_settings").select("daily_round_enabled,daily_round_ready,daily_round_due,daily_round_technician_id,daily_round_cover_id").eq("facility_id", facilityId).maybeSingle();
  return { enabled: Boolean(data?.daily_round_enabled), ready: String(data?.daily_round_ready ?? "07:00"), due: String(data?.daily_round_due ?? "10:00"),
    technician_id: (data?.daily_round_technician_id as string | null) ?? null, cover_id: (data?.daily_round_cover_id as string | null) ?? null };
}

/** M42: a daily round or weekly check record. */
export type RoundRecord = { id: string; number: string; kind: "daily" | "weekly"; period_start: string; status: "open" | "completed" | "cancelled"; due_at: string; ready_at: string;
  technician_id: string | null; cover_id: string | null; completed_at: string | null; completed_by: string | null };

export async function loadRecord(supabase: Supabase, facilityId: string, kind: "daily" | "weekly", periodStart: string): Promise<RoundRecord | null> {
  const { data } = await supabase.from("round_records").select("id,number,kind,period_start,status,due_at,ready_at,technician_id,cover_id,completed_at,completed_by")
    .eq("facility_id", facilityId).eq("kind", kind).eq("period_start", periodStart).maybeSingle();
  return (data as RoundRecord | null) ?? null;
}

/** Work Order numbers for the faults linked to results. */
async function faultNumbers(supabase: Supabase, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data } = await supabase.from("work_orders").select("id,work_order_number").in("id", ids);
  return new Map(((data ?? []) as Array<{ id: string; work_order_number: string | null }>).map((w) => [w.id, w.work_order_number ?? ""]));
}

export async function loadDailyResults(supabase: Supabase, recordId: string): Promise<RoundResult[]> {
  const { data } = await supabase.from("daily_round_results").select("item_id,ok,reading,note,recorded_at,out_of_range,fault_work_order_id").eq("record_id", recordId);
  const rows = (data ?? []) as RoundResult[];
  const numbers = await faultNumbers(supabase, rows.map((r) => r.fault_work_order_id).filter(Boolean) as string[]);
  return rows.map((r) => ({ ...r, fault_number: r.fault_work_order_id ? numbers.get(r.fault_work_order_id) ?? null : null }));
}

export async function loadWeekly(supabase: Supabase, facilityId: string, weekStart: string, recordId: string | null): Promise<{ tasks: WeeklyTask[]; results: WeeklyResult[] }> {
  const [{ data: tasks }, { data: results }] = await Promise.all([
    supabase.rpc("round_weekly_occurrences", { p_facility_id: facilityId, p_week: weekStart }),
    recordId ? supabase.from("weekly_check_results").select("occurrence_id,ok,note,recorded_at,fault_work_order_id").eq("record_id", recordId) : Promise.resolve({ data: [] }),
  ]);
  const rows = (results ?? []) as WeeklyResult[];
  const numbers = await faultNumbers(supabase, rows.map((r) => r.fault_work_order_id).filter(Boolean) as string[]);
  return { tasks: (tasks ?? []) as WeeklyTask[], results: rows.map((r) => ({ ...r, fault_number: r.fault_work_order_id ? numbers.get(r.fault_work_order_id) ?? null : null })) };
}

/** Recent records of a facility, newest first. */
export async function recentRecords(supabase: Supabase, facilityId: string, limit = 14): Promise<RoundRecord[]> {
  const { data } = await supabase.from("round_records").select("id,number,kind,period_start,status,due_at,ready_at,technician_id,cover_id,completed_at,completed_by")
    .eq("facility_id", facilityId).order("period_start", { ascending: false }).order("kind").limit(limit);
  return (data ?? []) as RoundRecord[];
}
