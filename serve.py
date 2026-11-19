#!/usr/bin/env python3
"""
JOB QUEST -- local server for the job-posting tracker.

    python3 serve.py            # serve on 127.0.0.1:8777 and open a browser
    python3 serve.py 9000       # pick a different port
    python3 serve.py --no-open  # don't open a browser

Reads postings.csv / postings_overflow.csv fresh on every request, so the
weekly scheduled task can rewrite them underneath this with no consequence.
Your own data (statuses, notes, saved filters, XP) lives in
job_tracker_state.json and is never touched by that task.

Standard library only. Binds to localhost only.
"""

import csv
import json
import os
import shutil
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.join(ROOT, "tracker")
STATE_PATH = os.path.join(ROOT, "job_tracker_state.json")
BACKUP_PATH = os.path.join(ROOT, "job_tracker_state.backup.json")

SOURCES = [
    ("postings.csv", "ranked"),
    ("postings_overflow.csv", "overflow"),
]

# Used only when neither real CSV is present -- e.g. a fresh clone of the public
# repo, where the real postings are gitignored. Keeps the same roster labels.
DEMO_SOURCES = [
    (os.path.join("demo_data", "postings.demo.csv"), "ranked"),
    (os.path.join("demo_data", "postings_overflow.demo.csv"), "overflow"),
]

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}

EMPTY_STATE = {
    "version": 1,
    "jobs": {},
    "savedFilters": [],
    "profile": {"opened": 0, "achievements": [], "appliedDates": []},
}

_state_lock = threading.Lock()


def active_sources():
    """Real postings when present, otherwise the bundled demo set."""
    if any(os.path.exists(os.path.join(ROOT, name)) for name, _ in SOURCES):
        return SOURCES, False
    if all(os.path.exists(os.path.join(ROOT, name)) for name, _ in DEMO_SOURCES):
        return DEMO_SOURCES, True
    return SOURCES, False


def load_jobs():
    """Parse both CSVs into one list of dicts. Missing files are skipped."""
    jobs = []
    sources, is_demo = active_sources()
    meta = {"files": [], "missing": [], "demo": is_demo}
    for filename, source in sources:
        path = os.path.join(ROOT, filename)
        if not os.path.exists(path):
            meta["missing"].append(filename)
            continue
        with open(path, newline="", encoding="utf-8-sig") as fh:
            rows = list(csv.DictReader(fh))
        for row in rows:
            row = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
            key = row.get("Job Key") or "%s:%s:%s" % (
                source,
                row.get("Company", ""),
                row.get("Job Name", ""),
            )
            row["_key"] = key
            row["_source"] = source
            jobs.append(row)
        meta["files"].append(
            {
                "name": filename,
                "source": source,
                "count": len(rows),
                "modified": os.path.getmtime(path),
            }
        )
    return jobs, meta


def read_state():
    if not os.path.exists(STATE_PATH):
        return json.loads(json.dumps(EMPTY_STATE))
    try:
        with open(STATE_PATH, encoding="utf-8") as fh:
            state = json.load(fh)
    except (ValueError, OSError) as exc:
        sys.stderr.write("! could not read state (%s); starting fresh\n" % exc)
        return json.loads(json.dumps(EMPTY_STATE))
    for key, default in EMPTY_STATE.items():
        state.setdefault(key, json.loads(json.dumps(default)))
    return state


def write_state(state):
    """Write atomically, keeping one rolling backup of the previous version."""
    with _state_lock:
        if os.path.exists(STATE_PATH):
            try:
                shutil.copy2(STATE_PATH, BACKUP_PATH)
            except OSError:
                pass
        tmp = STATE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(state, fh, indent=2, ensure_ascii=False)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, STATE_PATH)


