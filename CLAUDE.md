# FMWorks (facility-works-monitor) — instructions for AI assistants

**Read `docs/handover/AI_HANDOVER.md` in full before doing anything.** It holds the owner's binding rules, the
current state and the release routine.

The most important rules, in short:
- Work only on branch `uat/claude-review`. **Never push, merge or open a PR to `main`.**
- **Never touch the Production database `pyapukytcrsuowmgzqzh`.** Preview is `pvajuywwwpjlikqjnvgv`.
- Nothing is applied to Preview until `npm run release:verify` passes locally. The owner runs git and database
  commands himself; never change files while `release:verify` is running.
- Never edit an applied migration; never ask for, see or type passwords or API keys; never open recovery-code
  files or `~/.codex` auth files.
- Ollie has no AI and no outside connection unless the owner and SVP decide otherwise (D-74).
- Start every reply with the time "DD Mon YYYY, HH:MM SGT" and explain in simple English.

(The original November 2026 build brief is kept in `docs/handover/AGENTS_ORIGINAL_2026-11.md` for history only;
its "push to main" and "no login" instructions no longer apply.)
