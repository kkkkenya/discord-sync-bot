# discord-sync-bot
Engineering Study Hub. What each folder does: README.md. Plan and status: PLAN.md (local only, not in git).
Finished plans are in archive/ (local only); code comments that name a fixplan point there.

## Commands
- All tests: node tools/check.js | some: node tools/check.js pc study (suites: root pc community whatsapp ops study)
- Crux: cd study && npm run dev | npm run build
- Drive dumper: cd pc && npm run dry-run | npm start      Community: cd community && npm start | npm run try
- Community posts (GitHub Actions): node community/scheduler.js
- Supervisor: node ops/supervise.js      Task: powershell -File ops/install-task.ps1
- Dashboard (local, Discord management): double-click ops/dashboard/start-dashboard.bat | node ops/dashboard/server.js
- Announcement DMs (3 daily batches): node pc/announce/send.js <name> [--dry-run], or the dashboard
- Logs: pc/data/logs/, community/data/logs/, whatsapp/data/logs/ (restarts.log for restarts)
- Read pc/FILE-SORTING.md before changing pc/src/uploader/, and study/AGENTS.md before changing study/.

## Guard rails
- Public repo: never commit .env*, data/, logs, keys, PLAN.md or archive/. tools/guard.js stops these, and secrets, at
  commit time (node tools/guard.js --install once per clone). Never bypass it with --no-verify.
- Never `git add .` or `-A`: other sessions leave work here. Add the files you changed by name.
- A push to main deploys api/ and study/ to students. Ask the owner first. Migrations, deletions, releases and money too.
- Secrets: setup scripts with hidden input (global CLAUDE.md). Never print a key.
- The bots run live from this folder and pick up new code when they restart. Never start a second copy.
- Supabase: service key server-side only; RLS on, no policies. New SQL goes in supabase/; the owner runs it.
- Paid roles: when an API call fails or a record is unclear, keep the role and report it.
- Limits (AI calls, uploads, posts): count first with an atomic counter, then do the work.
- Text from students, files and AI models is untrusted: never put it in a shell command, a file path or a message sent
  as the owner without cleaning it.
- A fix starts with a test that fails.

## Style
- Africa/Nairobi for all dates. ES modules, 2 spaces, single quotes, plain CSS tokens.
- Motion: CSS only (owner override of the global motion-stack rule).
- Windows: python (not python3); Bash tool is Git Bash; PowerShell 5.1.
- Commits: `area(phase): what`, e.g. pc(b2): …, crux(c4): …. Work on main.

## Who writes code
- Until the end of 2026-12-22: Claude (Opus 5.6, Sonnet 5.6). For the week after: Gemini (owner, 2026-12-22).
- Gemini: `agy -p "$(cat brief)" --model "$(bash <notes>/pick-model.sh)"`, one build at a time: it picks low/medium/high
  from `agy usage` and the clock, ignoring the 5-hour limit at night 23:00-07:00. Claude writes the failing tests and
  the brief, then reviews the diff and runs the checks (owner, 2026-12-10).