class Handler(BaseHTTPRequestHandler):
    server_version = "JobQuest/1.0"

    def log_message(self, fmt, *args):  # quieter console
        try:
            line = fmt % args
        except Exception:
            line = fmt
        if "/api/state" in line:  # the state PUTs are frequent and uninteresting
            return
        sys.stderr.write("  %s\n" % line)

    # -- helpers ---------------------------------------------------------
    def send_json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path):
        ext = os.path.splitext(path)[1].lower()
        try:
            with open(path, "rb") as fh:
                body = fh.read()
        except OSError:
            self.send_error(404, "Not found")
            return
        self.send_response(200)
        self.send_header("Content-Type", CONTENT_TYPES.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def resolve(self, url_path):
        """Map a URL path to a file inside tracker/, refusing to escape it."""
        rel = url_path.lstrip("/") or "index.html"
        candidate = os.path.realpath(os.path.join(WEB_DIR, rel))
        if candidate != os.path.realpath(WEB_DIR) and not candidate.startswith(
            os.path.realpath(WEB_DIR) + os.sep
        ):
            return None
        if os.path.isdir(candidate):
            candidate = os.path.join(candidate, "index.html")
        return candidate if os.path.isfile(candidate) else None

    # -- routes ----------------------------------------------------------
    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/api/jobs":
            jobs, meta = load_jobs()
            self.send_json({"jobs": jobs, "meta": meta})
            return
        if path == "/api/state":
            self.send_json(read_state())
            return
        if path == "/api/resume":
            pdf = os.path.join(ROOT, "Resources", "ResumeOnePager.pdf")
            if os.path.isfile(pdf):
                self.send_response(200)
                self.send_header("Content-Type", "application/pdf")
                self.end_headers()
                with open(pdf, "rb") as fh:
                    shutil.copyfileobj(fh, self.wfile)
            else:
                self.send_error(404, "No resume found")
            return
        target = self.resolve(path)
        if target:
            self.send_file(target)
        else:
            self.send_error(404, "Not found")

    def do_PUT(self):
        if self.path.split("?", 1)[0] != "/api/state":
            self.send_error(404, "Not found")
            return
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > 20 * 1024 * 1024:
            self.send_json({"ok": False, "error": "bad payload size"}, 400)
            return
        raw = self.rfile.read(length)
        try:
            state = json.loads(raw.decode("utf-8"))
        except ValueError as exc:
            self.send_json({"ok": False, "error": str(exc)}, 400)
            return
        if not isinstance(state, dict):
            self.send_json({"ok": False, "error": "state must be an object"}, 400)
            return
        write_state(state)
        self.send_json({"ok": True, "savedAt": os.path.getmtime(STATE_PATH)})

    do_POST = do_PUT


def main():
    args = [a for a in sys.argv[1:]]
    auto_open = "--no-open" not in args
    ports = [int(a) for a in args if a.isdigit()]
    port = ports[0] if ports else 8777

    if not os.path.isdir(WEB_DIR):
        sys.exit("! missing %s -- the tracker/ folder should sit next to serve.py" % WEB_DIR)

    jobs, meta = load_jobs()
    for missing in meta["missing"]:
        sys.stderr.write("! %s not found; continuing without it\n" % missing)

    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    except OSError as exc:
        sys.exit("! could not bind port %d (%s). Try: python3 serve.py %d" % (port, exc, port + 1))

    url = "http://127.0.0.1:%d/" % port
    print("")
    print("  +------------------------------------------+")
    print("  |            J O B   Q U E S T             |")
    print("  +------------------------------------------+")
    print("   %d postings loaded (%s)" % (len(jobs), ", ".join(
        "%s: %d" % (f["source"], f["count"]) for f in meta["files"]) or "none"))
    if meta.get("demo"):
        print("   DEMO DATA      -> invented postings from demo_data/ (no real listings,")
        print("                     and the apply buttons show a popup instead of opening)")
    print("   your progress -> %s" % STATE_PATH)
    print("   serving        -> %s" % url)
    print("   press Ctrl+C to stop")
    print("")

    if auto_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  saved and stopped. GG.\n")
        httpd.server_close()


if __name__ == "__main__":
    main()
