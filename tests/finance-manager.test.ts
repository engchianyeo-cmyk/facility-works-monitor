import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { financeCoverage, financeNoticeHref, financeNoticeLine, invoicesNeedingAttention, trackedWorkOrders } from "@/lib/finance-manager";
import type { RegisterRow } from "@/lib/finance-register";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const financePage = read("app/finance/page.tsx");
const staffPanel = read("components/administration/facility-setup.tsx");
const workOrderPage = read("app/work-orders/[id]/page.tsx");
const noticeText = read("lib/notices.ts");
const emailRules = read("lib/notifications/email-rules.ts");
const migration = read("supabase/migrations/20261215120000_finance_notice_guard_alert.sql");
const releaseVerify = read("scripts/release-verify.mjs");

const invoice = (overrides: Partial<{ work_order_id: string; work_order_number: string; title: string; vendor_name: string | null; approved_amount: number;
  invoice_amount: number | null; invoice_received_at: string | null; payment_due_at: string | null; payment_status: string }>) => ({
  work_order_id: "w1", work_order_number: "FW-2026-0001", title: "Chiller repair", vendor_name: "ColdFront", approved_amount: 900,
  invoice_amount: 900, invoice_received_at: null, payment_due_at: null, payment_status: "invoice_uploaded", ...overrides,
});

const registerRow = (overrides: Partial<RegisterRow>): RegisterRow => ({
  work_order_id: "w1", work_order_number: "FW-2026-0001", title: "Chiller repair", facility_name: "Facility 2", status: "reviewed",
  in_house_work: false, emergency_work: false, contractor_name: "ColdFront", technician_name: null, approved_by_name: "Approver",
  approved_at: null, completed_by_name: "Supervisor", completed_at: "2026-12-07T15:30:00Z", closed_at: null, work_performed: null,
  actual_labour_hours: null, actual_work_started_at: null, actual_work_ended_at: null, approved_amount: 900, final_amount: 900,
  invoice_reference: "CF/INV/2026/0007", invoice_amount: 900, invoice_uploaded_at: "2026-12-07T15:33:00Z", invoice_received_at: null,
  payment_due_at: null, payment_terms_days: null, paid_at: null, paid_amount: null, payment_reference: null, register_status: "invoice_uploaded",
  ...overrides,
});

describe("F2-68 Finance Manager dashboard", () => {
  it("shows overdue first, then invoices to confirm, then invoices received; paid and awaiting-invoice rows stay out", () => {
    const rows = invoicesNeedingAttention([
      invoice({ work_order_id: "paid", work_order_number: "FW-2026-0005", payment_status: "paid" }),
      invoice({ work_order_id: "received", work_order_number: "FW-2026-0004", payment_status: "invoice_received", payment_due_at: "2026-12-20" }),
      invoice({ work_order_id: "uploaded", work_order_number: "FW-2026-0003", payment_status: "invoice_uploaded" }),
      invoice({ work_order_id: "overdue", work_order_number: "FW-2026-0002", payment_status: "overdue", payment_due_at: "2026-12-01" }),
      invoice({ work_order_id: "awaiting", work_order_number: "FW-2026-0001", payment_status: "awaiting_invoice" }),
    ]);
    expect(rows.map((row) => row.work_order_id)).toEqual(["overdue", "uploaded", "received"]);
  });

  it("explains each Finance notice in plain words and links to the right place", () => {
    expect(financeNoticeLine("work_order_completed")).toContain("Approved as Completed");
    expect(financeNoticeLine("work_order_invoice_uploaded")).toContain("Contractor invoice uploaded");
    expect(financeNoticeLine("finance_notice_undeliverable")).toContain("no Finance member");
    expect(financeNoticeHref({ event_type: "work_order_completed", work_order_id: "w1" })).toBe("/work-orders/w1#payment-heading");
    expect(financeNoticeHref({ event_type: "work_order_invoice_uploaded", work_order_id: "w1" })).toBe("/work-orders/w1#payment-heading");
    expect(financeNoticeHref({ event_type: "finance_notice_undeliverable", work_order_id: "w1" })).toBe("/administration/facilities");
    expect(financeNoticeHref({ event_type: "finance_daily_reminder", work_order_id: null })).toBe("/finance/register");
  });

  it("puts Work Orders that still need Finance first, then the newest completed", () => {
    const rows = trackedWorkOrders([
      registerRow({ work_order_id: "paid", work_order_number: "FW-2026-0003", register_status: "paid", completed_at: "2026-12-06T10:00:00Z" }),
      registerRow({ work_order_id: "uploaded", work_order_number: "FW-2026-0002", register_status: "invoice_uploaded", completed_at: "2026-12-05T10:00:00Z" }),
      registerRow({ work_order_id: "closed", work_order_number: "FW-2026-0001", register_status: "no_payment_required", completed_at: "2026-12-07T10:00:00Z" }),
    ]);
    expect(rows.map((row) => row.work_order_id)).toEqual(["uploaded", "closed", "paid"]);
  });

  it("detects a facility with no Finance member", () => {
    expect(financeCoverage([{ role: "technician" }, { role: "supervisor" }])).toEqual({ hasFinance: false, count: 0 });
    expect(financeCoverage([{ role: "technician" }, { role: "finance" }])).toEqual({ hasFinance: true, count: 1 });
  });

  it("the Finance page shows the three questions in one dashboard", () => {
    expect(financePage).toContain("Finance Manager — what needs your attention");
    expect(financePage).toContain("1. Invoices needing attention");
    expect(financePage).toContain("2. Notices you should have received");
    expect(financePage).toContain("3. Work Orders you are tracking");
    expect(financePage).toContain("invoicesNeedingAttention");
  });
});

describe("F2-68 a Finance notice is never thrown away", () => {
  it("the Staff panel warns when there is no Finance member and the footnote names Finance", () => {
    expect(staffPanel).toContain("No Finance member at this facility. Contractor invoices and payment notices cannot reach anyone.");
    expect(staffPanel).toContain("Finance and Facility Administrators belong to a facility");
    expect(staffPanel).toContain("financeMembers.length === 0");
  });

  it("the Work Order warns the facility team when a contractor job is completed and no Finance member exists", () => {
    expect(workOrderPage).toContain("financeCoverageMissing");
    expect(workOrderPage).toContain("No Finance member at this facility. The contractor invoice and payment notices cannot reach anyone.");
  });

  it("the notice text and email rules know the undeliverable event", () => {
    expect(noticeText).toContain("finance_notice_undeliverable");
    expect(noticeText).toContain("a Finance notice could not be delivered because this facility has no Finance member");
    expect(emailRules).toContain('"finance_notice_undeliverable"');
    expect(emailRules).toContain("Finance notice not delivered");
  });

  it("the migration alerts the Super-Administrator instead of discarding the row", () => {
    expect(migration).toContain("finance_notice_undeliverable");
    expect(migration).toContain("on conflict do nothing");
    expect(migration).toContain("original_recipient_id");
    expect(migration).toContain("return null");
  });

  it("the SQL guard test runs in release:verify", () => {
    expect(releaseVerify).toContain("tests/sql/finance_notice_guard_alert.test.sql");
  });
});
