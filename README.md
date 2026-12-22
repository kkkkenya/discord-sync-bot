# Engineering Study Hub

The code behind a Discord study server for engineering students: the bots that run it, and Crux, its study app.

## What is where

| Folder | What it does | Runs on |
|---|---|---|
| `api/`, `lib/` | Payments, trial and semester expiry, slash commands, `#to-sort` buttons, staff dashboard, public board | Vercel |
| `pc/` | File sorter: takes files from Drive, WhatsApp and Crux, finds the unit, posts them in the right place. Welcome DM, weekly digest, check-ins, exam packs | The hub PC |
| `community/` | "Hub buddy": daily trivia, videos, papers and news, and answers when mentioned | The hub PC, with GitHub Actions for the daily posts |
| `whatsapp/` | Reads chosen WhatsApp groups and passes files on to `pc/` | The hub PC |
| `ops/` | Keeps the PC bots running, restarts them, keeps logs. Local dashboard | The hub PC |
| `study/` | Crux, the web app at crux.engineeringhub.site | Vercel |
| `supabase/` | Database tables | Supabase |
| `tools/` | Commit guard and the test runner | Anywhere |

`lib/` is shared: `pc/`, `community/`, `ops/` and `study/` import it, so check every caller before changing it.
Crux Harness (the Windows app) and the website live in their own repositories.

## Where things go

```
files:     Drive, WhatsApp, Crux uploads  →  Drop folder  →  pc/  →  unit post, topic shelf or #to-sort
payments:  "I've paid"  →  staff approve in #payments  →  role  →  the daily job removes it when it ends
Crux:      browser  →  study/api/router.js  →  study/server/  →  Supabase and the AI providers
tutor:     Crux Harness repo  →  study/tools/sync-tutor.js  →  study/tutor/src (never edit the copy)
```

If the PC is off, payments, commands and Crux still work. Uploads and check-ins wait until it is back.

## Set up

Needs Windows, Node 26 and Microsoft Office (for turning Word and PowerPoint files into PDFs).

1. In each of `pc`, `community`, `whatsapp` and `study`: `npm install`.
2. Keys: `pc/setup.bat`, `community/setup.bat` and `study/setup-web.bat` ask for them with hidden input, check them
   and save them in a git-ignored `.env`. The `.env.example` files list the names.
3. Slash commands: `cd pc && npm run register`.
4. Run the PC bots from every sign-in: `powershell -File ops\install-task.ps1` (undo: `ops\uninstall-task.ps1`).
5. Commit guard: `node tools/guard.js --install`.

In the Discord Developer Portal, turn on **Server Members Intent** and set the Interactions Endpoint URL to
`https://<your-vercel-domain>/api/interactions`.

## Everyday commands

| Command | What it does |
|---|---|
| `node tools/check.js` | Every test suite. Add names for some: `node tools/check.js pc ops` |
| `cd pc && npm run dry-run` | Shows where every file would go, posting nothing |
| `cd study && npm run dev` | Crux on this computer |
| `node ops/dashboard/server.js` | The local dashboard |

Bot logs are in `pc/data/logs/`, `community/data/logs/` and `whatsapp/data/logs/`.

## Releasing

A push to `main` puts `api/` and `study/` live through Vercel. The PC bots use new code after their next restart.

## Read next

- [CLAUDE.md](CLAUDE.md): rules for working in this repo
- [pc/FILE-SORTING.md](pc/FILE-SORTING.md): how a file finds its place
- [whatsapp/README.md](whatsapp/README.md): the WhatsApp reader and its risks
- [study/docs/ARCHITECTURE-ESSENTIALS.md](study/docs/ARCHITECTURE-ESSENTIALS.md): the rules of Crux
- [study/docs/PRD.md](study/docs/PRD.md): what Crux must do

The tutor in `study/tutor/` comes from LearnHarness and is under the AGPL-3.0: see
[its licence](study/tutor/LICENSE) and [notice](study/tutor/NOTICE).
