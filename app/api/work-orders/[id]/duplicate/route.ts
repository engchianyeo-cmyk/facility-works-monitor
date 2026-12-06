import { NextRequest } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errorResponse, rpcResponse, transportFailure } from "@/lib/work-orders/api";
import type { RpcResult, WorkOrderRecord } from "@/lib/work-orders/types";

type RouteContext = { params: Promise<{ id: string }> };

const PLANNED_JOB_NOT_COPYABLE =
  "Planned maintenance jobs come only from the maintenance plan, with their checklist; they cannot be copied.";

export async function POST(_request: NextRequest, { params }: RouteContext) {
  const identity = await getCurrentIdentity();
  if (!identity) return errorResponse("AUTHENTICATION_REQUIRED", "Authentication is required.", 401);
  const { id } = await params;
  const supabase = await createClient();
  const { data: order, error: orderError } = await supabase
    .from("work_orders")
    .select("pm_occurrence_id")
    .eq("id", id)
    .maybeSingle();
  if (orderError) return transportFailure("duplicate");
  if (!order) return errorResponse("NOT_FOUND", "Work order not found.", 404);
  if (order.pm_occurrence_id) return errorResponse("VALIDATION_ERROR", PLANNED_JOB_NOT_COPYABLE);
  const { data, error } = await supabase.rpc("duplicate_work_order", { p_work_order_id: id });
  if (error) return transportFailure("duplicate");
  return rpcResponse(data as RpcResult<WorkOrderRecord> | null, 201);
}
