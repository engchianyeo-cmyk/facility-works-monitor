import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { noPaymentRows, type NoPaymentDisposition, type NoPaymentOrder, type NoPaymentRow } from "./finance-no-payment";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * F2-67: Finance's evidence for a Work Order closed without payment. The database rules already limit
 * dispositions and Work Orders to the Finance member's facilities; this loader only joins the recorded
 * evidence to the Work Order and the people directory. No new database object is needed.
 */
export async function loadNoPaymentRows(supabase: Supabase): Promise<{ rows: NoPaymentRow[]; error: unknown }> {
  const { data, error } = await supabase
    .from("work_order_financial_dispositions")
    .select("work_order_id,reason_code,reason,proposed_by,proposed_at,approved_by,approved_at,approval_note")
    .eq("disposition_type", "no_payment_required")
    .eq("status", "approved");
  if (error) return { rows: [], error };

  const dispositions = (data ?? []) as NoPaymentDisposition[];
  const ids = [...new Set(dispositions.map((row) => row.work_order_id))];
  if (ids.length === 0) return { rows: [], error: null };

  const [orders, people] = await Promise.all([
    supabase
      .from("work_orders")
      .select("id,work_order_number,title,facility_id,status,in_house_work,assigned_vendor_id,reviewed_at,closed_at,facility:sites!work_orders_facility_id_fkey(name),vendor:vendors!work_orders_assigned_vendor_fkey(name)")
      .in("id", ids),
    supabase.rpc("work_order_people_directory"),
  ]);
  if (orders.error || people.error) return { rows: [], error: orders.error ?? people.error };

  return {
    rows: noPaymentRows(
      dispositions,
      (orders.data ?? []) as unknown as NoPaymentOrder[],
      (people.data ?? []) as Array<{ id: string; display_name: string }>,
    ),
    error: null,
  };
}
