# Job Quest

A local, offline job-search tracker that turns a pile of job postings into
something you'll actually work through: searchable, filterable, and scored
against your own background, with XP and achievements so that applying feels
less like data entry.

**[▶ Try the live demo](https://rohundhar.github.io/job-quest/)**

> The hosted demo runs on **invented postings** — fictional companies, fictional
> roles, fictional scores. Nothing in it is a real job listing, and the apply
> buttons show a "no posting available" popup instead of opening anything. Run
> it locally to point it at real data.

## What it does

- **Pulls postings** from public Greenhouse, Ashby and Lever job-board APIs for
  a list of companies you choose.
- **Scores each one** against a profile of your background: how much you'd want
  the role, and how much they'd want someone like you.
- **Tracks your progress** through interested → applied → interviewing → offer,
  with notes, saved filter sets, XP and achievements.
- **Writes cover letters** in the [Alchemy Station](#the-alchemy-station-cover-letters):
  drag ingredients (experience, persona, tone, lens) into a cauldron and Claude
  writes the letter from your own documents. Optional, and the only part that
  needs an API.
- **Stays on your machine.** The server binds to `127.0.0.1` only. The tracker
  uploads nothing. The Alchemy Station sends only what you put in a letter
  request to the Anthropic API.

## Quick start

No dependencies, no build step — Python 3 and a browser are all you need. (The
optional cover-letter builder adds one package; see
[its setup](#the-alchemy-station-cover-letters).)

```sh
git clone git@github.com:rohundhar/job-quest.git
cd job-quest
python3 serve.py
```

That opens `http://127.0.0.1:8777/`. A fresh clone has no real postings (they're
gitignored), so it serves the demo dataset and says so in the banner.

To use real postings, put `postings.csv` and `postings_overflow.csv` in the
project root — either from [the pipeline](#the-pipeline) or written by hand with
the [columns below](#the-csv-format). The server prefers real data whenever it's
present and re-reads it on every request, so you can refresh the CSVs while the
app is open.

On macOS you can also double-click `Job Quest.command` instead.

## Demo mode vs. real data

One codebase, two behaviors, decided at runtime with no build flag:

| | Real data (local) | Demo (GitHub Pages) |
|---|---|---|
| Job data | `/api/jobs` from `serve.py` | bundled `tracker/demo/jobs.json` |
| Apply / view posting | opens the real listing | "no posting available" popup |
| Your progress | `job_tracker_state.json` | browser `localStorage` |
| Banner | `READY` | `DEMO · LOCAL` + `DEMO DATA` badge |
| Cover letters | written by Claude through `serve.py` | builder works, writing is switched off |

The front end asks `/api/jobs` first and falls back to the bundled demo file
when nothing answers. The popup is not a demo-only code path: it fires for *any*
posting with no usable `https://` link. Real postings scraped from job boards
always have one, so locally it never appears — which means the same build is
honest on Pages and fully functional on your machine.

## The pipeline

`job_pipeline/` refreshes the CSVs. It's a human-plus-LLM pipeline, because step
2 needs a model to actually read the postings:

1. **`fetch_and_filter.py`** — hits the Greenhouse, Ashby and Lever APIs for
   every company in `companies.json`, classifies locations, applies the title
   include/exclude rules from `config.json`, dedupes, pre-scores, and writes
   batches of postings for analysis.
2. **Analysis** — a model reads each batch against `candidate_profile.md`
   following `analysis_instructions.md`, and writes a summary, two scores, fit
   reasons, suggestions and three likely interview questions per posting.
3. **`build_outputs.py`** — merges the analyses, computes
   `overall = 0.75 × your-interest + 0.25 × their-fit`, sorts, and writes
   `postings.csv` (top 300) plus `postings_overflow.csv` (the rest). It also
   notices postings that disappeared from the boards and logs them as closed.

To set it up, copy `job_pipeline/candidate_profile.example.md` to
`candidate_profile.md` and fill in your background, then edit `companies.json`
and the title rules in `config.json`. See
[`job_pipeline/README.md`](job_pipeline/README.md).

The pipeline is optional. The tracker only cares about the two CSVs.

## The Alchemy Station (cover letters)

`tracker/alchemy.html`: open it with the ⚗ button in the tracker, or with
**⚗ BREW LETTER** in any job's dossier, which links that job automatically.

- **Shelves** hold *ingredients*: **Experience** (pieces of your career),
  **Persona** (what the reader should believe about you), **Lens** (engineering,
  business, product…), **Tone** (formal, casual, bold…) and **Special** one-offs
  (an ask, a referral, a career pivot). Tones, lenses and a few personas come as
  starters. **⚗ DISTILL** reads your documents and suggests experience and
  persona ingredients, and **+** writes your own. Every ingredient is editable.
- **The cauldron** is the recipe. Drag ingredients in (or click them), reorder
  them, and ★ the ones to lead with.
- **The recipient**: name, title, company, role, and context. Linking a tracked
  job fills in what the tracker knows about it; paste the full posting for a
  sharper letter.
- **Vessel, length and potency** set the form (cover letter, letter of
  introduction, cold email, short note), the word count, and how hard the model
  thinks.
- **The archive** lists your documents: everything under `Resources/` (PDF,
  DOCX, Markdown, text) plus `job_pipeline/candidate_profile.md`. The model
  treats them as the only source of facts about you. Put past cover letters or
  writing samples there too.

The letter streams onto an editable parchment. **↻ REFINE** revises it ("shorter",
"open with a story") and keeps your hand edits. **📖 SAVE** files it in the
grimoire of saved letters.

### Setup

Writing letters needs two things: the Anthropic SDK and credentials for the
Anthropic API. Everything else on the page works without them, and the page
says which one is missing.

**1. Install the SDK**, then restart `serve.py`:

```sh
python3 -m pip install anthropic
```

**2. Give it credentials**, in one of two ways:

- **Sign in with `ant auth login`**: no key to store. Install Anthropic's CLI
  with `brew install anthropics/tap/ant`, run `ant auth login`, and approve in the
  browser. No restart needed.
- **Put an API key in `.env`**: this works whether you start Job Quest from a
  terminal or by double-clicking `Job Quest.command`.
  1. Create a key at <https://platform.claude.com/keys/api-keys>.
  2. Copy the template and lock it down:
     ```sh
     cp .env.example .env
     chmod 600 .env
     ```
  3. Open `.env` and paste your key after `ANTHROPIC_API_KEY=`.
  4. Restart `serve.py`. Its startup lines should include
     `.env -> ANTHROPIC_API_KEY` and `alchemy -> … (ready, model …)`.

Either way, usage is billed to your Anthropic Console account, which is separate
from a claude.ai subscription.

Good to know:

- **Keep the key out of git.** `.env` is gitignored wherever it sits, `tracker/`
  included, and `serve.py` never serves it. Never put a real key in
  `.env.example`. As a backstop, the deploy workflow refuses to publish if a
  `.env` file or anything shaped like an Anthropic key is committed. If that
  ever happens, revoke the key in the Console: by then it is already public, and
  deleting the commit doesn't undo that.
- **What wins:** a variable exported in your terminal beats `.env`, and any API
  key beats `ant auth login`.
- **Avoid exporting the key from `~/.zshrc`** (or another shell profile). Every
  program you start from a terminal would see it, including other tools that read
  `ANTHROPIC_API_KEY`. Claude Code is one of them, and can switch its billing to
  that key. `.env` keeps the key to Job Quest alone.
- **The model** is `claude-opus-5-5`. Set `JOBQUEST_MODEL` in `.env` to use
  another one. Requests opt into Anthropic's server-side refusal fallback, so a
  request a safety filter declines is retried on a fallback model.
- **The public demo can't write letters**, and no `.env` file or GitHub secret
  can change that. GitHub Pages serves plain files that anyone can download, so
  any key built into the page would be public, and the page has no access to your
  documents. To write letters, run Job Quest on your machine. (CI needs no key
  either: its tests use a fake Claude client.)

Each letter sends the ticked documents, the recipient and your ingredients to the
API. The documents go first and are cached for a few minutes, so brewing again
or refining soon after costs less. Nothing else leaves your machine. The
station's own routes only answer this app: requests from other sites or host
names are refused.

## The CSV format

26 columns, defined in `job_pipeline/build_outputs.py`. Only `Job Name`,
`Company` and `Job Key` really matter; everything else degrades gracefully, and
unscored rows just show an `UNRANKED` tag.

`Rank`, `Job Name`, `Company`, `Location`, `Work Mode`, `Locations Listed`,
`Overall Ranking`, `My Interest Score`, `Their Fit Score`, `Summary`,
`Why It's a Good Fit`, `How to Improve Fit`, `Compensation`,
`Interview Question 1–3`, `Seniority`, `Department`, `Date Posted`,
`First Seen`, `New This Week`, `Job Posting URL`, `Application URL`,
`Analysis Status`, `Last Analyzed`, `Job Key`

`Job Key` is the stable identity your progress is filed under, so it must not
change between runs. Leave `Job Posting URL` and `Application URL` empty and
that posting gets the "no posting available" popup.

## Regenerating the demo data

```sh
python3 tools/make_demo_data.py
```

Writes `demo_data/*.demo.csv` and `tracker/demo/jobs.json`. Output is
deterministic, so re-running it produces no diff. The CI workflow fails the
build if the committed demo data doesn't match the generator, or if any demo
posting has a live URL.

To check the demo-mode wiring itself (fallback, popup, and that real URLs still
open), run the front-end tests — no browser or dependencies needed:

```sh
node tools/test_demo_mode.mjs
```

The Alchemy Station has its own tests, again with no dependencies. The Python
ones replace Claude with a fake client, so they need no SDK, key or network:

```sh
python3 tools/test_alchemy.py
node tools/test_alchemy_ui.mjs
```

## What stays private

`.gitignore` keeps your actual job search out of the repo:

- `postings.csv`, `postings_overflow.csv` — your real postings
- `job_tracker_state.json` (+ backup) — your statuses, notes and XP
- `job_pipeline/candidate_profile.md` — your background
- `job_pipeline/data/` — pipeline working files and the analysis cache
- `Resources/` — resume and personal documents
- `alchemy_state.json` (+ backup) — your ingredients, current draft and saved letters
- `.env` — your Anthropic API key, if you use one (`.env.example` is the template)

There are no API keys anywhere in this project. The job-board endpoints are
public, and the analysis step runs in whatever model client you already use.
The Alchemy Station reads credentials at runtime from your gitignored `.env`,
your environment or `ant auth login`, and never writes them anywhere.

## Layout

```
serve.py                  localhost server + JSON API (stdlib only)
alchemy.py                cover-letter back end: documents → prompt → Claude
Job Quest.command         double-click launcher for macOS
.env.example              template for .env (API key for the Alchemy Station)
tracker/                  the app — published to GitHub Pages as the demo
  index.html, app.js, app.css
  alchemy.html, .js, .css the Alchemy Station (cover-letter builder)
  demo/jobs.json          bundled demo dataset (generated)
job_pipeline/             scrape, score and build the CSVs
demo_data/                demo postings as CSV (generated)
tools/make_demo_data.py   the demo data generator
tools/test_demo_mode.mjs  front-end tests for the demo fallback + popup
tools/test_alchemy.py     back-end tests for the Alchemy Station
tools/test_alchemy_ui.mjs front-end tests for the Alchemy Station
```

## License

MIT — see [LICENSE](LICENSE).
