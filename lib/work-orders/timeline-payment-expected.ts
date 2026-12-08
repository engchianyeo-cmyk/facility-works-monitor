/**
 * Whether the Workflow timeline should show a contractor payment step.
 *
 * UAT 7 Dec 2026 (F2-66): at "completed" (waiting for Approve as Completed) no
 * contractor_payment_assessments row exists yet — it is created by the review when
 * a contractor amount is approved. Treating that missing row as "no contractor
 * payment" made a quoted S$900 contractor job show "Approve No payment required"
 * and "Close (paid, or no payment due)" before the review had even happened.
 *
 * Before the review, a contractor job is still expected to be paid. After the
 * review, the payment assessment decides: if it exists, show the invoice step;
 * if it does not, the No payment required path is correct. In-house work never
 * has a contractor payment.
 */
const AFTER_REVIEW_STATUSES = new Set(["reviewed", "closed"]);

export function contractorPaymentExpected(input: {
  status: string;
  inHouse: boolean;
  paymentExists: boolean;
  paymentLookupFailed?: boolean;
}): boolean {
  if (input.inHouse) return false;
  // A failed lookup must not turn a real contractor job into "No payment required".
  if (input.paymentLookupFailed) return true;
  return input.paymentExists || !AFTER_REVIEW_STATUSES.has(input.status);
}
