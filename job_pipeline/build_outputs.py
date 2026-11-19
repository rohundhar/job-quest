#!/usr/bin/env python3
"""Step 3 of the weekly job-search update.

Merges new analyses (data/analysis_out/*.jsonl) into the cache (data/analyses.jsonl), joins them
with this week's live postings, ranks by the weighted score in config.json, and writes:
  ../postings.csv            top N best-matched live roles (N = postings_target)
  ../postings_overflow.csv   every other live role that passed the filters
  data/closed_postings.csv   roles that dropped off the boards since the last run (appended)
  data/run_summary.json      counts and the top new roles for the weekly message
"""
import csv
import datetime as dt
import glob
import json
import os

PIPE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(PIPE)
DATA = os.path.join(PIPE, "data")
TODAY = dt.date.today()

COLUMNS = [
    "Rank", "Job Name", "Company", "Location", "Work Mode", "Locations Listed",
    "Overall Ranking", "My Interest Score", "Their Fit Score",
    "Summary", "Why It's a Good Fit", "How to Improve Fit", "Compensation",
    "Interview Question 1", "Interview Question 2", "Interview Question 3",
    "Seniority", "Department", "Date Posted", "First Seen", "New This Week",
    "Job Posting URL", "Application URL", "Analysis Status", "Last Analyzed", "Job Key",
]
REQUIRED = ["key", "summary", "my_interest_score", "their_fit_score", "fit_reasons", "improve_fit", "compensation", "interview_questions"]


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def valid(a):
    try:
        if any(k not in a for k in REQUIRED):
            return False
        a["my_interest_score"] = max(0, min(100, float(a["my_interest_score"])))
        a["their_fit_score"] = max(0, min(100, float(a["their_fit_score"])))
        q = a["interview_questions"]
        if isinstance(q, str):
            q = [s.strip() for s in q.split("\n") if s.strip()]
        a["interview_questions"] = (list(q) + ["", "", ""])[:3]
        return bool(a["summary"])
    except Exception:
        return False


