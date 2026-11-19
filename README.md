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
- **Stays on your machine.** The server binds to `127.0.0.1` only. Nothing is
  uploaded anywhere.

## Quick start

No dependencies, no build step — Python 3 and a browser are all you need.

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

## What stays private

`.gitignore` keeps your actual job search out of the repo:

- `postings.csv`, `postings_overflow.csv` — your real postings
- `job_tracker_state.json` (+ backup) — your statuses, notes and XP
- `job_pipeline/candidate_profile.md` — your background
- `job_pipeline/data/` — pipeline working files and the analysis cache
- `Resources/` — resume and personal documents

There are no API keys anywhere in this project. The job-board endpoints are
public, and the analysis step runs in whatever model client you already use.

## Layout

```
serve.py                  localhost server + JSON API (stdlib only)
Job Quest.command         double-click launcher for macOS
tracker/                  the app — published to GitHub Pages as the demo
  index.html, app.js, app.css
  demo/jobs.json          bundled demo dataset (generated)
job_pipeline/             scrape, score and build the CSVs
demo_data/                demo postings as CSV (generated)
tools/make_demo_data.py   the demo data generator
tools/test_demo_mode.mjs  front-end tests for the demo fallback + popup
```

## License

MIT — see [LICENSE](LICENSE).
