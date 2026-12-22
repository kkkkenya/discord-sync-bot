# How files get sorted into Discord

The Hub Dumper (the `pc/` bot, started by `ops/supervise.js`) posts every study file it finds into the right place on the Discord server. This page explains where files come from, how each one is placed, and which file to change for each rule. Read it before touching the uploader.

Code: `pc/src/uploader/`. Main file: `index.js`, whose header comment sums up the flow.

## 1. Where files come from

| Source | How it arrives | Code |
|---|---|---|
| **Drop** (`H:\My Drive\Hub Dumper\Drop`) | Anyone drops files in; scanned every minute, and within seconds when Windows reports a change | `scanner.js`, `index.js` |
| **Sources** (shortcuts to shared Drive folders) and the folders in `WATCH_DIRS` (pc/.env) | Scanned every 10 minutes and right after the laptop wakes. Old Sources are still read from `G:` | `scanner.js` |
| **Crux uploads** (students add files in Crux web) | Every 2 minutes, pulled from the Supabase bucket `crux-uploads` into `Drop\From Crux\<unit> <first file> (from <student>)\` | `fromcrux.js` |
| **WhatsApp** (picked class groups) | `whatsapp/` copies the groups' files into Drop | `whatsapp/` |

A file is only picked up once its size and time stay the same for 10 seconds, so a file that is still copying gets left alone (`STABLE_MS`). Temp files, Drive links (`.gdoc` and similar), `.lnk`, `~$` files and the folders named in `SKIP_FOLDERS` are skipped.

**Before posting, Drop converts files** (`dropconvert.js`):
- a PowerPoint or Word file becomes a PDF with the same name.
- a folder of photos (for example "EMM 302 CAT 2023") becomes one PDF named after the folder, pages in file-name order.
- a photo straight in Drop, `Drop\WhatsApp\<group>` or `Drop\Dashboard\[unit]` becomes its own one-page PDF. WhatsApp photos with the same caption, sent within 10 minutes of each other, become one PDF named after the caption.

The originals move to `Done\Originals\YYYY-MM`. A conversion that fails, or can't read one of the photos, is tried 3 times; what still can't be used goes to `Problems` with a note. Temp and hidden files and `SKIP_FOLDERS` are left alone. Office opens files with macros off.

A Crux upload that can't be collected because of the network or a server error stays waiting and is tried every 2 minutes; only a file that is gone from storage is marked failed. A student is credited once a file is posted; duplicates and failures are recorded as such.

## 2. Duplicate checks (before anything is posted)

The cheapest checks come first:
1. **Already on the server**: the same size and name as a file already posted (`existing.js onServer`). This covers old uploads and files posted by hand.
2. **The same content twice** in the folders during this run (sha256).
3. **Already recorded**: the sha256 is in the Supabase `files` table.

Each upload is recorded in `files` straight away. Every message sent is also noted on this PC (`state.posting`) until the file is finished, so if the record, a later part or the #to-sort note fails, the retry (or the next start) finishes the job without posting anything again.

## 3. Working out the unit (`classify.js`)

The classifier works backwards from the file and stops at the first match:
1. **A unit code in the file name** (for a Crux upload, the unit the student picked comes first), such as `EMM 305 2023.pdf`. Only trusted prefixes count: `PREFIXES` in `posts.js`, plus any prefix seen in a post name on the server.
2. **A unit code in a folder above it**, nearest folder first. `Mechanical/Year 2/Sem 1/Notes/EMM 200/x.pdf` finds EMM 200.
3. **The unit's title** in the file or folder name, for example "Fluid Mechanics 2" in a "2.2" folder gives EMM 205 (`titles.js`). Units come from `lib/units.json` plus the titled posts on the server. The match is strict: most of the words must match both ways, part numbers must agree ("Fluid Mechanics 2" is not part III), the year must fit the folder's year, and there must be a clear winner. Anything unclear goes to #to-sort.
4. **A unit code in the PDF's title or first page.** The file is opened only when the name and folders weren't enough.
5. **The unit's title in the PDF's title.**

The folder path also gives **hints**, nearest folder first:
- **course**: mech, abe, civil, eee or egp, from folder names like "Mechanical" or a bare "EEE".
- **year and semester**: "Year 2", "2nd sem", or a folder named "2.2" (year 2, semester 2).
- **kind**: one of the kinds below.

**Kind** (`KINDS`):

| Kind | Recognised by |
|---|---|
| paper 📝 | past paper, exam, CAT, supp, marking scheme; a bare year like "2023" is checked last |
| slides 📊 | slides, presentation, `.ppt` / `.pptx` |
| notes 📒 | notes, lecture, handout, chapter, tutorial, revision |
| book 📚 | textbook, edition, ISBN, handbook; also any non-paper file of 15 MB or more (`BOOK_MB`) or 150+ pages (`BOOK_PAGES`) |
| other 📄 | anything else |

## 4. Where it goes (`index.js handleFile`)

```
unit found, post exists      -> that unit's post; forwarded to the unit's other posts too
unit found, no post yet      -> a new post named after the code, in the unit's forum
no unit, kind = book         -> the best topic shelf
anything else                -> #to-sort, with Sort buttons
```

**Picking the post** (`posts.js pick`):
- At start-up the bot reads every forum post on Discord and maps each unit code to its posts. Post names look like `EMM 305 — Metrology`, and a merged post can list several codes.
- In each forum it takes the post that lists the most codes (the merged one).
- If the folder hints give a course, it keeps that course's forums (`mech-year-3`); if they give a year, it keeps that year's forums. A hint only narrows the list when something is left after narrowing.
- The file is posted in the first post, then **forwarded** to the others. A unit taught in two years has a post in both.

**Creating a missing post** (`forumFor`):

| Prefix | Forum |
|---|---|
| ECU and SMA | `ecu-year-1`, `ecu-year-2` or `ecu-upper-years` |
| UCU | `ucu-university-common` |
| EMM, EAR | `mech-year-N` |
| EBE | `abe-year-N` |
| ECV | `civil-year-N` |
| EEE, EBM | `eee-year-N` |
| EPL | `egp-year-N` |
| others | the course hint from the folders |

N is the code's first digit. If the forum doesn't exist, the file goes to #to-sort.

**Shelves**: books with no unit go to a topic shelf (`lib/shelves.json`). The shelf is chosen by matching `SHELF_WORDS` in `classify.js`. Words in the PDF title, file name and folders count three times as much as words on the first pages.

**#to-sort**: the file is posted with a note giving:
- why it couldn't be placed.
- a suggested unit, if one was found.
- how page 1 starts.
- the folder it came from.
- the message ids of every part, for a file posted in parts.

The note has two buttons: **Sort into a unit** and **Not a unit: #pdf-library**. Reps and admins can use them (`canSort` in `lib/sorting.js`); the button handling is in `lib/hub-desk.js`, and the local dashboard can sort files too. Reps and admins get **at most one ping a day**, from 09:00 Nairobi time (checked every 10 minutes, so night files are pinged in the morning), counting every file that went to #to-sort since the last ping (`sortping.js`).

**How a post looks**: `📝 **name.pdf** · Past paper`, plus `· shared by **Name** via Crux` for Crux uploads (read from "(from …)" in the folder name under `From Crux`). Files with no extension get one from their first bytes.

## 5. Big files and failures

- **Over 300 MB** (`MAX_FILE_MB` in pc/.env): not posted. Drop files go to `Problems`; the summary in #bot-log lists it.
- **Too big**: Discord's limit depends on the server's boost level (10/10/50/100 MB). `shrink.js` compresses the file or splits it into parts. A file that still won't fit is remembered in `state.unplaceable`, so it isn't retried on every start.
- **The internet or Drive drops**: the queue pauses and resumes when both are back. Before retrying an upload, the bot checks the channel, so a "failed" upload that actually landed isn't posted twice. Uploads are spaced 1.2 s apart.
- **Afterwards**: Drop files move to `Done\YYYY-MM`, or to `Problems` with a note saying why. Files in Sources and WATCH_DIRS stay where they are.

## 6. Checking and changing it

- **See where every file would go, without posting**: `cd pc && npm run dry-run`. It uses `lib/threads.json` (the saved list of posts) instead of Discord.
- **Tests**: `cd pc && npm test` (pc/test/, including scanner and sortping).
- **Logs**: `pc/data/logs/`. Each upload logs `↑ <path> -> <forum> › <post>`.

| To change… | Edit |
|---|---|
| A unit's title or older names | `lib/units.json` (built by `make-units.js`) |
| Topic shelves | `lib/shelves.json` and `SHELF_WORDS` |
| Which prefixes count as unit codes | `PREFIXES` / `DEPT_OF` in `posts.js` |
| Kind words | `KINDS` in `classify.js` |

Code changes follow the project rule in CLAUDE.md: Gemini writes the code; Claude writes the tests and the brief, and checks the result.
