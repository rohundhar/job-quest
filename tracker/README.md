# Job Quest

A local, offline web app for working through `postings.csv` and
`postings_overflow.csv` — searching, filtering, and tracking what you've
applied to, with a bit of RPG scaffolding to make the grind less grim.

## Running it

Double-click **`Job Quest.command`**, or from a terminal in this folder:

```
python3 serve.py
```

It serves on <http://127.0.0.1:8777> (localhost only) and opens a browser.
`python3 serve.py 9000` picks another port; `--no-open` skips the browser.
Stop it with Ctrl+C. Standard library only — nothing to install.

## Where your data lives

| File | Written by | Holds |
|---|---|---|
| `postings.csv`, `postings_overflow.csv` | the weekly scheduled task | job listings |
| `job_tracker_state.json` | this app | statuses, notes, saved loadouts, XP, badges |
| `job_tracker_state.backup.json` | this app | the previous version, rewritten on every save |
| `alchemy_state.json` (+ `.backup`) | the Alchemy Station | ingredients, the current draft, saved letters |

The two sides never touch each other. The CSVs are re-read on every page
load, so Sunday's refresh shows up when you reload; the app only ever
*reads* them. Your progress only ever lives in `job_tracker_state.json`,
which the scheduled task never opens.

Saves are atomic (written to a temp file, then renamed), so an interrupted
write can't corrupt the file. The browser also keeps a mirror in
localStorage as a backstop, and flushes on tab close. If the server isn't
reachable the app says `LOCAL ONLY` and keeps working from that mirror.

Export/import JSON backups live under the **?** button.

## Alchemy Station (cover letters)

The ⚗ button in the HUD opens `alchemy.html`, a cover-letter builder. **⚗ BREW LETTER**
in a job's dossier opens it in a new tab with that job linked. Drag ingredients
(experience, persona, lens, tone, special) into the cauldron, say who the letter is
for, and Claude writes it from your documents in `Resources/`. It keeps its own state
file, so it never competes with this page's saves. Setup and details are in the
[main README](../README.md#the-alchemy-station-cover-letters).

## Statuses and XP

| Status | XP | Meaning |
|---|---|---|
| 🔖 Wishlist | +5 | worth a look |
| ⚔ Applied | +25 | application submitted |
| 🛡 Interviewing | +75 | in process |
| 👑 Offer! | +250 | offer in hand |
| 💀 Rejected | +10 | credit for the attempt |
| 🚫 Not For Me | 0 | hidden from results unless you filter for it |

XP comes from the *furthest stage each job has ever reached*, so logging a
rejection or clearing a status never takes points away. Each badge is worth
another 20 XP. Levels run 100, 250, 450, 700, 1000 XP and so on; your avatar
re-equips every two levels.

### Undoing a mis-click

Because XP is deliberately one-way, setting a job back to **Unmarked** clears
the label but *keeps* the points — that's what makes "applied → rejected" safe.

To genuinely take a mistake back, open the job and use **↺ UNDO THIS JOB** under
the status buttons. It forgets the job completely, refunds its XP, re-evaluates
every badge (so a wrongly-earned one is withdrawn) and drops your level
accordingly. The button tells you how much XP it will remove.

**🏆 → ⚠ RESET ALL PROGRESS** clears every job, badge and point at once and puts
you back at level 1. Saved loadouts survive it.

## Filtering

Free-text search covers the title, company, summary, fit notes, department,
compensation **and your own notes**:

- several words must all match — `forward deployed nyc`
- `"quoted phrases"` match exactly
- `-minus` excludes — `engineer -senior`

Alongside it: status, roster, company, location, work mode, seniority,
department, minimum overall/interest/fit scores, minimum compensation
(parsed out of the free-text comp field) and how recently a role was posted.

**Saved loadouts** store the whole filter set plus the sort order. `+ SAVE`
names the current one, `⟳` overwrites it with what's on screen, `✕` deletes it.

## Rosters

- **Top Ranked** — the 300 fully analysed roles from `postings.csv`.
- **Overflow** — the 665 in `postings_overflow.csv`. About 167 are analysed;
  the other ~500 were never scored, so they show an `UNRANKED` tag, no
  summary, and sort to the bottom. Still searchable and still markable.

## Keyboard

`/` search · `Esc` close · `←` `→` previous/next job · `0`–`6` set status ·
`R` reset filters

Note that `R` and the sidebar's RESET button only clear the *filters* — neither
touches your tracked jobs or XP.

## Card layout

Grid view lays the postings out as square tiles; the summary fills whatever
height is left and fades where it's cut off. The **▦ / ▤** button switches to a
full-width list view, where cards size to their content instead.

## Notes

- Compensation is free text, so the salary filter uses a parser that takes the
  highest range in the string (a role listing `$160K–$180K base` plus a
  `$40K–$50K bonus` filters as 160–180K). Roughly 440 of the 965 rows list a
  parseable figure; the rest say "Not listed" and are excluded when you set a
  minimum.
- `Date Posted` comes straight from the job boards and a few are years old.
- The 🔊 and 📺 buttons mute the chiptune blips and the CRT scanlines.
