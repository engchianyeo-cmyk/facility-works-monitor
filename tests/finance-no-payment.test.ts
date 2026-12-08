import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NO_PAYMENT_REASON, noPaymentRows, noPaymentStatus } from "@/lib/finance-no-payment";
import { REGISTER_STATUS, registerCsv, type RegisterRow } from "@/lib/finance-register";

const read = (path: string) => readFileSync(path, "utf8");

const disposition = {
  work_order_id: "w1",
  reason_code: "warranty",
  reason: "Compressor is still under the contractor's warranty",
  proposed_by: "p1",
  proposed_at: "2026-12-07T10:00:00.000Z",
  approved_by: "p2",
  approved_at: "2026-12-07T11:00:00.000Z",
  approval_note: "Warranty certificate checked; no payment is due.",
};

const order = {
  id: "w1",
  work_order_number: "FW-2026-0008",
  title: "Chiller trip",
  facility_id: "f2",
  status: "closed",
  in_house_work: false,
  assigned_vendor_id: "v1",
  reviewed_at: "2026-12-07T11:30:00.000Z",
  closed_at: "2026-12-07T11:31:00.000Z",
  facility: { name: "Facility 2" },
  vendor: { name: "ColdFront Refrigeration Engineering Pte Ltd (UAT)" },
};

const people = [
  { id: "p1", display_name: "Hari Nair" },
  { id: "p2", display_name: "Facility 2 Facility Manager" },
];

describe("F2-67 Finance sees approved no-payment evidence", () => {
  it("joins the approved disposition, Work Order and people into one evidence row", () => {
    const [row] = noPaymentRows([disposition], [order], people);
    expect(row).toMatchObject({
      work_order_id: "w1",
      work_order_number: "FW-2026-0008",
      title: "Chiller trip",
      facility_name: "Facility 2",
      work_order_status: "closed",
      in_house_work: false,
      contractor_name: "ColdFront Refrigeration Engineering Pte Ltd (UAT)",
      reason_code: "warranty",
      reason: "Compressor is still under the contractor's warranty",
      proposed_by_name: "Hari Nair",
      approved_by_name: "Facility 2 Facility Manager",
      approval_note: "Warranty certificate checked; no payment is due.",
    });
    expect(noPaymentStatus(row.work_order_status)).toBe("Closed — no payment");
    expect(NO_PAYMENT_REASON.warranty).toBe("Warranty");
  });

  it("does not invent a row when the Work Order is outside the reader's facility", () => {
    expect(noPaymentRows([disposition], [], people)).toEqual([]);
  });

  it("shows the approved evidence in the completed work register and its CSV", () => {
    const [noPayment] = noPaymentRows([disposition], [order], people);
    const row = {
      work_order_number: "FW-2026-0008", title: "Chiller trip", facility_name: "Facility 2", in_house_work: false,
      contractor_name: "ColdFront", approved_by_name: "A", completed_at: null, final_amount: 0, invoice_reference: null,
      invoice_amount: null, invoice_received_at: null, payment_terms_days: null, payment_due_at: null, paid_at: null,
      paid_amount: null, payment_reference: null, register_status: "no_payment_required", no_payment: noPayment,
    } as unknown as RegisterRow;
    const csv = registerCsv([row]);
    expect(csv).toContain("Warranty");
    expect(csv).toContain("Compressor is still under the contractor's warranty");
    expect(csv).toContain("Hari Nair");
    expect(csv).toContain("Facility 2 Facility Manager");
    expect(csv).toContain("Warranty certificate checked; no payment is due.");
    expect(csv).toContain("No payment required — approved");
  });

  it("marks a closed no-payment row without an approved disposition as a money-evidence gap", () => {
    expect(REGISTER_STATUS.closed_no_payment.label).toContain("no payment evidence");
    expect(REGISTER_STATUS.closed_no_payment.financeAction).toBe(true);
  });

  it("puts the evidence section on the Finance page and the evidence column in the register", () => {
    const financePage = read("app/finance/page.tsx");
    expect(financePage).toContain("loadNoPaymentRows(supabase)");
    expect(financePage).toContain("No payment required — approved evidence");
    expect(financePage).toContain("NO_PAYMENT_REASON");
    const registerPage = read("app/finance/register/page.tsx");
    expect(registerPage).toContain("loadNoPaymentRows(supabase)");
    expect(registerPage).toContain("no_payment_required");
    expect(registerPage).toContain("No-payment evidence");
    const loader = read("lib/finance-no-payment-server.ts");
    expect(loader).toContain('from("work_order_financial_dispositions")');
    expect(loader).toContain('.eq("status", "approved")');
    expect(loader).toContain("work_order_people_directory");
    const guide = read("lib/help/guide-content.ts");
    expect(guide).toContain("No payment required — approved evidence");
    expect(guide).toContain("Where do I see Work Orders that needed no payment?");
    expect(read("docs/assistant/FMWorks_Knowledge_Pack.md")).toContain("No payment required — approved evidence");
  });
});
