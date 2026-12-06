# FMWorks Release-1 Defect Register

Severity scale: **Critical** permits material unauthorized access/loss or invalid financial closure; **High** blocks a required lifecycle or permits a materially incorrect controlled outcome; **Medium** weakens governance, operability, evidence, or verification; **Low** is localized clarity/maintainability risk.

## R1-001 — Physical completion requires final cost approval and final invoice

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified for WP-2A.** Migration `20260924040748_release_1_lifecycle_financial_reconciliation.sql` replaces the physical-completion wrapper without final-cost or invoice gates. The UI requires the physical work statement, cumulative labour, confirmed execution-cost ledger, and After evidence only. The rollback-only Preview SQL regression proved that the assigned Technician can submit physical completion with no final-cost record or invoice. TypeScript, ESLint, Vitest, build, and the targeted Preview database test pass.
- **Affected:** `app/work-orders/[id]/page.tsx:184`; `components/work-orders/release-one-workspace.tsx:60`; `supabase/migrations/20260921122902_evidence_final_cost_completion_controls.sql:125`; `public.submit_physical_completion(uuid,jsonb)`
- **Expected:** Assigned Technician may submit physical completion when work statement, labour/effort, After evidence, assignment, facility membership, and operational status are valid. Financial documents and payment proceed independently afterward.
- **Actual:** UI removes completion actions until final cost is confirmed/variance-approved and a final invoice exists. PostgreSQL returns `FINAL_COST_REQUIRED` or `FINAL_INVOICE_REQUIRED` before invoking the physical completion core.
- **Evidence:** Page lines 188–191 add both financial checks to `completionMissing`; migration lines 130–132 enforce both checks. `tests/release-one-integrated-lifecycle.test.ts` asserts `FINAL_INVOICE_REQUIRED`, encoding the defect.
- **Proposed fix:** Add a new migration replacing the wrapper with physical-only readiness. Remove financial conditions from UI action filtering. Add separate financial-document and closure readiness RPCs/presentation.
- **Verification:** SQL and browser tests complete an eligible Work Order without final cost/invoice; verify `completed_at` is immutable when invoice arrives later; prove incomplete work/evidence still blocks completion.

## R1-002 — No commercial path for work at or above S$1,000

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified.** Migrations `20260924044237_release_1_three_quotation_control.sql`, `20260924044902_correct_three_quotation_greatest.sql`, and `20260924045239_preserve_three_quotation_estimate.sql` implement collection of authentic quotations from distinct Procurement-qualified, Facility-confirmed contractors, preserve the governed estimate against threshold downgrade during both preparation and later draft edits, require an explicit Technician selection rationale, and block independent approval until the configured count is met. The UI supports adding competing quotations, comparison/recommendation, and independent approval of the explicitly recommended quotation rather than the latest-created row. The rollback-only PostgreSQL 17.6 Preview regression proves one and two quotations cannot bypass the rule, draft editing cannot lower the governed S$1,000 threshold, three distinct quotations make selection ready, and independent approval succeeds for the selected quotation while retaining threshold history. TypeScript, ESLint, all 685 Vitest tests, and the production build pass.
- **Affected:** `supabase/migrations/20260918083838_release_1_uat_markup_financial_controls.sql:23`; `supabase/migrations/20260919064024_release_1_proposal_payment_workflow.sql:129`; `public.submit_work_order_proposal`; Release-1 workspace quotation UI
- **Expected:** Below S$1,000 follows the agreed single-quotation rule; work at/above S$1,000 follows the configured higher-control quotation/approval rule.
- **Actual:** Only `SGD_BELOW_1000_ONE_QUOTE` is seeded. Proposal submission rejects every amount `>= 1000` and every rule whose minimum quotation count is not one.
- **Evidence:** Migration line 142 returns `APPROVAL_NOT_READY` for `q.total_amount>=1000`; no complementary working rule/flow was found.
- **Proposed fix:** Define non-overlapping effective approval bands, required quotation count, authority, and supporting-document requirements; implement multiple independent quotation capture/selection and approval.
- **Verification:** Boundary tests for S$999.99, S$1,000.00, and higher bands; prove insufficient quotations fail and compliant multi-quote selection succeeds with immutable history.

## R1-003 — Emergency “fix first, costing later” has no governed exception

- **Severity:** High
- **Affected:** Release-1 commercial migrations; `work_orders.emergency_work`; proposal/final-cost/completion RPCs; Release-1 workspace
- **Expected:** Authorized emergency work can proceed and physically complete before normal quotation/invoice timing, with a recorded exception, reason, approver, evidence, and retrospective regularisation deadline.
- **Actual:** Emergency status changes rate selection only. The standard quotation threshold and pre-completion final-cost/invoice gates still apply; no persisted exception approval exists.
- **Evidence:** `emergency_work` is used to choose emergency unit rates, while searches found no quotation-waiver/emergency-exception workflow. The documented chain in `docs/WP-WO-009-COMPLETED-WORK-CONTRACTOR-CONTROLS.md` says costing follows physical work.
- **Proposed fix:** Add a governed commercial exception entity/RPC with type, scope, reason, authorizer, timestamp, required follow-up, and closure blocking until regularised.
- **Verification:** Emergency scenario proceeds without pre-work quotation/invoice, completes physically, remains financially outstanding, then regularises with full audit and separation of duties.

