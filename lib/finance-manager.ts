/**
 * Owner, 8 Dec 2026 (F2-68): Finance gets one place that answers three questions:
 * which invoices need me, which notices should I have received, and which Work Orders am I tracking?
 * Pure functions so the rules can be tested without a database.
 */
import { REGISTER_STATUS, type RegisterRow } from "@/lib/finance-register";
import { noticeText } from "@/lib/notices";

export type FinanceInvoiceRow = {
  work_order_id: string; work_order_number: string; title: string; vendor_name: string | null; approved_amount: number;
  invoice_reference?: string | null; invoice_amount: number | null; invoice_uploaded_at?: string | null;
  invoice_received_at: string | null; payment_due_at: string | null; payment_status: string;
};

/** Overdue first, then invoices not yet confirmed, then invoices received and waiting for payment. */
const ATTENTION_ORDER = ["overdue", "invoice_uploaded", "invoice_received"] as const;

export function invoicesNeedingAttention<T extends FinanceInvoiceRow>(rows: T[]): T[] {
  const rank = (status: string) => {
    const index = ATTENTION_ORDER.indexOf(status as (typeof ATTENTION_ORDER)[number]);
    return index === -1 ? ATTENTION_ORDER.length : index;
  };
  return rows
    .filter((row) => rank(row.payment_status) < ATTENTION_ORDER.length)
    .sort((a, b) => rank(a.payment_status) - rank(b.payment_status)
      || (a.payment_due_at ?? "9999-12-31").localeCompare(b.payment_due_at ?? "9999-12-31")
      || a.work_order_number.localeCompare(b.work_order_number, "en", { numeric: true }));
}

export type FinanceDashboardNotice = {
  id: string; work_order_id: string | null; event_type: string; created_at: string; read_at: string | null;
  payload: Record<string, unknown> | null; work_order_number?: string | null;
};

/** The notice in the Finance Manager's words, not the raw event name. */
export function financeNoticeLine(event: string): string {
  if (event === "work_order_completed") return "Approved as Completed — payment follows";
  if (event === "work_order_invoice_uploaded") return "Contractor invoice uploaded — confirm receipt and record the payment";
  if (event === "finance_notice_undeliverable") return "A Finance notice could not be delivered — this facility has no Finance member";
  if (event === "finance_daily_reminder") return "Daily payment reminder";
  return noticeText(event).text;
}

export function financeNoticeHref(notice: Pick<FinanceDashboardNotice, "event_type" | "work_order_id">): string {
  if (notice.event_type === "finance_notice_undeliverable") return "/administration/facilities";
  if (notice.event_type === "finance_daily_reminder") return "/finance/register";
  if (!notice.work_order_id) return "";
  const anchor = ["work_order_completed", "work_order_invoice_uploaded"].includes(notice.event_type) ? "#payment-heading" : "";
  return `/work-orders/${notice.work_order_id}${anchor}`;
}

/** Reviewed and closed Work Orders, with the ones still asking Finance for something first. */
export function trackedWorkOrders<T extends RegisterRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(REGISTER_STATUS[b.register_status]?.financeAction ?? false) - Number(REGISTER_STATUS[a.register_status]?.financeAction ?? false)
    || (b.completed_at ?? "").localeCompare(a.completed_at ?? "")
    || (a.work_order_number ?? "").localeCompare(b.work_order_number ?? "", "en", { numeric: true }));
}

/** A facility with no active Finance member cannot deliver invoice or payment notices. */
export function financeCoverage(people: Array<{ role: string }>): { hasFinance: boolean; count: number } {
  const count = people.filter((person) => person.role === "finance").length;
  return { hasFinance: count > 0, count };
}
