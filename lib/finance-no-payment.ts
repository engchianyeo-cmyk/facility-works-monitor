/** F2-67 (owner, 7 Dec 2026): Finance must see the evidence behind every approved No payment required decision. */
export type NoPaymentDisposition = {
  work_order_id: string;
  reason_code: string;
  reason: string;
  proposed_by: string;
  proposed_at: string;
  approved_by: string;
  approved_at: string | null;
  approval_note: string | null;
};

export type NoPaymentOrder = {
  id: string;
  work_order_number: string | null;
  title: string;
  facility_id: string | null;
  status: string;
  in_house_work: boolean;
  assigned_vendor_id: string | null;
  reviewed_at: string | null;
  closed_at: string | null;
  facility: { name: string | null } | null;
  vendor: { name: string | null } | null;
};

export type NoPaymentRow = {
  work_order_id: string;
  work_order_number: string;
  title: string;
  facility_id: string | null;
  facility_name: string | null;
  work_order_status: string;
  in_house_work: boolean;
  contractor_name: string | null;
  reason_code: string;
  reason: string;
  proposed_by_name: string;
  proposed_at: string;
  approved_by_name: string;
  approved_at: string | null;
  approval_note: string | null;
  reviewed_at: string | null;
  closed_at: string | null;
};

export const NO_PAYMENT_REASON: Record<string, string> = {
  in_house: "In-house work",
  warranty: "Warranty",
  goodwill: "Contractor goodwill",
  zero_cost: "Genuine zero cost",
  other: "Other",
};

/** Join the approved disposition, the Work Order and the people directory into one evidence row. */
export function noPaymentRows(
  dispositions: NoPaymentDisposition[],
  orders: NoPaymentOrder[],
  people: Array<{ id: string; display_name: string }>,
): NoPaymentRow[] {
  const orderById = new Map(orders.map((order) => [order.id, order]));
  const nameById = new Map(people.map((person) => [person.id, person.display_name]));
  return dispositions.flatMap((disposition) => {
    const order = orderById.get(disposition.work_order_id);
    if (!order) return [];
    return [{
      work_order_id: disposition.work_order_id,
      work_order_number: order.work_order_number ?? "Work Order",
      title: order.title,
      facility_id: order.facility_id,
      facility_name: order.facility?.name ?? null,
      work_order_status: order.status,
      in_house_work: Boolean(order.in_house_work),
      contractor_name: order.in_house_work ? null : order.vendor?.name ?? null,
      reason_code: disposition.reason_code,
      reason: disposition.reason,
      proposed_by_name: nameById.get(disposition.proposed_by) ?? "—",
      proposed_at: disposition.proposed_at,
      approved_by_name: nameById.get(disposition.approved_by) ?? "—",
      approved_at: disposition.approved_at,
      approval_note: disposition.approval_note,
      reviewed_at: order.reviewed_at,
      closed_at: order.closed_at,
    }];
  }).sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? ""));
}

export function noPaymentStatus(status: string): string {
  if (status === "closed") return "Closed — no payment";
  if (status === "reviewed") return "Approved — closing";
  if (status === "completed") return "Approved — waiting for review";
  return status.replaceAll("_", " ");
}