## R1-004 — No first-class no-payment-required disposition

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified for WP-2A.** The migration adds an audited `work_order_financial_dispositions` record, bounded reason taxonomy, proposal/independent-approval RPCs, self-approval denial, mutual exclusion with an active payment process, API operations, and UI controls. The rollback-only Preview SQL regression proved that a Technician may propose but not approve the disposition, an independent Approver may approve it, and closure then succeeds without a fabricated payment.
- **Affected:** `contractor_payment_assessments`; Release-1 payment RPCs/UI; closure transition
- **Expected:** In-house, warranty, goodwill, zero-cost, or otherwise non-payable work can be independently classified `no_payment_required` with reason and evidence, then close without a fictitious payment.
- **Actual:** Payment states are draft, awaiting approval, approved for payment, paid, and returned. No no-payment state, decision record, or UI exists.
- **Evidence:** Repository search found no Release-1 no-payment branch; payment status constraint in the proposal/payment migration omits it.
- **Proposed fix:** Add an independently approved financial-disposition record/state, bounded reason taxonomy, note/evidence, approver, and audit event. Do not overload `paid_amount=0`.
- **Verification:** Zero-cost and warranty cases close only after independent no-payment approval; self-approval and missing-reason attempts fail.

## R1-005 — Work Order can close while payment remains unresolved

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified for WP-2A.** `work_order_closure_readiness` and the outer `transition_work_order` wrapper require either a fully reconciled recorded payment or independently approved no-payment disposition before `reviewed → closed`. The detail UI removes Close when readiness is false, and the API maps the database denial to HTTP 409. Preview SQL tests proved unresolved payment is blocked and both reconciled-payment and independently approved no-payment paths become closure-ready.
- **Affected:** `supabase/migrations/0013_core_work_order_engine.sql:592`; later `transition_work_order` wrappers; `lib/work-orders/workflow.ts:15`; close UI action
- **Expected:** Closure requires verified physical completion plus a resolved financial disposition: payment recorded/reconciled or independently approved no-payment-required.
- **Actual:** The canonical transition permits `reviewed → closed` without querying payment assessment or financial disposition.
- **Evidence:** Migration lines 597–605 gate close only on `previous.status='reviewed'`; the client workflow mirrors that rule.
- **Proposed fix:** Add database-owned closure readiness and make close call it atomically. Surface missing payment/no-payment requirements in UI.
- **Verification:** Reviewed/unpaid Work Order cannot close; paid and approved no-payment cases close; audit records the disposition used.

## R1-006 — Completion authority and user guidance conflict

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified for the corrected WP-2A authority paths.** UI guidance states that the assigned Technician submits physical completion and an independently authorized verifier performs verification. The Preview SQL regression exercised Technician physical completion, Technician financial-approval denial, independent Approver authorization, and distinct Administrator Finance recording. Existing role-matrix tests and all application gates also pass.
- **Affected:** `components/work-orders/work-order-actions.tsx:404`; `app/work-orders/[id]/page.tsx:273`; `supabase/migrations/0037_governed_work_order_lifecycle.sql:356`; `0038_governed_technician_actual_costs.sql:125`
- **Expected:** UI wording, visible controls, permission helpers, and RPC authority identify the same accountable actor.
- **Actual:** UI tells the Technician that an Administrator must mark the Work Order Completed and treats Administrator as formal completion authority, while the governed RPC rejects every non-Technician and requires the assigned Technician.
- **Evidence:** UI copy at line 404 and RPC role check at migration line 363/132.
- **Proposed fix:** Confirm the agreed role model, then align UI and RPCs. Recommended: Technician submits physical completion; independent approver/facility manager verifies; Administrator is override-only with reason.
- **Verification:** Role matrix browser/SQL tests prove only the chosen actor can submit, verifier cannot self-verify, and override use is explicit and audited.

## R1-007 — Actual-cost sources can diverge

- **Severity:** High
- **Implementation status (2026-09-24):** **Verified for WP-2A.** Actual expenditure is derived server-side from `work_order_cost_lines` entries in the `actual` phase and snapshotted in `work_order_final_cost_submissions`; labour is copied from physical completion; final contractor charge and approved quotation remain distinct. The rollback-only Preview SQL regression proved WO-TEST-012 retains quotation S$650, derives actual and payment proposal S$620, rejects a S$650 payment against the S$620 approved proposal, and accepts S$620.
- **Affected:** `work_orders.actual_labour_hours`; `work_order_cost_lines`; `work_order_final_cost_submissions`; `contractor_payment_assessments`; `save_work_order_final_cost`; `submit_physical_completion`
- **Expected:** A single governed reconciliation determines authoritative actual expenditure and labour, with immutable snapshots used by variance and payment.
- **Actual:** Similar labour/cost values are independently entered across Work Order completion payloads, cost lines, final-cost submissions, and payment assessments. No database constraint proves they reconcile.
- **Evidence:** The Release-1 workspace separately renders actual cost lines and final-cost values; the final-cost table stores its own labour and confirmed cost while completion writes Work Order labour.
- **Proposed fix:** Define authoritative cost ledger/snapshot semantics; derive totals server-side; store adjustment/reconciliation entries rather than duplicate free inputs.
- **Verification:** Attempts to submit mismatched totals fail or create a governed variance; payment proposal reads the approved immutable snapshot.

