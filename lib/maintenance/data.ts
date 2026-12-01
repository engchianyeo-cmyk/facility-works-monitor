import { createClient } from "@/lib/supabase/server";
import type { PmDeferral, PmOccurrence, PmRequirement, PmWorkOrder } from "./types";

export async function loadPmRequirements(){const supabase=await createClient();const result=await supabase.from("maintenance_requirements").select("id,requirement_number,state,current_revision_id,asset:assets(id,asset_tag,name,criticality,lifecycle_status,site,location,system:asset_systems(system_code,name)),current_revision:maintenance_requirement_revisions!maintenance_requirements_current_revision_fkey(id,revision_number,title,scope,maintenance_type,interval_value,interval_unit,first_due_date,lead_time_days,department_id,responsible_team_id,default_priority,estimated_hours,evidence_guidance,instructions,procedure_reference,effective_date,created_at,department:departments(code,name),responsible_team:maintenance_teams(name))").order("requirement_number");return{data:(result.error?[]:result.data??[])as unknown as PmRequirement[],error:result.error};}

export async function loadPmOccurrences(){const supabase=await createClient();const[occurrenceResult,complianceResult]=await Promise.all([supabase.from("pm_occurrences").select("id,requirement_id,requirement_revision_id,occurrence_number,original_due_date,current_due_date,generation_status,generation_attempts,last_generation_error_code,cancellation_reason,cancelled_at,asset:assets(id,asset_tag,name,criticality,lifecycle_status,site,location,system:asset_systems(system_code,name)),work_order:work_orders(id,work_order_number,title,status,due_date,assigned_technician_id,assigned_vendor_id,assigned_team_id,assigned_to),deferrals:pm_occurrence_deferrals(id,sequence_number,previous_due_date,revised_due_date,reason,deferred_at,deferred_by)").order("current_due_date"),supabase.from("pm_occurrence_compliance").select("id,compliance_state,deferral_count,deferred,repeatedly_deferred")]);const compliance=new Map((complianceResult.data??[]).map(row=>[row.id,row]));const occurrences=((occurrenceResult.error?[]:occurrenceResult.data??[])as unknown as Array<PmOccurrence&{deferrals?:PmDeferral[]}>).map(item=>({...item,work_order:linkedWorkOrder((item as {work_order?:unknown}).work_order),...compliance.get(item.id)}));return{data:occurrences,error:occurrenceResult.error??complianceResult.error};}

/**
 * UAT 1 Dec 2026 (owner: "Open Work Order" opened "could not be loaded"): the database returns a visit's Work Orders
 * as a list (the one-Work-Order-per-visit rule is a partial unique index), so an empty list still showed a link to
 * /work-orders/undefined. Use the visit's live Work Order (else the latest one, e.g. a cancelled one), or none.
 */
function linkedWorkOrder(value: unknown): PmWorkOrder | null {
  const list = (Array.isArray(value) ? value : value ? [value] : []) as PmWorkOrder[];
  const usable = list.filter((w) => w && typeof w.id === "string" && w.id);
  return usable.find((w) => w.status !== "cancelled") ?? usable[usable.length - 1] ?? null;
}
