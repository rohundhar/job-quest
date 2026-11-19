#!/usr/bin/env python3
"""Step 1 of the weekly job-search update.

Pulls every company board listed in companies.json (Greenhouse, Ashby, Lever public APIs),
keeps roles in NYC or US-remote whose titles match config.json, pre-scores them, and writes
batches of not-yet-analyzed postings to data/to_analyze/ for the AI analysis step.

Usage: python3 fetch_and_filter.py            (normal run)
       python3 fetch_and_filter.py --probe acme acme-ai   (check which ATS hosts a company board)
"""
import concurrent.futures as cf
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

PIPE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(PIPE, "data")
BATCH_DIR = os.path.join(DATA, "to_analyze")
TODAY = dt.date.today().isoformat()

URLS = {
    "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true",
    "ashby": "https://api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true",
    "lever": "https://api.lever.co/v0/postings/{slug}?mode=json",
}


def load_json(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default


def save_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def get_json(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "job-search-pipeline/1.0", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                raise
            last = e
        except Exception as e:  # network hiccup, proxy refusal, bad JSON
            last = e
        time.sleep(2 * (i + 1))
    raise last


TAG_RE = re.compile(r"<[^>]+>")
WS_RE = re.compile(r"[ \t\r\f\v]+")


def html_to_text(s):
    if not s:
        return ""
    s = html.unescape(html.unescape(s))
    s = re.sub(r"(?i)<\s*(br|/p|/li|/h\d|/div)\s*/?>", "\n", s)
    s = re.sub(r"(?i)<\s*li[^>]*>", "\n- ", s)
    s = TAG_RE.sub(" ", s)
    s = html.unescape(s)
    s = WS_RE.sub(" ", s)
    s = re.sub(r"\n\s*\n+", "\n", s)
    return s.strip()


MONEY_RE = re.compile(r"[$€£]\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]?(?:\s*(?:-|–|—|to)\s*[$€£]?\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]?)?(?:\s*(?:USD|CAD|EUR|GBP))?")


def money_hint(text):
    hits = []
    for m in MONEY_RE.finditer(text or ""):
        s = m.group(0).strip()
        nums = [float(n.replace(",", "")) for n in re.findall(r"\d[\d,]*(?:\.\d+)?", s)]
        big = any(n >= 30000 for n in nums) or re.search(r"\d\s?[kK]\b", s)
        if big and s not in hits:
            hits.append(s)
        if len(hits) >= 3:
            break
    return "; ".join(hits)


# ---------- location ----------
NYC_RE = re.compile(r"new york|\bnyc\b|manhattan|brooklyn|\bny\b", re.I)
REMOTE_RE = re.compile(r"remote|anywhere|distributed", re.I)
US_RE = re.compile(r"united states|\busa?\b|u\.s\.|north america|americas", re.I)
NON_US_RE = re.compile(r"germany|australia|india|singapore|emea|europe|buenos aires|japan|canada|ireland|united kingdom|\buk\b|london|china|international|estonia|south africa|brazil|s[ãa]o paulo|mexico|latam|apac|france|paris|spain|poland|netherlands|israel|korea|seoul|tokyo|ontario|vancouver|toronto|montreal|sydney|dublin|berlin|munich|amsterdam|stockholm|sweden|zurich|switzerland|bangalore|bengaluru|warsaw|lisbon|portugal|madrid|barcelona|milan|italy|denmark|copenhagen|finland|helsinki|norway|oslo|austria|vienna|belgium|brussels|czech|prague|romania|greece|turkey|dubai|uae|saudi|philippines|vietnam|indonesia|thailand|malaysia|hong kong|taiwan|new zealand|argentina|chile|colombia|peru|costa rica|nigeria|kenya|egypt|pakistan", re.I)
STATE_LOCK_RE = re.compile(r"remote\s*[-(:,]?\s*\(?\s*(california|oregon|washington|texas|colorado|georgia|illinois|west coast|san francisco|bay area|seattle|boston|massachusetts|missouri|ohio|pennsylvania|florida|arizona|utah|north carolina|virginia|michigan|minnesota|central|southeast|southwest|midwest)", re.I)
BARE_US_RE = re.compile(r"^\s*(united states|usa|us|u\.s\.|north america|(north|south)?east(ern)? - united states|east coast|eastern us)\s*(\(remote\))?\s*$", re.I)


def classify_token(tok):
    t = tok.strip()
    if not t:
        return None
    if NYC_RE.search(t):
        return "nyc"
    if REMOTE_RE.search(t):
        if NON_US_RE.search(t) and not US_RE.search(t):
            return "non_us"
        if STATE_LOCK_RE.search(t) and not re.search(r"remote\s*[-(,:]?\s*\(?\s*(us|usa|united states)\b", t, re.I):
            return "us_other"
        return "us_remote"
    if BARE_US_RE.match(t):
        return "us_remote"
    if NON_US_RE.search(t):
        return "non_us"
    return "other"


def classify_location(loc_text, workplace="", country=""):
    toks = re.split(r"[;|/]| or |\n", loc_text or "")
    kinds = [k for k in (classify_token(t) for t in toks) if k]
    if "nyc" in kinds:
        return "NYC"
    if "us_remote" in kinds:
        return "US Remote"
    if workplace.lower() == "remote" and "non_us" not in kinds and (not country or US_RE.search(country)):
        if all(k in ("other", "us_remote") for k in kinds) or not kinds:
            return "US Remote"
    return None


def work_mode(loc_text, workplace):
    w = (workplace or "").lower().replace("-", "").replace(" ", "")
    if w in ("remote",):
        return "Remote"
    if w == "hybrid":
        return "Hybrid"
    if w == "onsite":
        return "On-site"
    lt = (loc_text or "").lower()
    if "hybrid" in lt:
        return "Hybrid"
    if "remote" in lt:
        return "Remote-friendly"
    return "Not specified"


# ---------- normalizers ----------
def norm_greenhouse(co, j):
    out = []
    for x in j.get("jobs", []):
        offices = "; ".join(filter(None, [o.get("location") or o.get("name") for o in x.get("offices") or []]))
        loc = (x.get("location") or {}).get("name") or ""
        locs = loc if loc else offices
        text = html_to_text(x.get("content"))
        out.append({
            "id": str(x.get("id")), "title": (x.get("title") or "").strip(), "locations": locs.strip(),
            "loc_for_class": f"{loc}; {offices}", "workplace": "", "country": "",
            "department": ", ".join(d.get("name", "") for d in x.get("departments") or [] if d.get("name")),
            "url": x.get("absolute_url"), "apply_url": x.get("absolute_url"),
            "posted": (x.get("first_published") or x.get("updated_at") or "")[:10],
            "comp_hint": money_hint(text), "description": text, "employment": "",
        })
    return out


def norm_ashby(co, j):
    out = []
    for x in j.get("jobs", []):
        if x.get("isListed") is False:
            continue
        locs = [x.get("location")] + [s.get("location") for s in x.get("secondaryLocations") or []]
        locs = "; ".join(dict.fromkeys(l for l in locs if l))
        comp = x.get("compensation") or {}
        hint = comp.get("compensationTierSummary") or comp.get("scrapeableCompensationSalarySummary") or ""
        text = x.get("descriptionPlain") or html_to_text(x.get("descriptionHtml"))
        if not hint:
            hint = money_hint(text)
        country = (((x.get("address") or {}).get("postalAddress") or {}).get("addressCountry")) or ""
        out.append({
            "id": x.get("id"), "title": (x.get("title") or "").strip(), "locations": locs,
            "loc_for_class": locs, "workplace": x.get("workplaceType") or "", "country": country,
            "department": " / ".join(filter(None, [x.get("department"), x.get("team")])),
            "url": x.get("jobUrl"), "apply_url": x.get("applyUrl") or x.get("jobUrl"),
            "posted": (x.get("publishedAt") or "")[:10], "comp_hint": hint,
            "description": text, "employment": x.get("employmentType") or "",
        })
    return out


def norm_lever(co, j):
    out = []
    for x in j if isinstance(j, list) else []:
        cat = x.get("categories") or {}
        locs = [cat.get("location")] + list(cat.get("allLocations") or [])
        locs = "; ".join(dict.fromkeys(l for l in locs if l))
        parts = [x.get("descriptionPlain") or ""]
        for l in x.get("lists") or []:
            parts.append(f"{l.get('text', '')}:\n{html_to_text(l.get('content'))}")
        parts.append(x.get("additionalPlain") or "")
        text = "\n".join(p for p in parts if p).strip()
        sr = x.get("salaryRange") or {}
        hint = ""
        if sr.get("min") or sr.get("max"):
            hint = f"{sr.get('currency', '')} {sr.get('min', '?'):,}–{sr.get('max', '?'):,} {sr.get('interval', '')}".strip() if isinstance(sr.get("min"), (int, float)) and isinstance(sr.get("max"), (int, float)) else str(sr)
        hint = hint or (x.get("salaryDescriptionPlain") or "").strip()[:200] or money_hint(text)
        created = x.get("createdAt")
        out.append({
            "id": x.get("id"), "title": (x.get("text") or "").strip(), "locations": locs,
            "loc_for_class": locs, "workplace": x.get("workplaceType") or "", "country": x.get("country") or "",
            "department": " / ".join(filter(None, [cat.get("department"), cat.get("team")])),
            "url": x.get("hostedUrl"), "apply_url": x.get("applyUrl") or x.get("hostedUrl"),
            "posted": dt.datetime.utcfromtimestamp(created / 1000).date().isoformat() if created else "",
            "comp_hint": hint, "description": text, "employment": cat.get("commitment") or "",
        })
    return out


NORMALIZE = {"greenhouse": norm_greenhouse, "ashby": norm_ashby, "lever": norm_lever}


# ---------- pre-score ----------
STRONG = re.compile(r"product manag|product lead|\bPM\b|forward[- ]?deployed|deployment strateg|deployment lead|deployed (engineer|staff|strategist)|ai strategist|mobile|\bios\b|android|react native|full[- ]?stack|product engineer|front[- ]?end|applied ai|growth|founding engineer|lifecycle|monetization", re.I)
MEDIUM = re.compile(r"solutions? (architect|engineer)|strateg|business operations|bizops|chief of staff|technical program|partnership|business development|developer relations|devrel|software engineer|member of (technical|product|deployed) staff|gtm engineer|engineering manager|corporate development|special projects|strategic projects|activation|ai success|ai outcomes|technical deployment|venture|startup", re.I)
DOMAIN = re.compile(r"health|life sciences|education|learning|consumer|startup|japan|apac|climate|sustainab|agri|food|wellness|sleep", re.I)
TOO_SENIOR = re.compile(r"\b(vp|vice president|chief (?!of staff)|cxo|cto|cfo|head of|director|general manager)\b", re.I)
STAFF = re.compile(r"\b(staff|principal|sr\.? staff|senior staff|distinguished)\b", re.I)
JUNIOR = re.compile(r"new grad|entry[- ]level|junior", re.I)


def prescore(job, ctype):
    t = job["title"]
    s = 0
    if STRONG.search(t):
        s += 40
    elif MEDIUM.search(t):
        s += 28
    else:
        s += 12
    if DOMAIN.search(t + " " + job.get("department", "")):
        s += 6
    s += 20 if job["location_class"] == "NYC" else 10
    s += 10 if ctype == "core_ai" else 5
    if TOO_SENIOR.search(t):
        s -= 15
    elif STAFF.search(t):
        s -= 5
    if JUNIOR.search(t):
        s -= 4
    return s


def title_key(t):
    t = t.lower()
    t = re.sub(r"\((nyc|new york|sf|remote|us|usa|hybrid)[^)]*\)", "", t)
    t = re.sub(r"[-–—,]\s*(nyc|new york( city)?|ny|sf|san francisco|remote|us|usa|east|seattle)\s*$", "", t.strip())
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def probe(slugs):
    for s in slugs:
        for ats, tmpl in URLS.items():
            try:
                j = get_json(tmpl.format(slug=s), tries=1)
                n = len(j if isinstance(j, list) else j.get("jobs", []))
                if n:
                    print(f"{s}: {ats} ({n} jobs)")
            except Exception:
                pass


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--probe":
        probe(sys.argv[2:])
        return
    cfg = load_json(os.path.join(PIPE, "config.json"), {})
    companies = load_json(os.path.join(PIPE, "companies.json"), {}).get("companies", [])
    inc = re.compile(cfg["title_include_regex"], re.I)
    exc = re.compile(cfg["title_exclude_regex"], re.I)
    os.makedirs(BATCH_DIR, exist_ok=True)
    for f in os.listdir(BATCH_DIR):
        os.remove(os.path.join(BATCH_DIR, f))

    def pull(co):
        return co, get_json(URLS[co["ats"]].format(slug=co["slug"]))

    report = {"date": TODAY, "companies": {}, "errors": {}}
    raw_total, cands = 0, []
    with cf.ThreadPoolExecutor(max_workers=12) as ex:
        futs = [ex.submit(pull, co) for co in companies]
        for fut in cf.as_completed(futs):
            try:
                co, j = fut.result()
            except Exception as e:
                idx = futs.index(fut)
                report["errors"][companies[idx]["name"]] = f"{type(e).__name__}: {e}"[:300]
                continue
            jobs = NORMALIZE[co["ats"]](co, j)
            raw_total += len(jobs)
            kept = 0
            for jb in jobs:
                if re.search(r"intern|temporary|contract|scholarship", jb.get("employment", ""), re.I):
                    continue
                if not inc.search(jb["title"]) or exc.search(jb["title"]):
                    continue
                lc = classify_location(jb["loc_for_class"], jb["workplace"], jb["country"])
                if not lc:
                    continue
                jb.update({
                    "key": f"{co['ats']}:{co['slug']}:{jb['id']}", "company": co["name"],
                    "company_type": co.get("type", "core_ai"), "location_class": lc,
                    "work_mode": work_mode(jb["loc_for_class"], jb["workplace"]),
                })
                jb["prescore"] = prescore(jb, jb["company_type"])
                cands.append(jb)
                kept += 1
            report["companies"][co["name"]] = {"total": len(jobs), "kept": kept}

    if raw_total == 0:
        save_json(os.path.join(DATA, "fetch_report.json"), report)
        print("ERROR: no postings fetched. Job-board sites are probably blocked from this machine.")
        print(json.dumps(report["errors"], indent=1)[:3000])
        sys.exit(2)

    # de-duplicate the same role posted for several locations: keep NYC first, then newest
    cands.sort(key=lambda j: j.get("posted") or "", reverse=True)
    cands.sort(key=lambda j: j["location_class"] != "NYC")
    seen_titles, deduped = set(), []
    for j in cands:
        tk = (j["company"], title_key(j["title"]))
        if tk in seen_titles:
            continue
        seen_titles.add(tk)
        deduped.append(j)
    cands = deduped

    seen = load_json(os.path.join(DATA, "seen.json"), {})
    for j in cands:
        seen.setdefault(j["key"], TODAY)
        j["first_seen"] = seen[j["key"]]
    save_json(os.path.join(DATA, "seen.json"), seen)

    analyzed = set()
    ap = os.path.join(DATA, "analyses.jsonl")
    if os.path.exists(ap):
        with open(ap, encoding="utf-8") as f:
            for line in f:
                try:
                    analyzed.add(json.loads(line)["key"])
                except Exception:
                    pass

    cands.sort(key=lambda j: (-j["prescore"], j["location_class"] != "NYC", j["company"], j["title"]))
    pool = cands[: cfg.get("analysis_pool_size", 450)]
    todo = [j for j in pool if j["key"] not in analyzed][: cfg.get("max_new_analyses_per_run", 400)]

    maxc = cfg.get("description_max_chars", 7000)
    bs = cfg.get("batch_size", 20)
    fields = ["key", "company", "company_type", "title", "location_class", "locations", "work_mode", "department", "comp_hint", "url"]
    for i in range(0, len(todo), bs):
        batch = []
        for j in todo[i:i + bs]:
            item = {k: j.get(k, "") for k in fields}
            item["description"] = (j.get("description") or "")[:maxc]
            batch.append(item)
        save_json(os.path.join(BATCH_DIR, f"batch_{i // bs + 1:03d}.json"), batch)

    meta_fields = fields + ["apply_url", "posted", "first_seen", "prescore"]
    save_json(os.path.join(DATA, "live_candidates.json"), [{k: j.get(k, "") for k in meta_fields} for j in cands])
    report.update({"raw_postings": raw_total, "candidates": len(cands), "pool": len(pool),
                   "already_analyzed_live": sum(1 for j in cands if j["key"] in analyzed),
                   "to_analyze": len(todo), "batches": (len(todo) + bs - 1) // bs})
    save_json(os.path.join(DATA, "fetch_report.json"), report)
    print(json.dumps({k: v for k, v in report.items() if k != "companies"}, indent=1))


if __name__ == "__main__":
    main()