## R1-008 — Full release verification omits current lifecycle/commercial migrations

- **Severity:** High
- **Implementation status (2026-09-28):** **Resolved in the reconciliation candidate; non-Production runtime replay remains a UAT gate.** `scripts/release-verify.mjs` now consumes the canonical non-Production manifest, which covers every tracked migration from the controlled pre-`0012` bootstrap through `20260928000000_release1_governance_reconciliation.sql`. A manifest-completeness regression fails if a migration is omitted. No protected or Production database was used as a substitute for the unavailable local container runtime.
- **Additional evidence (2026-09-24):** The committed WP-2A migration was applied transactionally to authorized Preview project `pvajuywwwpjlikqjnvgv`, recorded in its migration ledger, and behaviorally tested with `tests/sql/20260924040748_release_1_lifecycle_financial_reconciliation.test.sql`. That targeted evidence verifies WP-2A but does not cure the incomplete clean-install release gate or its historical migration-ledger drift.
- **Affected:** `scripts/release-verify.mjs`; `supabase/bootstrap/fresh-install-manifest.txt`; `tests/sql/`; all Release-1 migrations through the reconciliation migration
- **Expected:** The isolated release gate applies the exact complete migration sequence and behaviorally tests current Release-1 RPCs, ACLs, RLS, and rollback safety.
- **Actual:** Corrected: the script reads the complete explicit manifest rather than constructing a sequence that ends at `0027`.
- **Evidence:** `release-one-verification-manifest.test.ts` compares the manifest with every tracked migration from `0012` onward and requires the reconciliation migration to be last.
- **Proposed fix:** Completed in code. Run the disposable Postgres replay and authenticated browser suite in an approved non-Production environment before release acceptance.
- **Verification:** Clean disposable database reaches latest schema; positive/negative role cases pass; function ACL/search-path and RLS enumeration pass; drift/missing migration fails the gate.

## R1-009 — Browser acceptance cannot run standalone and was not completed

- **Severity:** Medium
- **Implementation status (2026-09-24):** **Open.** Candidate commit `26ff450` deployed successfully and its health endpoint and rendered login response pass through Vercel-authenticated CLI access. A normal background browser session reached Vercel's deployment-protection login wall before FMWorks, so authenticated Preview lifecycle UAT is not marked complete.
- **Affected:** `playwright.config.ts`; `tests/e2e/pilot-helpers.ts`; `scripts/release-verify.mjs`
- **Expected:** Documented command provisions isolated synthetic identities and runs browser acceptance without remote data.
- **Actual:** `npm run test:e2e` fails collection when gate-only `E2E_ADMIN_EMAIL` variables are absent. The wrapper process remained alive after collection failure and required termination.
- **Evidence:** Local run reported `E2E_ADMIN_EMAIL must be supplied by the isolated release gate.`
- **Proposed fix:** Make the public command invoke a safe isolated setup or fail immediately with a precise instruction; ensure the web server tears down on collection error.
- **Verification:** One documented command provisions disposable data, runs all Playwright projects, exits deterministically, and leaves no server/container behind.

## R1-010 — Legacy public-table security change is untracked and outside the gate

- **Severity:** High
- **Affected:** untracked `supabase/migrations/0011_secure_legacy_public_tables.sql`; `technicians`; `work_order_number_counters`; `next_work_order_number`; migration manifest
- **Expected:** Security changes are reviewed, tracked, ordered, and verified before any environment application.
- **Actual:** A migration securing legacy tables/counter function exists only as an untracked working-tree artifact, while tracked history advances from `0010` to `0012`. Its provenance/application status is undetermined.
- **Evidence:** Git status shows the migration untracked; its content enables RLS/revokes access and changes `next_work_order_number` to `SECURITY DEFINER`.
- **Proposed fix:** Determine provenance and target state, compare against actual isolated schema, review function privileges/search path, then adopt under an approved non-conflicting migration plan. Do not execute the current artifact implicitly.
- **Verification:** Clean migration manifest applies once; RLS/ACL tests prove anon denial and least-privilege authenticated behavior; no duplicate version ambiguity exists.

## R1-011 — Contractor and rate administration lacks transactional domain audit

- **Severity:** Medium
- **Affected:** `app/api/admin/contractors/route.ts`; `vendors`; `contractor_rate_items`; administrative audit views
- **Expected:** Contractor qualification, emergency capability, rates, effective dates, and payment terms change through authorized RPCs that atomically write attributable audit events.
- **Actual:** The route uses the service-role client to insert directly into tables. Successful changes do not create domain activity/audit rows.
- **Evidence:** Route lines 15–30 and 35 onward call `admin.from(...).insert(...)`; no audit RPC or activity insert accompanies them.
- **Proposed fix:** Replace direct service-role writes with administrator-only transactional RPCs, validation, effective-date overlap controls, and audit events.
- **Verification:** Every create/update/deactivate/rate revision yields one attributable audit record; unauthorized callers and overlapping invalid rates fail.

## R1-012 — Release-1 operational email delivery is not configured or verified

