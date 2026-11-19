# Weekly AI job search: how it works

A scheduled task runs every **Sunday at about 7:30 pm ET**. It refreshes `postings.csv` and `postings_overflow.csv` in the project root. Your computer needs to be on with the Claude desktop app open at that time.

## What each run does
1. **Fetch:** pulls every open role from the companies in `companies.json` through their public Greenhouse, Ashby or Lever job boards. It may also add a few newly found AI companies.
2. **Filter:** keeps roles in NYC or remote within the US whose titles match `config.json`, then gives each a quick pre-screen score.
3. **Analyze:** for the top roles not analyzed yet (up to 450 tracked), Claude reads the full posting and writes a summary, two scores, reasons it fits, ways to improve your fit, compensation and three interview questions. It follows `analysis_instructions.md` and your `candidate_profile.md`.
4. **Rank and write:**
   - **Overall Ranking** = 75% *My Interest Score* + 25% *Their Fit Score*.
   - `postings.csv` holds the top 300 open roles.
   - `postings_overflow.csv` holds everything else that passed the filters, including roles not analyzed yet.
   - Roles that disappear from the job boards are logged in `data/closed_postings.csv`.

Analyses are cached in `data/analyses.jsonl`, so each week only new roles are analyzed.

## Things you can change
| Want to… | Edit |
|---|---|
| Change the 75/25 weighting, list size (300) or how many roles get analyzed | `config.json` |
| Add or remove companies | `companies.json` (needs the ATS type and board slug) |
| Change what roles count, or your background and preferences | `config.json` title patterns, `candidate_profile.md` |
| Change how roles are scored, or the output wording | `analysis_instructions.md` |
| Re-score everything after a big profile change | delete `data/analyses.jsonl` |

## CSV columns
Rank, Job Name, Company, Location (NYC / US Remote), Work Mode, Locations Listed, Overall Ranking, My Interest Score, Their Fit Score, Summary, Why It's a Good Fit, How to Improve Fit, Compensation, Interview Question 1–3, Seniority, Department, Date Posted, First Seen, New This Week, Job Posting URL, Application URL, Analysis Status, Last Analyzed, Job Key.

## Requirements
The job-board sites must be allowed in claude.ai under Settings → Capabilities: `boards-api.greenhouse.io`, `api.ashbyhq.com` and `api.lever.co`.
