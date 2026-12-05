# FMWorks — handover for any AI assistant (read fully before doing anything)

Last updated: 5 Dec 2026 15:55 SGT by Claude (Anthropic). Written so another AI model can support the owner while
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
| Last commit (5 Dec 15:43) | `3068db0` (M55 applied to Preview at 15:45) |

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
9. **Ollie has no AI and no outside connection (D-74)**; he informs and never acts. The AI switch
   (`FMW_ASSISTANT_AI` + `ANTHROPIC_API_KEY`) stays OFF unless the owner and SVP decide otherwise, and never on
   Production. Keep Ollie updated with every change (prepared answers in `lib/help/guide-content.ts`).
10. **Every test reading must have a Normal range** (low and/or high). Job checklists are for **routine planned
    (preventive) maintenance only**, every such task has one; ad-hoc/fault Work Orders have none (D-84).
11. Start every reply with the time: **"DD Mon YYYY, HH:MM SGT"** (Singapore time).
12. Give PowerShell commands one per code block; data scripts as dry run first, then the same with `-Apply`.
13. Record every owner decision in `docs/audit/OWNER_DECISION_LEDGER.md` and every UAT fault in
    `docs/audit/FMWorks-Defect-Register.md` (Facility 2 section, F2-xx) with a guard test.
14. **One active button at a time** in the UI: a save step comes before the step that depends on it; later
    steps are shown greyed out with the reason (owner, 4–5 Dec).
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
**Pending now:** `release:verify` did NOT run for `3068db0`; the owner was asked to run it. If it fails, fix forward.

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
| Decisions / defects | `docs/audit/OWNER_DECISION_LEDGER.md`, `docs/audit/FMWorks-Defect-Register.md` |
| Facility 2 drawings (mock, Rev P3) | `out/facility-2-drawings/PB-*.png` |

Duty roster: automatic 2 days / 2 nights / 4 off from 30 Nov 2026, crews A–D; December pairs A Ahmad+Gary,
B Hari+Farid, C Ben+Eric, D Chandra+David. Supervisors: Samuel Koh, Siti Rahman, Steven Raj, Sharon Lee (UAT).
The Lead Technician's roster partner becomes the Checking Technician automatically.

## 8. Open items waiting for the owner
- Run `release:verify` for `3068db0` (see section 3).
- **PB-105 Rev P4**: draw smoke exhaust fans SEF-01 to 05 over Warehouse 2-1 and SEF-06 to 08 over 2-2 (new roof
  room R.08) and move the equipment location there — awaiting go-ahead or real positions.
- **Ollie's AI** for Preview only: awaiting the SVP's OK (reverses D-74) and confirmation that no real client
  building data is on Preview. Steps and costs: Claude Doc "Connecting Ollie to Claude: options, risks and costs".
- Proposed, not approved: built-in maintenance library by equipment type; job checklist upload sheet.
- FW-2026-0615 is the owner's test duplicate of FW-2026-0012 (Draft); he may delete it in My Drafts.
- WhatsApp button after assigning: on hold (owner).
- Documents on hold (rule 15).

## 9. Working style the owner expects
Short, plain answers; say what you changed and what he must run; admit mistakes plainly; ask one clear question
when a decision is his; never claim something was tested if it was not.
