# Ollie question bank (2 Dec 2026)

Questions people are likely to ask Ollie, by role, with the prepared answer that must come first or second.
The "Try asking" starters in Ollie's panel come from `STARTER_QUESTIONS` in `lib/help/guide-content.ts`.
Guarded by `tests/facility2-uat-regressions.test.ts` ("Ollie's question bank"). Add a line here and in the test
whenever a new feature or a new question from UAT comes in; the Facility Manager can also teach Ollie on the spot
(Administration > Assistant).

## Technician
- How do I start the work on my job? → start-work
- Who is my Checking Technician? / Who checks my work? → tech2 (plus Ollie's own list of the reader's jobs)
- The duty technician cannot add photos → take-over-job
- How do I add Before photos? → add-photos
- Where are the job checklist items not yet recorded? → checklist-not-recorded
- A reading is outside the normal range on the checklist / discharge pressure too low → checklist-out-of-range
- How do I do the weekly sprinkler pump test? / normal jockey cut-in / diesel battery voltage → fire-pump-weekly
- How do I mark the location on the drawing? → mark-location
- The report cannot be uploaded after submission → add-report-after-submit
- How do I endorse the work? → endorse-work
- What does Weekly mean in the title? → planned-job-title
- How do I hand over a job to the next shift? / ask for leave → shift-handover / shift-request
- Why do names end with (UAT)? / Who is Facility 2 - Supervisor 1? → staff-names-posts

## Supervisor, Facility Manager, Approver
- How do I approve the work order? → approve-work-order
- The work is Submitted for Review. What do I do? → approve-as-completed
- Why does a planned job need approval? / Who approves in Facility 2? → planned-job-approval
- Who should I assign the work order to? → assign-recommended
- Why can't I save the checklist item? / How do I set the normal range? → reading-range-required
- Is my facility ready? → facility-ready
- How do I teach Ollie an answer? / Ollie did not know the answer → teach-ollie
- How many quotations do I need? → quotations-how-many
- Who is called when an emergency is reported? → emergency-duty

## Finance
- Finance can't confirm the invoice → finance-cant-confirm
- The job is Completed but there is no invoice → no-payment
- The app refuses my invoice number → duplicate-reference

## Everyone
- How do I raise a new Work Order? → raise-work-order
- Something urgent broke. What do I do first? → emergency
- Whose turn is it on this Work Order? → who-acts

## Added 3 Dec 2026 (M52)

| Question | Who asks | Ollie's answer |
|---|---|---|
| The Lead Technician is not on duty. Can the duty Technician take over? | Technician | take-over-job: yes, if the job has not started; it also moves to the duty Technician by itself at the shift change |
| It is in-house testing. How do I show no pricing is needed? | Technician | in-house-no-cost: press Confirm Actual Costing: no cost, in-house work; record parts only if used |
| (On a Work Order) What should I do now? — as the Checking Technician | Technician | Before submission: wait for the Lead to submit; after: check photos, checklist ranges, record and cost, then Endorse as authentic (walk-through of 6 steps) |
| What is the purpose of Duplicate as draft? | Anyone | duplicate-as-draft: a new Draft copying title, description, location, equipment; nothing of the original job (photos, results, costs, sign-offs) |
| Where is the full report of this job for management? | Approver / Manager | job-report: Job Completion Report button on finished Work Orders; print or save as PDF |
| How do I set up a new facility so Work Orders are created automatically? | Facility Manager | new-facility-setup: the 11 steps in order |
| What documents does a new Facility Manager need to prepare? | Facility Manager | new-facility-documents: the ten documents |
| How do I prepare the equipment list for upload? | Supervisor | equipment-schedule |
| Can the app read the equipment off the layout drawings? | Facility Manager | read-drawings-ai: no (no AI); people prepare the list; a library is planned |
| Is Finance informed by email when the work order is completed? | Approver | finance-told-completed: yes, automatically at Approve as Completed, with the Job Completion Report link |
| Which work orders have a job checklist? / Why is there no checklist on this fault work order? | Technician | which-jobs-checklist: every planned maintenance Work Order; ad-hoc ones none (D-84) |
| Why is the smoke exhaust fan work order necessary? / What does Fire Code 2023 clause 7.4 say? | Technician, FM | why-smoke-exhaust-test: purpose, SCDF Fire Code 2023 cl. 7.4 (5,000 m2, 1.8 m smoke layer, 250 degC for 2 h, fire alarm start and FCC switch), why monthly |
| Why do I have to scan a QR code or type the phone number for WhatsApp? | Supervisor, FM | whatsapp-assign: the Technician is already told by notice and email; WhatsApp is extra, opened on your own device; QR is WhatsApp Web linking once; with his work mobile recorded the chat opens with him |
| Why is Submit Physical Completion greyed out? | Technician | submit-greyed: save the work record first; Confirm Actual Costing likewise waits for unsaved cost lines |