def main():
    cfg = load_json(os.path.join(PIPE, "config.json"), {})
    w_i = float(cfg.get("weights", {}).get("my_interest", 0.75))
    w_f = float(cfg.get("weights", {}).get("their_fit", 0.25))
    target = int(cfg.get("postings_target", 300))

    # 1) merge cache + new analyses
    cache, bad = {}, 0
    ap = os.path.join(DATA, "analyses.jsonl")
    if os.path.exists(ap):
        with open(ap, encoding="utf-8") as f:
            for line in f:
                try:
                    a = json.loads(line)
                    cache[a["key"]] = a
                except Exception:
                    pass
    new_count = 0
    out_dir = os.path.join(DATA, "analysis_out")
    for p in sorted(glob.glob(os.path.join(out_dir, "*.jsonl"))):
        with open(p, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    a = json.loads(line)
                except Exception:
                    bad += 1
                    continue
                if not valid(a):
                    bad += 1
                    continue
                a["analyzed_on"] = TODAY.isoformat()
                cache[a["key"]] = a
                new_count += 1

    live = load_json(os.path.join(DATA, "live_candidates.json"), [])
    live_keys = {j["key"] for j in live}
    keep_days = int(cfg.get("drop_cached_analyses_after_days", 120))
    cutoff = (TODAY - dt.timedelta(days=keep_days)).isoformat()
    cache = {k: a for k, a in cache.items() if k in live_keys or a.get("analyzed_on", "") >= cutoff}
    tmp = ap + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        for a in cache.values():
            f.write(json.dumps(a, ensure_ascii=False) + "\n")
    os.replace(tmp, ap)
    for p in glob.glob(os.path.join(out_dir, "*.jsonl")):
        os.remove(p)

    # 2) rank
    rows_an, rows_un = [], []
    first_run = not os.path.exists(os.path.join(DATA, "run_summary.json"))
    week_ago = "9999" if first_run else (TODAY - dt.timedelta(days=6)).isoformat()
    for j in live:
        a = cache.get(j["key"])
        base = {
            "Job Name": j["title"], "Company": j["company"], "Location": j["location_class"],
            "Work Mode": j.get("work_mode", ""), "Locations Listed": j.get("locations", ""),
            "Department": j.get("department", ""), "Date Posted": j.get("posted", ""),
            "First Seen": j.get("first_seen", ""), "New This Week": "Yes" if j.get("first_seen", "") >= week_ago else "",
            "Job Posting URL": j.get("url", ""), "Application URL": j.get("apply_url", ""), "Job Key": j["key"],
            "_prescore": j.get("prescore", 0),
        }
        if a:
            overall = round(w_i * a["my_interest_score"] + w_f * a["their_fit_score"], 1)
            q = a["interview_questions"]
            base.update({
                "Overall Ranking": overall, "My Interest Score": round(a["my_interest_score"]),
                "Their Fit Score": round(a["their_fit_score"]), "Summary": a["summary"],
                "Why It's a Good Fit": a["fit_reasons"], "How to Improve Fit": a["improve_fit"],
                "Compensation": a.get("compensation") or "Not listed",
                "Interview Question 1": q[0], "Interview Question 2": q[1], "Interview Question 3": q[2],
                "Seniority": a.get("seniority", ""), "Analysis Status": "Analyzed", "Last Analyzed": a.get("analyzed_on", ""),
            })
            rows_an.append(base)
        else:
            base.update({"Analysis Status": "Not analyzed yet (lower pre-screen score)", "Compensation": ""})
            rows_un.append(base)

    rows_an.sort(key=lambda r: (-r["Overall Ranking"], r["Location"] != "NYC", -r["Their Fit Score"]))
    rows_un.sort(key=lambda r: -r["_prescore"])
    top, overflow = rows_an[:target], rows_an[target:] + rows_un

    # 3) closed roles since last run
    prev_path = os.path.join(ROOT, "postings.csv")
    closed = []
    if os.path.exists(prev_path):
        with open(prev_path, encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                if r.get("Job Key") and r["Job Key"] not in live_keys:
                    closed.append(r)
    if closed:
        cp = os.path.join(DATA, "closed_postings.csv")
        new_file = not os.path.exists(cp)
        with open(cp, "a", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            if new_file:
                w.writerow(["Date Removed", "Company", "Job Name", "Overall Ranking", "Job Posting URL", "Job Key"])
            for r in closed:
                w.writerow([TODAY.isoformat(), r.get("Company"), r.get("Job Name"), r.get("Overall Ranking"), r.get("Job Posting URL"), r.get("Job Key")])

    # 4) write CSVs
    def write(path, rows):
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLUMNS, extrasaction="ignore")
            w.writeheader()
            for i, r in enumerate(rows, 1):
                r = dict(r)
                r["Rank"] = i
                w.writerow(r)
        os.replace(tmp, path)

    write(os.path.join(ROOT, "postings.csv"), top)
    write(os.path.join(ROOT, "postings_overflow.csv"), overflow)

    new_top = [r for r in top if r["New This Week"]]
    summary = {
        "date": TODAY.isoformat(), "live_candidates": len(live), "analyzed_live": len(rows_an),
        "new_analyses_merged": new_count, "invalid_analysis_lines": bad,
        "postings_rows": len(top), "overflow_rows": len(overflow), "closed_since_last_run": len(closed),
        "new_in_postings": len(new_top),
        "top_new": [{"rank": top.index(r) + 1, "company": r["Company"], "title": r["Job Name"], "location": r["Location"],
                     "overall": r["Overall Ranking"], "url": r["Job Posting URL"]} for r in new_top[:10]],
        "top_overall": [{"company": r["Company"], "title": r["Job Name"], "overall": r["Overall Ranking"]} for r in top[:10]],
    }
    with open(os.path.join(DATA, "run_summary.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