- **Severity:** Medium
- **Affected:** `lib/notifications/provider.ts`; assignment/payment notification flows; Auth invitation environment/runbook
- **Expected:** Approved email delivery for assignments, approvals, payment events, and account invitations has observable delivery/failure records, or Release 1 explicitly accepts a documented `NOT_CONFIGURED` limitation.
- **Actual:** The application provider is a no-op and exposes SMS/WhatsApp emergency methods plus assignment `NOT_CONFIGURED`; no application email channel/provider exists. Auth invitation email depends on external Supabase configuration not verified by repository tests.
- **Evidence:** `getNotificationProvider()` always returns `NoopNotificationProvider`; email is described in docs as an extension channel.
- **Proposed fix:** Decide Release-1 email scope. If required, implement a server-only provider, outbox worker/idempotency, safe diagnostics, templates, and delivery UAT. Otherwise document and approve the limitation.
- **Verification:** Synthetic recipient receives approved test email with outbox correlation, retry/idempotency, safe failure behavior, and no secret/PII leakage in logs.

## R1-013 — Product documentation contradicts the implemented Release-1 scope

- **Severity:** Medium
- **Implementation status (2026-09-24):** **Verified.** `PRD.md`, `COMMERCIAL.md`, `TASKS.md`, and `WORKFLOW.md` now define Release-1 operational commercial control while preserving the boundary that FMWorks is not an accounting ledger. The documents explicitly separate physical completion, verification, documentary completion, actual-cost reconciliation, payment, no-payment disposition, and closure, and record the below/at-or-above S$1,000 quotation rules. `tests/release-one-governance-docs.test.ts` passes.
- **Affected:** `docs/PRD.md`; `docs/TASKS.md`; `docs/COMMERCIAL.md`; Release-1 work-package documents and migrations
- **Expected:** The controlling PRD/data model/workflow state whether commercial billing/payment is in Release 1 and define its acceptance criteria.
- **Actual:** Core documents call commercial billing/inventory “planned” or out of scope, while dated migrations/UI implement quotation, final account, approval, payment, and closure-related behavior.
- **Evidence:** PRD out-of-scope section and TASKS “Inventory and commercial — planned” conflict with Release-1 migrations and workspace.
- **Proposed fix:** Approve one Release-1 specification covering physical, documentary, commercial, payment, exception, and closure state machines before implementation changes.
- **Verification:** Requirements traceability maps every approved rule to UI, RPC, schema, tests, and UAT with no contradictory scope labels.

## R1-014 — Build success can conceal skipped type/lint validation

- **Severity:** Low
- **Implementation status (2026-09-24):** **Verified.** `.github/workflows/ci.yml` runs TypeScript, ESLint, Vitest, and the Next.js production build as four explicit commands. The governance regression asserts all four remain present, and the checks pass locally.
- **Affected:** Next.js build configuration/output; CI/release interpretation
- **Expected:** Release reporting distinguishes compilation from type/lint quality gates.
- **Actual:** `next build` reports “Skipping validation of types” and “Skipping linting.” This audit ran both separately and they passed, but build alone does not prove them.
- **Evidence:** Build output from 24 September 2026.
- **Proposed fix:** Keep separate mandatory CI jobs and prevent release evidence from labeling build as covering type/lint.
- **Verification:** CI fails independently on injected type and lint violations even when Next compilation would otherwise succeed.

# Facility 2 UAT (Release 3) — 1–2 December 2026

Owner, 2 Dec 2026: "These misadventures continued to happen again when we had a good round of rectification work done
for Facility One. I would like to confirm that these mistakes are captured and made good in the future before the app
becomes live." Each defect has a guard that runs in `npm run release:verify`; if a guard fails, the same mistake is coming
back. Guards: `tests/facility2-uat-regressions.test.ts` (app and Ollie), `tests/sql/technician_does_the_work.test.sql` (M48),
`tests/sql/checking_partner.test.sql` (M49), `tests/sql/job_checklists.test.sql` (M44).

