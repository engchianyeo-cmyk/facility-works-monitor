/**
 * UAT 5 Nov 2026 (D-34): the Workflow timeline says who is responsible for each step, highlights the next one
 * and links to the section of the page where it is done, so anyone looking at it knows whose turn it is.
 */
export type TimelineStepKey =
  | "created" | "endorse-submission" | "submitted" | "approved" | "started" | "finished"
  | "completed" | "endorse-review" | "reviewed" | "invoiced" | "closed" | "cancelled";

export type ResponsibilityContext = {
  technician1Name: string | null;
  technician1Id: string | null;
  /** D-49 (10 Nov 2026): the named Checking Technician, if any. When named, only they are responsible for the endorsement. */
  technician2Name?: string | null;
  technician2Id?: string | null;
  approverName: string | null;
  endorserName: { submission: string | null; review: string | null };
  inHouse: boolean;
  invoiceUploaded: boolean;
  /** UAT 9 Nov 2026: who created the Draft. While no Technician is assigned, the Draft steps are theirs. */
  preparer?: { id: string | null; name: string | null };
  /** UAT 9 Nov 2026: false when no contractor payment exists (no contractor quotation was approved). Absent = true. */
  contractorPayable?: boolean;
  /** F2-73 (8 Dec 2026): the after-the-fact quotation is still a Draft, or submitted and waiting for approval. */
  quotationDraft?: boolean;
  quotationAwaitingApproval?: boolean;
  /** The "No payment required" decision on a Work Order without a contractor payment. */
  noPayment?: { status: string | null; proposedBy: string | null };
  viewer: { id: string; role: string };
};

export type Responsibility = {
  role: "Lead Technician" | "Checking Technician" | "Approver" | "Finance" | "System" | "Raised by";
  who: string;
  action: string;
  href: string;
  section: string;
  viewerIsResponsible: boolean;
};

/** F2-62 (owner, 7 Dec 2026): both people are appointed, so say by name who acts next. */
export type AppointedTechniciansNext = { lead: string; checker: string; action: string; turn: "approval" | "review" };

export function appointedTechniciansNext(status: string, lead?: string | null, checker?: string | null): AppointedTechniciansNext | null {
  const leadName = lead?.trim();
  const checkerName = checker?.trim();
  if (!leadName || !checkerName) return null;
  if (status === "draft") return { lead: leadName, checker: checkerName, action: "finishes the Draft and presses Submit for approval", turn: "approval" };
  if (status === "approved" || status === "assigned") return { lead: leadName, checker: checkerName, action: "starts the work", turn: "review" };
  if (status === "in_progress") return { lead: leadName, checker: checkerName, action: "finishes the work and presses Submit Physical Completion", turn: "review" };
  return null;
}

const APPROVERS = ["approver", "supervisor", "facility_manager", "administrator"];

