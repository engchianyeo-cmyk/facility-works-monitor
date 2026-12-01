import { NextRequest } from "next/server";
import { getCurrentIdentity } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { errorResponse, rpcResponse, transportFailure } from "@/lib/work-orders/api";
import type { RpcResult, WorkOrderRecord } from "@/lib/work-orders/types";
import { isWorkOrderAction } from "@/lib/work-orders/validation";
import { scheduleEmailDispatch } from "@/lib/notifications/schedule-email";

type RouteContext = { params: Promise<{ id: string }> };

async function transitionWorkOrder(request: NextRequest, { params }: RouteContext) {
  const identity = await getCurrentIdentity();
  if (!identity) return errorResponse("AUTHENTICATION_REQUIRED", "Authentication is required.", 401);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("VALIDATION_ERROR", "Request body must be valid JSON.");
  }

  const action = String(body.action ?? "").toLowerCase();
  if (!isWorkOrderAction(action)) return errorResponse("VALIDATION_ERROR", "Workflow action is invalid.");

  const { id } = await params;
  const payload = { ...body };
  delete payload.action;

  const supabase = await createClient();
  // M44 (owner, 1 Dec 2026): a planned maintenance job with a job checklist is submitted only when every item is recorded.
  if (action === "submit_physical_completion") {
    const { data: left, error: checklistError } = await supabase.rpc("job_checklist_missing", { p_work_order_id: id });
    if (checklistError) return transportFailure("transition");
    if (Number(left) > 0) return errorResponse("CHECKLIST_INCOMPLETE", `Record every item of the Job checklist first (${left} not yet recorded).`, 409);
  }
  const requestResult = action === "review"
    ? await supabase.rpc("verify_completed_work", {
        p_work_order_id: id,
        p_payload: payload,
      })
    : ["accept", "accept_responsibility"].includes(action)
      ? await supabase.rpc("accept_work_responsibility", { p_work_order_id: id })
      : action === "submit_physical_completion"
        ? await supabase.rpc("submit_physical_completion", { p_work_order_id: id, p_payload: payload })
    : await supabase.rpc("transition_work_order", {
        p_work_order_id: id,
        p_action: action,
        p_payload: payload,
      });

  const { data, error } = requestResult;
  if (error) return transportFailure("transition");
  return rpcResponse(data as RpcResult<WorkOrderRecord> | null);
}

export async function POST(request: NextRequest, context: RouteContext) {
  scheduleEmailDispatch(); // D-42: send any emails this action queued, after the response
  try {
    return await transitionWorkOrder(request, context);
  } catch {
    return transportFailure("transition");
  }
}
