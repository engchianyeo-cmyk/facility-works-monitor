import { workOrderStatusLabel } from "@/lib/product-terminology";
import type { WorkOrderStatus } from "@/lib/work-orders/types";

export type CompletionReadiness = {
  workRecordReceived: boolean;
  labourHoursRecorded: boolean;
  activeAfterEvidence: boolean;
  ready: boolean;
};

export type OperationalStage = {
  label: string;
  nextAction: string | null;
  completion: CompletionReadiness;
};

export function deriveWorkOrderOperationalStage(input: {
  status: WorkOrderStatus;
  startedAt?: string | null;
  completionNotes?: string | null;
  actualLabourHours?: number | null;
  evidence?: Array<{ category: string | null; deleted_at: string | null }>;
}): OperationalStage {
  const workRecordReceived = Boolean(input.completionNotes?.trim());
  const labourHoursRecorded = input.actualLabourHours !== null
    && input.actualLabourHours !== undefined
    && Number(input.actualLabourHours) >= 0;
  const activeAfterEvidence = (input.evidence ?? []).some(
    (item) => item.category === "after" && !item.deleted_at,
  );
  const completion = {
    workRecordReceived,
    labourHoursRecorded,
    activeAfterEvidence,
    ready: workRecordReceived && labourHoursRecorded && activeAfterEvidence,
  };

  if (input.status === "closed" || input.status === "cancelled") {
    return { label: input.status === "closed" ? "Closed" : "Cancelled", nextAction: null, completion };
  }
  if (input.status === "reviewed") {
    return { label: "Completed", nextAction: null, completion };
  }
  if (input.status === "completed") {
    return { label: "Submitted for Review", nextAction: "Approve as Completed", completion };
  }
  if (input.status === "assigned" || input.status === "in_progress") {
    if (workRecordReceived && labourHoursRecorded) {
      return completion.ready
        ? { label: "Ready to submit Physical Completion", nextAction: "Submit Physical Completion", completion }
        : { label: "Awaiting After Evidence", nextAction: "Add After Evidence", completion };
    }
    if (workRecordReceived || labourHoursRecorded) {
      return { label: "Work Record Submitted", nextAction: "Complete Work Record", completion };
    }
    if (input.status === "in_progress" || input.startedAt) {
      return { label: "Work In Progress", nextAction: "Physical Completion — record the work done", completion };
    }
    return { label: "Assigned — Not Started", nextAction: "Start Work", completion };
  }

  return { label: workOrderStatusLabel(input.status), nextAction: null, completion };
}