export function responsibilityFor(key: TimelineStepKey, ctx: ResponsibilityContext): Responsibility {
  const t1 = ctx.technician1Name ?? "the assigned Technician";
  const isT1 = Boolean(ctx.technician1Id) && ctx.viewer.id === ctx.technician1Id;
  const isT2 = ctx.viewer.role === "technician" && !isT1 && (!ctx.technician2Id || ctx.viewer.id === ctx.technician2Id);
  const isApprover = APPROVERS.includes(ctx.viewer.role) && !isT1;
  const tech1 = (action: string, href: string, section: string): Responsibility => ({ role: "Lead Technician", who: t1, action, href, section, viewerIsResponsible: isT1 });
  // UAT 9 Nov 2026: a Draft with no Technician yet belongs to whoever created it (e.g. a Supervisor), who must assign the
  // field-witness Technician and finish it; they get the red box and link.
  const draftStep = (action: string, href: string, section: string): Responsibility => {
    if (ctx.technician1Id || !ctx.preparer?.id) return tech1(action, href, section);
    // Owner, 5 Dec 2026 (F2-33): the person who raised it is not the Lead Technician; say "Raised by", not a technician role.
    return { role: "Raised by", who: `${ctx.preparer.name ?? "the person who created the Draft"} (no Technician assigned yet)`, action, href, section,
      viewerIsResponsible: ctx.viewer.id === ctx.preparer.id };
  };
  const tech2 = (stage: "submission" | "review", action: string): Responsibility => ({
    role: "Checking Technician", who: ctx.endorserName[stage] ?? ctx.technician2Name ?? "any other Technician of this facility", action,
    href: "#technician-endorsement", section: "Second Technician endorsement", viewerIsResponsible: isT2,
  });
  // UAT 9 Nov 2026: whoever raised the Work Order may not approve it (the Administrator excepted, with a reason).
  const independentApprover = isApprover && (ctx.viewer.role === "administrator" || !ctx.preparer?.id || ctx.viewer.id !== ctx.preparer.id);
  const approver = (action: string): Responsibility => ({
    role: "Approver", who: ctx.approverName ?? "an approver who did not raise it", action, href: "#execution-title", section: "Work Order actions", viewerIsResponsible: independentApprover,
  });
  // UAT 9 Nov 2026: no contractor was approved, so there is no invoice to upload. The Work Order closes once someone
  // proposes "No payment required" and a different approver approves it.
  const noPaymentStep = (): Responsibility => {
    const status = ctx.noPayment?.status ?? null;
    if (status === "approved") return { role: "System", who: "closes automatically", action: "close now that No payment required is approved", href: "#payment-heading", section: "Contractor Invoice and Payment", viewerIsResponsible: false };
    if (status === "proposed") return { role: "Approver", who: ctx.approverName ?? "an Approver who did not propose it", action: "approve No payment required (no contractor was paid on this Work Order)", href: "#payment-heading", section: "Contractor Invoice and Payment", viewerIsResponsible: isApprover && ctx.viewer.id !== ctx.noPayment?.proposedBy };
    return { role: "Lead Technician", who: t1, action: "propose No payment required — no contractor was approved, so there is no invoice", href: "#payment-heading", section: "Contractor Invoice and Payment",
      viewerIsResponsible: isT1 || ["supervisor", "facility_manager", "administrator"].includes(ctx.viewer.role) };
  };
  switch (key) {
    case "created": return draftStep("prepare the Draft", "#next-steps", "Next steps before you submit");
    case "endorse-submission": return tech2("submission", "check the Draft and endorse it");
    case "submitted": return draftStep("submit the Work Order for approval", "#execution-title", "Technician execution");
    case "approved": return approver("approve the Work Order");
    case "started": return tech1("start the work", "#execution-title", "Technician execution");
    case "finished": return tech1("record when the work started and ended", "#actual-work-times", "Actual work times");
    case "completed": return tech1("submit Physical Completion", "#execution-title", "Technician execution");
    case "endorse-review": return tech2("review", "check the work and final cost, then endorse");
    case "reviewed":
      // F2-73 (owner, 8 Dec 2026): an emergency job's quotation follows the work. Until the Lead Technician submits
      // it, the Approver cannot approve as Completed, so the timeline names the Lead Technician, not the Approver.
      if (ctx.quotationDraft) return tech1("submit the after-the-fact quotation for approval (Submit for Approval in the Proposal / Quotation box)", "#proposal-heading", "Proposal / Quotation");
      if (ctx.quotationAwaitingApproval) return approver("approve the quotation (Independent Approval), then approve the work as Completed");
      return approver("review the work and approve it as Completed");
    case "invoiced":
      if (!ctx.inHouse && ctx.contractorPayable === false) return noPaymentStep();
      return tech1("upload the contractor invoice", "#payment-heading", "Contractor Invoice and Payment");
    case "closed":
      if (!ctx.inHouse && ctx.contractorPayable === false) return noPaymentStep();
      if (ctx.inHouse) return { role: "System", who: "closes automatically", action: "close when approved as Completed (in-house, no payment)", href: "#execution-title", section: "Work Order actions", viewerIsResponsible: false };
      if (!ctx.invoiceUploaded) return tech1("upload the contractor invoice", "#payment-heading", "Contractor Invoice and Payment");
      return { role: "Finance", who: "Finance", action: "confirm the invoice was received and record the payment", href: "#payment-heading", section: "Contractor Invoice and Payment", viewerIsResponsible: ctx.viewer.role === "finance" };
    default: return { role: "System", who: "—", action: "", href: "#", section: "", viewerIsResponsible: false };
  }
}

/** The first step not yet done, unless the Work Order is finished. */
export function nextStepKey(steps: Array<{ key: string; at: string | null }>, status: string): string | null {
  if (["closed", "cancelled"].includes(status)) return null;
  const live = steps.filter((step) => step.key !== "cancelled");
  return live.find((step, index) => !step.at && !stepPassedOver(live, index, status) && !stepCoveredByReview(live, index, status))?.key ?? null;
}

/**
 * F2-72 (owner, 8 Dec 2026): emergency work is done before its quotation is approved, so on a job that is already
 * physically completed the empty "Approve" step is not a separate action for the Approver. The quotation is
 * approved at the review, after the Checking Technician endorses. The timeline must point at the Checking
 * Technician first, not tell the Approver to approve a step she cannot do yet.
 */
export function stepCoveredByReview(steps: Array<{ key: string; at: string | null }>, index: number, status: string): boolean {
  const step = steps[index];
  if (!step || step.at || step.key !== "approved") return false;
  if (!["completed", "reviewed", "closed"].includes(status)) return false;
  const completedIndex = steps.findIndex((item) => item.key === "completed");
  return completedIndex >= 0 && index < completedIndex;
}

/**
 * UAT 10 Nov 2026: once the Approver has approved the work as Completed, earlier steps that were never recorded
 * (e.g. actual work times on records approved before the times became required) can no longer be done, so they
 * are shown as "Not recorded" and are never pointed to as the next step.
 */
export function stepPassedOver(steps: Array<{ key: string; at: string | null }>, index: number, status: string): boolean {
  if (steps[index]?.at || !["reviewed", "closed"].includes(status)) return false;
  const reviewedIndex = steps.findIndex((step) => step.key === "reviewed");
  return reviewedIndex >= 0 && index < reviewedIndex;
}

/**
 * F2-76 (owner, 8 Dec 2026): the Checking Technician endorsed at 7:28 pm, then the Lead Technician submitted the
 * after-the-fact quotation; the database says a fresh endorsement is due because it must cover the current final
 * cost. The old endorsement row must not make the timeline say "Done", or the Checking Technician is told to wait
 * for the Approver while the whole job waits for him. When the database says the endorsement is due, the step is
 * pending again and he is the next person named.
 */
export function withReviewEndorsementDue<T extends { key: string; at: string | null }>(steps: T[], reviewEndorsementDue: boolean): T[] {
  if (!reviewEndorsementDue) return steps;
  return steps.map((step) => (step.key === "endorse-review" ? { ...step, at: null } : step));
}
