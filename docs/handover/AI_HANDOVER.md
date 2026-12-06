# FMWorks — handover for any AI assistant (read fully before doing anything)

Last updated: 6 Dec 2026 19:45 SGT by Claude (Anthropic). Written so another AI model can support the owner while
Claude is unavailable. The owner is **EC Yeo** (GitHub `engchianyeo-cmyk`), a facility management professional,
not a programmer: explain in **simple English**, step by step.

## 1. What this is
FMWorks (repo `facility-works-monitor`) — Next.js 15 / React 19 web app on Vercel + Supabase (Postgres 17) for
facility Work Orders, planned maintenance, job checklists, duty roster, Daily round, contractors, Finance, and the
in-app helper **"Ollie"**. It is in **UAT (user acceptance testing)** on Facility One and Facility 2 with fictitious
"(UAT)" users.

| Item | Value |
|---|---|
| Working branch | `uat/claude-review` (owner's folder `C:\Users\engch\fwm-uat`) |
| Test site | Vercel **Preview** of that branch (URL contains `git-uat-claude-review`; footer shows the build) |
| Preview database | Supabase project `pvajuywwwpjlikqjnvgv` |
| **Production database** | `pyapukytcrsuowmgzqzh` — **NEVER touch** |
| Last commit (6 Dec, pushed) | `dde1899` (F2-54..59; release:verify passed). Latest migration on Preview: M55 |
| Ollie AI | **ON for Preview only** since 6 Dec (owner decision): Vercel Preview variables `FMW_ASSISTANT_AI=on`, `ANTHROPIC_API_KEY` (owner's key, Secret). **Production: off** (go-live item G-8) |

## 2. Binding rules (the owner set these; never break them)
1. Work only on `uat/claude-review`. **Never push, merge or open a PR to `main`.** Nothing goes to main, Preview
   or Production without the owner's explicit go-ahead.
2. **Nothing is applied to Preview until `npm run release:verify` passes locally** and its output is reviewed.
   Check the host/user in the connection string names `pvajuywwwpjlikqjnvgv` before any database run; the
   project setting alone proves nothing.
3. **The owner runs all git and database commands himself.** You edit files and prepare commands. Commits use
   `git commit -F out/<file>.txt` with identity `296506069+engchianyeo-cmyk@users.noreply.github.com` /
   `engchianyeo-cmyk`. (Claude's messages ended with Claude co-author lines; use your own attribution or none.)
4. **Never change files in the folder while `release:verify` is running** (it builds and tests the folder).
   Ask first if unsure. This was broken twice; the owner minds.
5. Never edit a migration that has been applied. Add a new one.
6. Never open `1. foundation/FM requirements/Vercel recovery-codes.txt` / `.jpg`, `Vercel Sve Recovery Codes.jpg`,
   or `~/.codex` auth files. Never ask for, see or type passwords or API keys; the owner types them himself.
7. Permanent deletions are done by the owner in the app; scripts never delete (switch off / hide instead).
8. Fictitious "(UAT)" people only.
9. **Ollie informs and never acts.** Owner, 6 Dec 2026: his AI (Claude Haiku via `FMW_ASSISTANT_AI` +
   `ANTHROPIC_API_KEY`) is **ON for Preview only**; it stays **OFF on Production** unless the owner decides again
   (go-live item G-8). To switch off: delete the two Vercel Preview variables, redeploy, revoke the key. Never see
   or handle the key. Keep Ollie's prepared answers up to date with every change (`lib/help/guide-content.ts`):
   they are the base answers and what Ollie falls back on.
10. **Every test reading must have a Normal range** (low and/or high). Job checklists are for **routine planned
    (preventive) maintenance only**, every such task has one; ad-hoc/fault Work Orders have none (D-84).
11. Start every reply with the time: **"DD Mon YYYY, HH:MM SGT"** (Singapore time).
12. Give PowerShell commands one per code block; data scripts as dry run first, then the same with `-Apply`.
13. Record every owner decision in `docs/audit/OWNER_DECISION_LEDGER.md` and every UAT fault in
    `docs/audit/FMWorks-Defect-Register.md` (Facility 2 section, F2-xx) with a guard test.
14. **One active button at a time** in the UI: a save step comes before the step that depends on it; later
    steps are shown greyed out with the reason (owner, 4–6 Dec). **One list, one order** (6 Dec): the blue box
    "Steps to submit" is the single list; the Workflow timeline's Do this now, the page and Ollie all point to its
    first open step. Every person gets "Your part" (F2-57). Locked boxes say why and who can act.
16. **Tell the truth on screen** (owner, 5 Dec): records show what actually happened and who did it (e.g. "Raised
    automatically by the maintenance plan", "Cancelled by the trial clean-up (D-68)"); never misleading or partial.
15. Documents (FM guide, overviews, Step-by-Step, Onboarding, Requirements pack, Ollie doc, equipment sheet) are
    **on hold**: note changes, do not rewrite them yet.

## 3. How a change is released (the owner's routine)
After you change code and run type/lint checks:
```powershell
npm run release:verify
```
If it passes:
```powershell
git add -A
```
```powershell
git commit -F out/commit-msg-<name>.txt
```
If there is a database change:
```powershell
.\out\preview-mNN-apply.ps1
```
```powershell
git push origin uat/claude-review
```
Then the owner checks the branch link footer shows the new build and tests it.
Lesson (6 Dec): many older tests check exact wording. When an owner decision changes wording, update the old
test in the same change, or release:verify fails (it did for acb6e36/dde1899; fixed). The deployment list in
Vercel does not always show the newest build first: test from the branch link and check the footer build.

## 4. Checks you can run in the owner's folder
- Type check: `npx tsc --noEmit -p .` ; lint: `npx eslint <files>`.
- Unit tests (vitest) and browser tests (Playwright) run inside `npm run release:verify` (it also starts a local
  Supabase and runs every `tests/sql/*.test.sql`).
- Before changing UI text, search `tests/` for the old wording: many tests check exact strings.

## 5. Database change (migration) recipe
1. New file `supabase/migrations/<timestamp>_<name>.sql` wrapped in exactly one `begin;` … `commit;`.
2. A test `tests/sql/<name>.test.sql` (pattern: `tests/sql/copied_parties_facility.test.sql`; it rolls back).
3. Wire the new migration in 4 places: append to `supabase/bootstrap/fresh-install-manifest.txt`; last file in
   `tests/release-one-verification-manifest.test.ts`; the `endsWith` check in
   `scripts/rollout/build-preview-reconciliation.mjs`; `sql("tests/sql/<name>.test.sql")` in `scripts/release-verify.mjs`.
4. Build the Preview increment: `node scripts/rollout/build-preview-increment.mjs out/preview-increment-mNN.sql <previous timestamp>`
   (prints a sha256). Copy `out/preview-m55-apply.ps1` to `out/preview-mNN-apply.ps1` and change the title, file,
   sha256, backup name and label. The script refuses a second run and backs up Preview first.
Latest migration: **M55** `20261214120000_copied_parties_facility_and_automatic.sql`.

## 6. Data script recipe (Preview UAT data)
`scripts/rollout/preview-*.sql`: dry run by default (rolls back), `-v apply=yes` commits; checks
`fmworks.rollout_project_ref = pvajuywwwpjlikqjnvgv`; acts as the Super-Administrator through the app's own
functions; logged; a rerun changes nothing more. The PowerShell wrapper is a copy of `out/preview-pm-checklists.ps1`
with its script list and backup name changed. Pattern: `scripts/rollout/preview-f1-job-checklists-20261203.sql`.

## 7. Where things are
| What | Where |
|---|---|
| Work Order page | `app/work-orders/[id]/page.tsx` (+ `report/` Job Completion Report, `checklist/`) |
| Buttons / Physical Completion | `components/work-orders/work-order-actions.tsx` |
| Cost box | `components/work-orders/actual-cost-editor.tsx`, `release-one-workspace.tsx` |
| Assignment, Copied parties | `components/work-orders/work-order-assignment.tsx`, `copied-parties.tsx` |
| Ollie answers, stage advice | `lib/help/guide-content.ts` (FAQ entries: id, question, answer, keywords) |
| Ollie walk-through | `lib/help/work-order-tour.ts`; panel `components/help/help-panel.tsx` |
| Ollie question bank | `docs/assistant/OLLIE_QUESTION_BANK.md`; guard tests in `tests/facility2-uat-regressions.test.ts` |
| Notices / emails | `lib/notices.ts`, `lib/notifications/email-rules.ts`, `email-dispatch.ts` |
| Readiness | `lib/facility-readiness.ts` |
| Timeline wording / who acts | `lib/work-orders/timeline-responsibility.ts`; "Your part" and timeline in the Work Order page |
| Header (Next action, Assign ↓ / Name ↓) | `components/work-orders/work-order-decision-header.tsx` |
| Technician pickers (confirm, greyed not signed in) | `components/work-orders/technician-picker.tsx` |
| Steps to submit box | `components/work-orders/work-completion-steps.tsx` |
| Ollie "Take me there", who is on the job | `placeAsked` in `lib/help/work-order-tour.ts`; `asksWhoOnJob` in `lib/help/checker.ts`; context `components/help/help-context.tsx` |
| Our team (emails) | `app/facility-team/page.tsx`, `lib/facility-team.ts` |
| Equipment page | `app/assets/[id]/page.tsx` |
| Decisions / defects | `docs/audit/OWNER_DECISION_LEDGER.md`, `docs/audit/FMWorks-Defect-Register.md` |
| Facility 2 drawings (mock, Rev P3) | `out/facility-2-drawings/PB-*.png` |

Duty roster: automatic 2 days / 2 nights / 4 off from 30 Nov 2026, crews A–D; December pairs A Ahmad+Gary,
B Hari+Farid, C Ben+Eric, D Chandra+David. Supervisors: Samuel Koh, Siti Rahman, Steven Raj, Sharon Lee (UAT).
The Lead Technician's roster partner becomes the Checking Technician automatically.

## 8. What changed on 5–6 Dec (F2-32 to F2-59, all released, app only, no database change)
- Timeline tells the truth: cancelled jobs (red card, by whom, why; later steps "Not reached"); plan-raised jobs start
  with "Raised automatically by the maintenance plan"; the 20 Nov clean-up is credited to D-68 (F2-33, F2-34).
- One list, one order: Steps to submit (with the job checklist); timeline and Ollie point to its first open step;
  later steps greyed "Not yet"; Ollie's walk-through covers only open steps, ends with "What happens next" and
  "The road ahead, to Closed" (F2-35 to F2-40, F2-59).
- Costing: accepted only when confirmed by the **current** Lead Technician (database rule); a confirmation by an
  earlier Lead is shown as outstanding; for contractor work Confirm waits for the Final Cost Reconciliation; "Go to
  Cost Summary" under Submit; the cost box says why it is locked (F2-37, F2-42 to F2-44).
- Ollie: "Take me there" to any part of the Work Order ("bring me to Cost Summary", "assign technician", "the
  Checking Technician"); names this job's Lead, Checking Technician, raiser and duty Supervisor, linked to Our team;
  explains a part that is not on the job (e.g. a copied job has no checklist); duties of a Supervisor and of a
  Technician (F2-45, F2-46, F2-48, F2-54, F2-57, F2-58).
- People on the job (Lead, Who does the work, Checking Technician, Copied parties) sit right under the timeline;
  the header has Assign ↓ / Name ↓; pickers list every Technician (not signed in: greyed) and confirm a change;
  a Supervisor/FM can correct the Checking Technician until approval (F2-49, F2-51, F2-55, F2-56).
- A Checking Technician who never signed in is named and flagged ("job cannot move on; name another") (F2-46, F2-47).
- Notices: an old "you are Checking Technician" notice says when the reader was replaced (F2-52).
- Our team: email and Send email instead of WhatsApp (F2-41; D-64 amended). Equipment page shows the PM jobs a
  Technician can see (F2-39). Job Completion Report says what is still open (F2-50). Closed jobs: "nothing more to
  fill in" + report link (F2-53).
- FW-2026-0051 (smoke exhaust fans) went through end to end and is **Closed** (Lead Hari Nair, checker Gary Ng).

## 9. Open items waiting for the owner
- **Copies of planned jobs**: FW-2026-0615 is a copy (Duplicate as draft, by Sharon Lee, 3 Dec) of a weekly sprinkler
  pump job, so it has **no job checklist**. Owner asked how to remove it: there is no Delete; **Cancel Work Order**
  (Secondary actions) with a reason. Decide: (A) planned jobs cannot be copied (app only, proposed), or (B) a copy
  carries its checklist (database change M56). Facility 2 is on "Plan only" (D-68), so the plan raises no weekly jobs.
- **Emergency definition** proposed (6 categories: danger to people, fire protection out, product at risk incl.
  freezer/cold-room excursion, flood, loss of critical service, security breach; rules: make safe, phone the duty
  Supervisor, record the same shift). Awaiting approval, then add to the Emergency screen, New Work Order form, Ollie.
- **"Named by …" line** under the Checking Technician (who appointed him, when): proposed.
- **Automatic PDF copy** of the Job Completion Report on closing, filed with the Work Order and the equipment
  (needs a database change): proposed. Today: Print › Save as PDF.
- **Assignment details** on FW-2026-0051 once showed "Chandra Kumar" as Assigned Technician while Hari Nair was Lead:
  awaiting the audit history screenshot to trace.
- Supervisors may reassign the **Lead** after the work has started? Today only Take over / handover. Owner not decided.
- **PB-105 Rev P4**: draw smoke exhaust fans SEF-01 to 05 over Warehouse 2-1 and SEF-06 to 08 over 2-2 (new roof
  room R.08) and move the equipment location there — awaiting go-ahead or real positions.
- **Ollie's AI**: switched on for Preview by the owner on 6 Dec; confirm Ollie answers in full sentences on the new
  build and note it in the ledger. Steps and costs: Claude Doc "Connecting Ollie to Claude: options, risks and costs".
- Proposed, not approved: built-in maintenance library by equipment type; job checklist upload sheet.
- WhatsApp button after assigning: on hold (owner).
- Documents on hold (rule 15).

## 10. Working style the owner expects
Short, plain answers; say what you changed and what he must run; admit mistakes plainly; ask one clear question
when a decision is his; never claim something was tested if it was not. He tests by signing in as each person
(Lead, Checking Technician, Supervisor, Finance) and sends screenshots; answer from the screenshot and fix what is
confusing. He is short of time: keep releases small and give the four PowerShell commands each time.