| # | What went wrong | Why | Fix | Guard | Status |
|---|---|---|---|---|---|
| F2-01 | The Facility Manager became a job's Lead Technician by pressing Accept; the Duty Technician could not add photos, the checklist or the location | Since 21 Oct (f9bef5e) managers could do field work; Facility One jobs were raised by Technicians so it never showed, but Facility 2 planned jobs arrive unassigned. A SQL test even required managers to do field work | M44 hides Accept from managers on unassigned jobs; M48 lets a Technician of the facility take over a job held by a non-Technician | SQL M48; regression F2-01/02 | Live (M48, 0218327) |
| F2-02 | "Take over this job" did not appear for the Technician | The page read the holder's role from other people's profiles, which a Technician may not read | Role read from the facility's staff list | Regression F2-01/02 | Live (M48b, 234ce3c) |
| F2-03 | Planned maintenance jobs arrived with no Technician | Only a task's named Technician was used | M48: else the Technician rostered for the due date | SQL M48 | Live (M48) |
| F2-04 | The transformer checklist was for oil-filled units; TX-01/02 are cast resin | Checklist written without checking the equipment register | Cast-resin checklist (27 items) replaces it | Data script; go-live check G-4 | Script ready, **not yet run on Preview** |
| F2-05 | Checklist items had no Normal range | Ranges left to the O&M manual | Every item has a range or "Normal: …" | Data script | Script ready, not yet run |
| F2-06 | Readings typed but not saved; nobody knew OK / Not OK is the save; "19 items not yet recorded" could not be found | No explicit save cue; red box had no links | "Not saved yet", "Not yet recorded" tags, "Go to the next item", links from the red box | Regression F2-06 | In the M49 commit |
| F2-07 | The location could not be marked on PB-101: the marking area opened on the Site Plan; "Open Drawing" only views | First drawing used by default; plan chooser above the buttons was missed | Opens on the job's floor plan; "Mark the location on this plan" on each card | Regression F2-07/08 | In the M49 commit |
| F2-08 | The layout did not show the work location | Only the Facility Administrator's room pin is drawn there; Facility 2 rooms have no pins | The saved ★ is shown on the layout and its card | Regression F2-07/08; go-live G-5 (place room pins) | In the M49 commit |
| F2-09 | Ollie could not answer the team's questions (which drawing, checklist, take over, saving, upload, approving, Checking Technician) | Ollie's answers were not updated with each change, and he matched exact words only | New answers; walk-through for approvers; synonyms, word endings and typing slips understood | Regression F2-09/12 and "Ollie understands the team's own words" | In the M49 commit |
| F2-10 | Nobody knew who the Checking Technician was, also after a handover | Named by hand only, often not at all | M49: the Lead Technician's roster partner is named automatically and both are told | SQL M49; regression F2-03/10 | In the M49 commit (migration) |
| F2-11 | The page said "Start the work" after the work was submitted; "any other Technician" instead of a name | Generic waiting text | Text follows the stage; names shown | Regression F2-03/10 | In the M49 commit |
| F2-12 | No guidance for the Supervisor on approving | Walk-through had generic steps for managers | Approver steps for each stage | Regression F2-09/12 | In the M49 commit |
| F2-13 | The switch room report could not be uploaded | It was a Word file (PDF only), and the job was then held by the FM; later Evidence is locked after submission without saying why | "Save it as PDF first"; locked Evidence explains withdraw / correction | Regression F2-13 | In the M49 commit |
| F2-14 | Testers saw an old version (no Ollie, sample layout, Staffing menu) | The project's Production address shows main, not the UAT branch | Use the branch link and check the footer Build | Go-live G-1 | Process |
| F2-15 | Ollie read aloud with no way to stop | No stop control | Red Stop button | Existing tests | Live (M43) |
| F2-16 | The Facility Manager saw Facility One's Technicians | Team list not limited to the viewer's facilities | Scoped to own facilities | Existing tests | Live (M47) |
| F2-17 | A planned job's title did not say how often or for which equipment ("Run pump 30 min; …") | The task text was used as the title | Titles read "Weekly · Sprinkler pump — electric duty (F2-FP-01) · …"; open jobs retitled | SQL M50; regression F2-17 | M50, to apply |
| F2-18 | Checklist readings without a Normal range (fire pump pressures, generator load, UPS float, Daily round compressor current …) — asked for more than once | Ranges left to "as last time" or the nameplate; nothing stopped a reading being saved without one | Every reading given a range; M51 refuses a job checklist or Daily round reading without one; the data scripts are checked | SQL M51; regression F2-18 | M51 applied; ranges script applied 3 Dec (0 readings without a range); job checklists script to apply |
| F2-19 | FW-2026-0012 stayed with Ahmad Rahim (night shift) while Chandra Kumar was the duty Technician; the tag said "not on this shift (specially appointed)"; no Checking Technician | Take over only allowed from a manager; handover only moved started jobs; the Checking Technician was only set on assignment after M49 | The duty Technician can take over a job not yet started from an off-duty Technician; the shift handover moves such jobs; the Checking Technician is filled whenever empty; the tag says when the Lead is next on duty | SQL M52 duty_takeover; regression F2-19 | M52 applied 3 Dec (00bc1ec); confirm in UAT |
| F2-20 | In-house pump test: no way to say "no pricing, in-house test"; the Actual Cost box offered the contractor quotation table | The cost editor was the same for contractor and in-house work | In-house: "no cost, in-house work" confirmation in one press; parts table only on request; clear confirmed message | regression F2-20 | App, released 3 Dec (2b3e579); confirm in UAT |
| F2-21 | Ollie gave the Checking Technician (David Lim) the same guidance as everyone; header named Ahmad as Lead "on duty now" after the job moved to Chandra; status "Ready for Administrator Completion" before Physical Completion | Ollie knew only the role, not the person's part on the job; handovers did not update the stored name; old status wording | Ollie told the viewer's part (Lead, Checking Technician, approver, none) with stage advice and a checker walk-through to Endorse as authentic; name from the Technician record and M53; status renamed | SQL M53 lead_name_follows; regression F2-21 | M53 applied 3 Dec (2b3e579); confirm in UAT |
| F2-22 | Checking Technician (David) walked through 5 generic steps, none about endorsing; Assignment details said "any other Technician" | The walk-through dropped steps whose box was not yet on the page (endorsement box appears only when due); job not yet submitted | Steps fall back to highlighting the timeline; endorsement box shown early with "Nothing to endorse yet"; named checker shown | regression F2-22 | App, to release |
| F2-23 | Ollie on the Home page showed no Work Order walk-through, taken for a regression | The walk-through is only offered on a Work Order page, and nothing said so elsewhere | Other pages say where the walk-through is (open the Work Order, press Help) | regression F2-23 | App, to release |
| F2-24 | A duplicate was taken for the job report: no people or times; it carried the old internal notes | No one-page report of a finished job; duplicate copied internal notes | Job Completion Report for management (people incl. Supervisor on duty, times, readings, evidence, sign-offs, cost, follow-up, history; print / PDF); M54 duplicate leaves internal notes | SQL M54 duplicate_without_notes; regression F2-24 | M54 and app, to release |
| F2-25 | Finance was not emailed when FW-2026-0012 was completed | D-42 kept the Completed notice in-app only for Finance | D-83: Finance emailed at Approve as Completed with payment meaning and the Job Completion Report link; workflow step says so | regression F2-25; email-rules test | App, to release |
| F2-26 | Header did not say who raised or approved the job; a closed job still showed duty tags and "only the assigned Technician can change" | The box only named the Technicians | Raised by (or Maintenance plan, automatic), Approved to proceed by, Approved as Completed by; finished jobs say nothing can be changed and point to the Job Completion Report | regression F2-26 | App, to release |
| F2-27 | Not every planned maintenance task had a job checklist (3 Facility 2 tasks; other facilities unknown); the smoke fan list was thin | Checklists were written once, by script; nothing flagged a task without one | D-84: every planned task has one; the 3 written, the smoke fan list replaced; the script lists any task still without; Readiness shows amber while any active task has none | regression F2-27 | App released 3 Dec (3bfb834); data applied 4 Dec (every planned task on every facility has a checklist) |
| F2-28 | After assigning, Who does the work said only "Technician assigned"; neither the Lead nor the Checking Technician was named | The panel showed choices, not the result | "Assigned now" box with Lead and Checking Technician; buttons say "as Lead Technician" and name the partner who checks; the message names both | regression F2-28 | App, to release |
| F2-29 | "Also tell on WhatsApp" after assigning made the manager scan a QR code or pick the Technician; notices did not say who leads and who checks | WhatsApp is outside FMWorks; notices only said "assigned to a Technician" | WhatsApp on hold (owner); My notices and emails name the Lead and the Checking Technician and say which one the reader is | regression F2-29 | App, to release |
| F2-30 | Copied parties showed Facility One people and not every Facility 2 Supervisor | The list was all signed-in users of the company; people who had not signed in yet were left out silently | Only this facility's staff, by role; not-yet-signed-in people shown greyed with the reason; M55: only added people checked (facility staff, signed in, named in the message); Lead, Checking Technician and Finance never removed | SQL M55 copied_parties_facility; regression F2-30 | M55 and app, to release |
| F2-31 | Save Work Record and Submit Physical Completion were both active; people could press Submit first | The submit button did not depend on the unsaved form | Submit greyed until the work record is saved (and re-saved after changes) and until every Action needed item is done, including Confirm Actual Costing (FW-2026-0051 failed on it); Confirm Actual Costing greyed while cost lines are unsaved; Ollie walks the Lead through the steps in order | regression F2-31 | App, to release |
| F2-32 | The equipment could not obviously be opened from the Work Order; no sign of the O&M manual | Only the name was a link; the manual list was hidden when none was filed | Button "Open the equipment: history and O&M manual"; message when no manual is filed; Ollie names the button | regression F2-32 | App, to release |
| F2-33 | Timeline of a cancelled Work Order (cancelled 20 Nov, before approval) still showed Approve, Start … Close as Pending, named the raiser "Lead Technician", showed Cancelled last in green and Overall "Open" | The timeline listed every step with its responsibility regardless of cancellation; the Draft-without-Technician label used the technician role | Cancelled Work Orders: done steps with who did them (Raised by, Submitted by, Approved by), a red Cancelled card (date, by whom, reason), later steps greyed "Not reached", Overall "created → cancelled"; the raiser is "Raised by" on every Work Order; Ollie FAQ cancelled-timeline | regression F2-33 | App, to release |
| F2-34 | A planned-maintenance job raised by the maintenance plan showed "Create the Draft" and "Submit for approval" (credited to EC Yeo, Super-Administrator); the 20 Nov trial clean-up cancellation was credited to him personally | The D-67 daily run and the D-68 clean-up ran under the Super-Administrator account; the timeline used the generic Draft steps | A job raised and submitted by the plan in the same minute starts with one card "Raised automatically by the maintenance plan"; a cancellation with reason "Trial load reduced…" shows "Cancelled by the trial clean-up (owner decision D-68, 20 Nov 2026)"; Ollie FAQ updated | regression F2-34 | App, to release |
| F2-35 | FW-2026-0051: the timeline's "Do this now" went to Submit Physical Completion while the cost was not confirmed (Steps box 4 of 6); Ollie's Next went to the After photos already taken; the equipment link left the Work Order and Ollie; the Checking Technician showed as "the named Checking Technician" | Three guides built separately (timeline stage, Steps box, Ollie's fixed tour); the job checklist was not in the Steps box; the checker's name is hidden until they sign in | One list: the Steps box (now with the job checklist) is the source; the timeline's Do this now and Ollie's top box point to its first open step; Ollie's walk-through for the Lead Technician covers only the open steps in that order; equipment marked "for reference", opens in a new tab; checker not signed in is said plainly; Ollie FAQ | regression F2-35 | App, to release |
| F2-36 | Steps to submit: every open step had an active "Go to" button, so later steps could be pressed before their turn | The list linked every step | Only the current step has an active blue "Do this now"; later steps show a grey "Not yet" until their turn; done steps keep "Review" | regression F2-36 | App, to release |
| F2-37 | FW-2026-0051: the owner opened Cost Summary and could not edit it, with no reason shown | Only the Lead Technician (Ben Tan) may record and confirm the cost while Assigned/In progress; the box did not say so | Grey lock line at the top of the cost box: why it is locked, who can act and when (not started / someone else signed in / submitted / approved / cancelled); Ollie FAQ cost-summary-locked | regression F2-37 | App, to release |
| F2-38 | Full walk-through of every stage × person (owner: "go through internally"): a Technician not on the job was told to submit the Draft; the in-house Lead was told to attach contractor quotations at Approved; Supervisors and Finance were walked through "Work through the job checklist"; everyone on a cancelled job was told to raise it again or "When it is submitted"; Ollie's step order differed from the Steps box; "What should I do now?" answered with generic text | Ollie's advice and tour keyed on role and stage only | Advice and tour by the person's part: not-on-the-job, Finance and cancelled get one honest step; in-house Approved/In progress texts for Lead and Supervisor; checklist only for the Technician; Ollie's order = Steps box; "What should I do now?" answers with the first open step | regression F2-38 | App, to release |
| F2-39 | Equipment page (as Ben Tan): amber "Required attention · Review active Work Orders"; "Recent PM Work: No PM Work Orders generated" and "Next due: Not scheduled" while FW-2026-0051 (PM) was open; the Work Order button promised the O&M manual, which is not on that page | A Technician cannot read the maintenance plan (pm_occurrences), and an empty result was shown as "none"; generic heading; button label | PM section falls back to the planned-maintenance Work Orders the person can see (and their due date); open work worded as information ("nothing to do on this page"); button "Open the equipment record: past Work Orders and history"; Ollie says the O&M manual is listed in the Work Order's own equipment box | regression F2-39 | App, to release |
| F2-40 | After the equipment step Ollie's walk-through ended "That's it · Ask me any time" (Ben Tan, job submitted) | The Lead's "Checking Technician checks" step was dropped (its box was not on the page) and the closing card was generic | The closing card is "What happens next" with the person's own next step (the first open step, or what happens after their part); the Lead's after-submission step falls back to the timeline | regression F2-40 | App, to release |
| F2-41 | Our team offered "Message on WhatsApp" for every person, but staff cannot be reached on WhatsApp; no email shown | WhatsApp chosen 1 Dec as the contact route | Each person shows their sign-in email with a Send email button (opens the sender's own email program); WhatsApp button removed; Ollie FAQ message-staff rewritten | regression F2-41 | App, to release |
| F2-42 | FW-2026-0051 (6 Dec): Submit Physical Completion was red and Ollie said every step was done, but pressing it gave "Confirm the execution cost ledger…"; the saved work record's Physical Completion button was still bright blue; Ollie said "0 left before Submit" | The database accepts the costing only when the current Lead Technician confirmed it himself; the page (F2-31, 5 Dec) checked only that the costing was confirmed, not by whom. The costing had been confirmed by an earlier Lead | A costing confirmed by an earlier Lead is listed as outstanding ("confirmed by an earlier Lead Technician, not by you: press Confirm Actual Costing again"), the Steps box un-ticks it, Submit stays locked; the saved work record button is plain ("change the saved work record"); Ollie says "All steps done: ready to submit" / "One step to do before you can submit" | regression F2-42 | App, to release |
| F2-43 | Contractor work: Confirm Actual Costing was active (and marked Action needed) before the contractor's final charge was in; the Steps box listed "Confirm the cost record" before the Final Cost Reconciliation, and the timeline pointed by a different order | Confirm was gated only on unsaved lines; the step lists were ordered separately | Confirm Actual Costing is grey with "Not yet: save the Final Cost Reconciliation below first" until the final charge is saved; no Action needed badge meanwhile; Steps box, the timeline's Do this now and Ollie use one order (checklist, After photos, times, final charge, confirm cost, work record, submit) | regression F2-43 | App, to release |
| F2-44 | When Submit was refused for the cost, the message ("Confirm the execution cost ledger…") gave no way to the Cost Summary | No link under Submit or the refusal | Under the locked Submit and under the refusal: a blue "Go to Cost Summary: press Confirm Actual Costing" button; the refusal reworded in plain English; Ollie's next-step points there too (F2-35/42) | regression F2-44 | App, to release |
| F2-45 | Hari Nair asked Ollie "bring me to Cost Summary": Ollie gave a written answer but could not take him there; his top box said "Now: Submit Physical Completion" (the earlier Lead's costing, F2-42) | Ollie answered questions only with text | On a Work Order, a question naming a part of the page (cost, final cost, checklist, photos, times, endorsement, submit, steps, drawings, timeline) with "bring/take/go/where/show/find/change/select" gets; also "the approval of the Checking Techician" (typing slips allowed) leads a Supervisor to the box where he names or changes the Checking Technician, and "approve" to Verification readiness; "It is on this page: … · Take me there ↓", which scrolls to it and outlines it | regression F2-45 | App, to release |
| F2-46 | Asked "Who is the Checking Technician?" / "Who is the Lead Technician?" on FW-2026-0051, Ollie listed the whole facility staff; the Checking Technician showed as "a Technician who has not signed in to FMWorks yet" without a name | Ollie had no answer from the Work Order's own people; the staff directory lists only people who have signed in | On a Work Order Ollie answers who-questions with "On FW-…: Lead Technician … · Checking Technician … (That is you.)"; the checker is named from his profile even before his first sign-in, with "(has not signed in to FMWorks yet)" | regression F2-46 | App, to release |
| F2-47 | FW-2026-0051 after Hari submitted (6 Dec 08:39): the timeline box "Next step — waiting for" had no link (static), and did not say the job was stuck because the named Checking Technician had never signed in | The link was shown only to the person whose turn it is | "Show me this step ↓" for everyone; a red line when the named Checking Technician has not signed in: the job cannot move on; Supervisors are told to name another (Change), others to ask the duty Supervisor (by name) | regression F2-47 | App, to release |
| F2-48 | Asked who is responsible on a Work Order, Ollie could not name and link the people | No link from a Work Order to the people on it | Ollie answers "who is responsible / Lead / Checking Technician / on this job" with Lead Technician, Checking Technician, Raised by and the duty Supervisor now, each name linking to their card in Our team (email, Send email, phone) | regression F2-48 | App, to release |
| F2-49 | As Supervisor on FW-2026-0051 (Submitted for Review): "Verification blocked · Second Technician endorsement" with no name and no way to change the Checking Technician | Readiness listed the item only | Readiness names the Checking Technician, says when he has never signed in, and gives Supervisors "Change the Checking Technician ↓" (the Checking Technician box is outlined red); others are told to ask a Supervisor | regression F2-49 | App, to release |
| F2-50 | Job Completion Report of FW-2026-0051 (Submitted for Review): Checking Technician "Not named" under "(checked and endorsed)"; Sign-offs only "Not endorsed."; Follow-up "Recommended action: None recorded." with nothing about what was still open | The report used the staff directory (signed-in people only) and fixed labels | Checker named even before first sign-in; label "(not yet endorsed)"; Sign-offs say who is awaited and that the Approver follows; a "Still to be done" list in Follow-up and under the outcome line; "Recommended action (by the Technician)" | regression F2-50 | App, to release |
| F2-51 | Checking Technician picker on FW-2026-0051: Farid Ismail not in the list, with no reason; a pick was saved at once, so a wrong click named the wrong person; after naming Gary Ng the box still said "a Technician who has not signed in" (older build) | The database offers only Technicians who have signed in; no confirmation step | Every facility Technician is listed: those who have not signed in are greyed "(has not signed in to FMWorks yet, cannot be chosen)" with a note; replacing the person named asks "Name X instead of Y? Press again to confirm"; the button reads "Change Lead Technician" when one is assigned; the named checker is shown by name (F2-46) | regression F2-51 | App, to release |
| F2-52 | Eric Wong's notice (4 Dec) still read "you are Checking Technician" on 6 Dec although the Checking Technician was now Gary Ng (the same line named Gary) | Notice text came from the event, not from who is on the job now | A notice that named the reader Lead or Checking Technician says "you were named … — Changed since: you are no longer …; it is now X. Nothing for you to do." when that no longer holds | regression F2-52 | App, to release |
| F2-53 | FW-2026-0051 Closed: Work Order actions still showed "Before you finish … requires a work-performed statement…" and "No workflow action is currently available for your role", so the owner asked who must fill it in | The reminder was shown at every stage; generic empty-state text | "Before you finish" only while Assigned/In progress; a finished job says "closed: nothing more to fill in, for anyone" with a link to the Job Completion Report | regression F2-53 | App, to release |

## Why it happened again, and the rule from now on

1. **Facility 2 used paths Facility One never did** (planned jobs made by FMWorks, uploaded drawings without room pins,
   the Duty roster, cast-resin equipment). Rule: before a new facility goes live, walk every role through every stage on
   that facility's own data (G-2), not only on Facility One.
2. **A test protected the wrong rule** (managers doing field work). Rule: every owner decision in the ledger that changes
   who may do what gets a test that states the owner's rule in words.
3. **Screens decided things from data the viewer cannot read.** Rule: what a Technician sees is tested as a Technician (G-3).
4. **Data was prepared without checking the source** (equipment type). Rule: checklists and plans are checked against the
   equipment register before loading (G-4).
5. **Ollie was not updated with each change.** Rule: every change a user sees gets an Ollie answer and a ranking test.

## Go-live gate (all must be ticked before the app goes live)

- [ ] G-1 Production shows the release build (footer Build matches the release commit); testers use only that address.
- [ ] G-2 Role walk-through on each facility: Technician, Checking Technician, Supervisor, Facility Manager, Approver,
      Finance, from a planned job and a reported fault to Closed, with photos, checklist, location and endorsement.
- [ ] G-3 Signed in as a Technician: take over, photos, checklist, location star, completion all work.
- [ ] G-4 Every job checklist matches the equipment register (type, rating) and has Normal ranges.
- [ ] G-5 Every room used by equipment is placed on its drawing (Facility Readiness shows no red for rooms on drawings).
- [ ] G-6 `npm run release:verify` passes, including `tests/facility2-uat-regressions.test.ts`.
- [ ] G-7 Test mobile number 9155 5690 and "(UAT)" people removed from the live data.
