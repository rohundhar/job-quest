#!/usr/bin/env python3
"""
Tests for the Alchemy Station back end (alchemy.py and its routes in serve.py).

    python3 tools/test_alchemy.py

Standard library only. The Anthropic client is replaced by a fake, so this
needs no SDK, no credentials and no network.
"""

import base64
import http.client
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import unittest
from unittest import mock
import zipfile
from http.server import ThreadingHTTPServer
from types import SimpleNamespace as NS

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
sys.path.insert(0, PROJECT)

import alchemy  # noqa: E402
import serve    # noqa: E402

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def make_docx(path, paragraphs):
    """A minimal .docx: just enough for docx_text()."""
    body = "".join(
        '<w:p><w:r><w:t xml:space="preserve">%s</w:t></w:r>%s</w:p>' % (text, extra)
        for text, extra in paragraphs
    )
    xml = '<?xml version="1.0"?><w:document xmlns:w="%s"><w:body>%s</w:body></w:document>' % (W, body)
    with zipfile.ZipFile(path, "w") as zf:
        zf.writestr("word/document.xml", xml)


def write(path, data, mode="w"):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, mode) as fh:
        fh.write(data)


class FakeStream:
    def __init__(self, events, final, on_exit):
        self.events, self.final, self.on_exit = events, final, on_exit

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.on_exit()
        return False

    def __iter__(self):
        return iter(self.events)

    def get_final_message(self):
        return self.final


class FakeClient:
    """Stands in for anthropic.Anthropic(): records the request, replays events."""

    def __init__(self, events=(), final=None, error=None):
        self.events, self.final, self.error = list(events), final, error
        self.requests, self.closed, self.stream_closed = [], False, False
        self.beta = NS(messages=NS(stream=self._stream))

    def _stream(self, **kwargs):
        self.requests.append(kwargs)
        if self.error:
            raise self.error
        return FakeStream(self.events, self.final, self._exit)

    def _exit(self):
        self.stream_closed = True

    def close(self):
        self.closed = True


def final_message(text="Dear team,", stop="end_turn", blocks=None):
    return NS(
        stop_reason=stop, stop_details=None, model="claude-opus-5-5",
        usage=NS(input_tokens=40, output_tokens=12, cache_read_input_tokens=900, cache_creation_input_tokens=0),
        content=blocks if blocks is not None else [NS(type="text", text=text)],
    )


def letter_events(*chunks):
    events = [NS(type="message_start"),
              NS(type="content_block_start", content_block=NS(type="thinking")),
              NS(type="content_block_start", content_block=NS(type="text"))]
    for chunk in chunks:
        events.append(NS(type="content_block_delta", delta=NS(type="text_delta", text=chunk)))
        # the SDK's helper stream also yields a "text" event per delta
        events.append(NS(type="text", text=chunk, snapshot=chunk))
    events.append(NS(type="message_stop"))
    return events


class ArchiveCase(unittest.TestCase):
    """Builds a throwaway project root with an archive in it."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="alchemy-test-")
        self._root, alchemy.ROOT = alchemy.ROOT, self.root
        res = os.path.join(self.root, "Resources")
        write(os.path.join(res, "Resume.pdf"), b"%PDF-1.4 fake resume", "wb")
        make_docx(os.path.join(res, "Resume.docx"), [("Same resume", "")])
        write(os.path.join(res, "Letters", "acme.md"), "Dear Acme,\nI built things.")
        write(os.path.join(res, "notes.txt"), "  ")  # empty once stripped
        write(os.path.join(res, ".DS_Store"), "junk")
        write(os.path.join(res, "~$Resume.docx"), "word lock file")
        write(os.path.join(res, "photo.png"), b"\x89PNG", "wb")
        write(os.path.join(res, "a", "b", "c", "too-deep.md"), "deep")
        write(os.path.join(self.root, "job_pipeline", "candidate_profile.md"), "# Profile\nEngineer.")
        write(os.path.join(self.root, "serve.py"), "secret = 1")

    def tearDown(self):
        alchemy.ROOT = self._root
        shutil.rmtree(self.root, ignore_errors=True)


class TestArchive(ArchiveCase):
    def test_lists_supported_documents_profile_first(self):
        docs = alchemy.list_archive()
        ids = [d["id"] for d in docs]
        self.assertEqual(ids[0], "job_pipeline/candidate_profile.md")
        self.assertEqual(docs[0]["name"], "Candidate profile")
        self.assertEqual(set(ids[1:]), {
            "Resources/Resume.pdf", "Resources/Resume.docx",
            "Resources/notes.txt", "Resources/Letters/acme.md",
        })
        kinds = {d["id"]: d["kind"] for d in docs}
        self.assertEqual(kinds["Resources/Resume.pdf"], "pdf")
        self.assertEqual(kinds["Resources/Resume.docx"], "docx")
        self.assertEqual(kinds["Resources/Letters/acme.md"], "text")

    def test_docx_beside_same_named_pdf_is_suggested_off(self):
        by_id = {d["id"]: d for d in alchemy.list_archive()}
        self.assertTrue(by_id["Resources/Resume.docx"].get("suggestSkip"))
        self.assertFalse(by_id["Resources/Resume.pdf"].get("suggestSkip"))

    def test_only_listed_ids_can_be_opened(self):
        got = alchemy.resolve_docs([
            "../serve.py", "serve.py", "/etc/passwd", "Resources/../serve.py",
            "Resources/Letters/acme.md", "Resources/Letters/acme.md", 42,
        ])
        self.assertEqual([d["id"] for d in got], ["Resources/Letters/acme.md"])
        self.assertEqual(alchemy.resolve_docs("Resources/Letters/acme.md"), [])

    def test_docx_text(self):
        path = os.path.join(self.root, "t.docx")
        make_docx(path, [("Line one", "<w:r><w:tab/><w:t>tabbed</w:t></w:r>"),
                         ("Line two", "<w:r><w:br/><w:t>broken</w:t></w:r>")])
        self.assertEqual(alchemy.docx_text(path), "Line one\ttabbed\nLine two\nbroken")

    def test_document_blocks_cache_only_the_last(self):
        blocks = alchemy.document_blocks(["Resources/Resume.pdf", "Resources/notes.txt", "Resources/Letters/acme.md"])
        # notes.txt is blank, so it is skipped rather than sent empty
        self.assertEqual(len(blocks), 2)
        pdf, md = blocks
        self.assertEqual(pdf["source"]["media_type"], "application/pdf")
        self.assertEqual(base64.b64decode(pdf["source"]["data"]), b"%PDF-1.4 fake resume")
        self.assertNotIn("\n", pdf["source"]["data"])
        self.assertNotIn("cache_control", pdf)
        self.assertEqual(md["source"], {"type": "text", "media_type": "text/plain", "data": "Dear Acme,\nI built things."})
        self.assertEqual(md["title"], "acme.md")
        self.assertEqual(md["cache_control"], {"type": "ephemeral"})
        self.assertEqual(alchemy.document_blocks([]), [])


class TestPrompt(ArchiveCase):
    RECIPE = {
        "vessel": "email", "length": "short",
        "recipient": {"name": "Jordan Lee", "title": "", "company": "Acme", "role": "PM"},
        "context": "Acme makes rockets.",
        "ingredients": [
            {"kind": "experience", "name": "Built the app", "detail": "Shipped iOS and Android.", "lead": False},
            {"kind": "tone", "name": "Casual", "detail": "Relaxed."},
            {"kind": "experience", "name": "Grew revenue", "detail": "Up 20%.", "lead": True},
            {"kind": "bogus", "name": "Ask for a call", "detail": ""},
            {"kind": "trait", "name": "", "detail": ""},
            "not a dict",
        ],
        "notes": "I'm in NYC from June.",
    }

    def test_brew_request_shape(self):
        req = alchemy.build_brew_request({"recipe": self.RECIPE, "docs": ["Resources/Letters/acme.md"], "potency": "deep"})
        self.assertEqual(req["model"], alchemy.model())
        self.assertEqual(req["betas"], ["server-side-fallback-2026-07-01"])
        self.assertEqual(req["fallbacks"], "default")
        self.assertEqual(req["thinking"], {"type": "adaptive"})
        self.assertEqual(req["output_config"], {"effort": "high"})
        self.assertEqual(req["system"], alchemy.SYSTEM_PROMPT)
        self.assertNotIn("temperature", req)
        (msg,) = req["messages"]
        self.assertEqual(msg["role"], "user")
        self.assertEqual([b["type"] for b in msg["content"]], ["document", "text"])
        self.assertIn("cache_control", msg["content"][0])

    def test_recipe_text(self):
        text = alchemy.recipe_text(self.RECIPE)
        self.assertIn("A cold email", text)
        self.assertIn("about 100 words", text)
        self.assertIn("Name: Jordan Lee", text)
        self.assertIn("Role I'm applying for: PM", text)
        self.assertNotIn("Their title", text)  # blank fields are left out
        self.assertIn("<job_and_company_context>\nAcme makes rockets.", text)
        self.assertIn("<notes>\nI'm in NYC from June.\n</notes>", text)
        # LEAD comes first within its kind; unknown kinds land in "other"
        self.assertLess(text.index("Grew revenue [LEAD]: Up 20%."), text.index("Built the app: Shipped"))
        self.assertIn("Other things to include:\n- Ask for a call", text)
        self.assertLess(text.index("Experience to draw on:"), text.index("Tone:"))

    def test_recipe_defaults(self):
        text = alchemy.recipe_text({"vessel": "sonnet", "length": "epic"})
        self.assertIn("A cover letter for a specific role. Length: about 300 words.", text)
        self.assertIn("<recipient>Not specified", text)
        self.assertIn("<ingredients>None chosen.", text)
        self.assertIn("Not specified", alchemy.recipe_text(None))

    def test_effort_levels(self):
        for potency, effort in [("quick", "low"), ("balanced", "medium"), ("deep", "high"), ("max!", "medium"), (None, "medium")]:
            req = alchemy.build_brew_request({"recipe": {}, "potency": potency})
            self.assertEqual(req["output_config"]["effort"], effort, potency)

    def test_no_docs_says_so(self):
        req = alchemy.build_brew_request({"recipe": {}})
        (text_block,) = req["messages"][0]["content"]
        self.assertIn("No documents are attached", text_block["text"])

    def test_revision_appends_turns_after_the_cacheable_prefix(self):
        req = alchemy.build_brew_request({
            "recipe": self.RECIPE, "docs": ["Resources/Letters/acme.md"],
            "revise": {"previous": "Dear Acme, hello.", "instruction": "Make it shorter"},
        })
        roles = [m["role"] for m in req["messages"]]
        self.assertEqual(roles, ["user", "assistant", "user"])
        self.assertEqual(req["messages"][1]["content"], "Dear Acme, hello.")
        self.assertIn("Make it shorter", req["messages"][2]["content"])
        with self.assertRaises(alchemy.AlchemyError) as cm:
            alchemy.build_brew_request({"recipe": {}, "revise": {"previous": "x", "instruction": "  "}})
        self.assertEqual(cm.exception.kind, "input")

    def test_distill_request(self):
        req = alchemy.build_distill_request({
            "docs": ["Resources/Letters/acme.md"], "existing": ["Built the app", 7], "focus": "growth work",
        })
        fmt = req["output_config"]["format"]
        self.assertEqual(fmt["type"], "json_schema")
        self.assertEqual(fmt["schema"], alchemy.DISTILL_SCHEMA)
        text = req["messages"][0]["content"][-1]["text"]
        self.assertIn("- Built the app", text)
        self.assertIn("Focus especially on: growth work", text)
        with self.assertRaises(alchemy.AlchemyError) as cm:
            alchemy.build_distill_request({"docs": []})
        self.assertEqual(cm.exception.kind, "input")

    def test_length_table_matches_the_page(self):
        with open(os.path.join(PROJECT, "tracker", "alchemy.js"), encoding="utf-8") as fh:
            src = fh.read()
        m = re.search(r"^const LENGTH_WORDS = (\{.*\});$", src, re.M)
        self.assertIsNotNone(m, "LENGTH_WORDS not found in alchemy.js")
        self.assertEqual(json.loads(m.group(1)), alchemy.LENGTHS)


class TestBrew(ArchiveCase):
    def setUp(self):
        ArchiveCase.setUp(self)
        self._make_client = alchemy.make_client

    def tearDown(self):
        alchemy.make_client = self._make_client
        ArchiveCase.tearDown(self)

    def run_brew(self, client, payload=None, emit=None):
        alchemy.make_client = lambda: client
        events = []
        alchemy.brew(payload or {"recipe": {}}, emit or events.append)
        return events

    def test_streams_status_text_and_done(self):
        client = FakeClient(letter_events("Dear ", "Acme,"), final_message())
        events = self.run_brew(client, {"recipe": {}, "docs": ["Resources/Letters/acme.md"]})
        self.assertEqual(events[0], {"type": "status", "phase": "thinking"})
        self.assertEqual(events[1], {"type": "status", "phase": "writing"})
        # each delta exactly once, even though the SDK also yields helper "text" events
        self.assertEqual([e["text"] for e in events if e["type"] == "text"], ["Dear ", "Acme,"])
        done = events[-1]
        self.assertEqual(done["type"], "done")
        self.assertEqual(done["stopReason"], "end_turn")
        self.assertEqual(done["usage"], {"input": 40, "output": 12, "cacheRead": 900, "cacheWrite": 0})
        self.assertTrue(client.closed)
        self.assertEqual(client.requests[0]["fallbacks"], "default")

    def test_fallback_is_announced(self):
        events = letter_events("Hi")
        events.insert(1, NS(type="content_block_start",
                            content_block=NS(type="fallback", to=NS(model="claude-opus-4-8"))))
        got = self.run_brew(FakeClient(events, final_message()))
        self.assertIn({"type": "fallback", "model": "claude-opus-4-8"}, got)

    def test_refusal_becomes_an_error(self):
        final = final_message(stop="refusal")
        final.stop_details = NS(category="cyber")
        events = self.run_brew(FakeClient(letter_events("partial"), final))
        self.assertEqual(events[-1]["type"], "error")
        self.assertEqual(events[-1]["kind"], "refusal")
        self.assertIn("cyber", events[-1]["message"])

    def test_missing_credentials_explains_setup(self):
        err = TypeError('"Could not resolve authentication method. Expected one of api_key..."')
        events = self.run_brew(FakeClient(error=err))
        self.assertEqual(events, [{"type": "error", "kind": "auth", "message": events[0]["message"]}])
        self.assertIn("ant auth login", events[0]["message"])

    def test_missing_sdk_explains_install(self):
        def no_sdk():
            raise alchemy.AlchemyError("setup", "The Anthropic SDK isn't installed.")
        alchemy.make_client = no_sdk
        events = []
        alchemy.brew({"recipe": {}}, events.append)
        self.assertEqual(events, [{"type": "error", "kind": "setup", "message": "The Anthropic SDK isn't installed."}])

    def test_bad_revision_is_an_input_error(self):
        events = self.run_brew(FakeClient(), {"recipe": {}, "revise": {"previous": "", "instruction": "x"}})
        self.assertEqual(events[0]["kind"], "input")

    def test_browser_disconnect_stops_the_stream(self):
        client = FakeClient(letter_events("a", "b"), final_message())
        seen = []

        def emit(event):
            seen.append(event)
            if event["type"] == "text":
                raise BrokenPipeError()

        alchemy.make_client = lambda: client
        with self.assertRaises(BrokenPipeError):
            alchemy.brew({"recipe": {}}, emit)
        self.assertTrue(client.stream_closed)
        self.assertTrue(client.closed)
        self.assertEqual(seen[-1], {"type": "text", "text": "a"})

    def test_distill_parses_and_cleans(self):
        payload = json.dumps({"ingredients": [
            {"kind": "experience", "name": "Grew revenue", "detail": "Up 20% in a year."},
            {"kind": "trait", "name": "Curious", "detail": "Taught myself ML."},
            {"kind": "tone", "name": "Not allowed", "detail": "x"},
            {"kind": "experience", "name": "", "detail": "no name"},
        ]})
        # after a mid-response fallback the JSON can be split across text blocks
        blocks = [NS(type="text", text=payload[:30]), NS(type="fallback"), NS(type="text", text=payload[30:])]
        alchemy.make_client = lambda: FakeClient([], final_message(blocks=blocks))
        out = alchemy.distill({"docs": ["Resources/Letters/acme.md"]})
        self.assertEqual([i["name"] for i in out["ingredients"]], ["Grew revenue", "Curious"])
        self.assertEqual(out["usage"]["output"], 12)

    def test_distill_errors(self):
        alchemy.make_client = lambda: FakeClient([], final_message(text="not json"))
        with self.assertRaises(alchemy.AlchemyError):
            alchemy.distill({"docs": ["Resources/Letters/acme.md"]})
        alchemy.make_client = lambda: FakeClient([], final_message(stop="refusal"))
        with self.assertRaises(alchemy.AlchemyError) as cm:
            alchemy.distill({"docs": ["Resources/Letters/acme.md"]})
        self.assertEqual(cm.exception.kind, "refusal")


class TestEnvFile(unittest.TestCase):
    """serve.load_env_file: how an API key in .env reaches the SDK."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="alchemy-env-")
        self.path = os.path.join(self.dir, ".env")

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_parses_and_never_overrides_the_real_environment(self):
        with open(self.path, "w", encoding="utf-8-sig") as fh:  # BOM, as some editors save
            fh.write(
                "# comment\n\n"
                "export JQ_TEST_A=plain\n"
                'JQ_TEST_B="quoted # not a comment"\n'
                "JQ_TEST_C='single'\n"
                "JQ_TEST_D=value # trailing comment\n"
                "JQ_TEST_E=\n"
                "JQ_TEST_F=has=equals\n"
                "not a setting\n"
                "1BAD=x\n"
                "JQ_TEST_PRESET=from-file\n"
            )
        with mock.patch.dict(os.environ, {"JQ_TEST_PRESET": "from-env"}):
            loaded = serve.load_env_file(self.path)
            self.assertEqual(loaded, ["JQ_TEST_A", "JQ_TEST_B", "JQ_TEST_C", "JQ_TEST_D", "JQ_TEST_F"])
            self.assertEqual(os.environ["JQ_TEST_A"], "plain")
            self.assertEqual(os.environ["JQ_TEST_B"], "quoted # not a comment")
            self.assertEqual(os.environ["JQ_TEST_C"], "single")
            self.assertEqual(os.environ["JQ_TEST_D"], "value")
            self.assertEqual(os.environ["JQ_TEST_F"], "has=equals")
            self.assertNotIn("JQ_TEST_E", os.environ)  # blank: must not hide `ant auth login`
            self.assertEqual(os.environ["JQ_TEST_PRESET"], "from-env")
        self.assertNotIn("JQ_TEST_A", os.environ)

    def test_missing_file(self):
        self.assertEqual(serve.load_env_file(self.path), [])

    def test_key_from_env_file_is_seen_as_credentials(self):
        with open(self.path, "w") as fh:
            fh.write("ANTHROPIC_API_KEY=sk-test-not-real\nJOBQUEST_MODEL=claude-test-model\n")
        clean = {k: v for k, v in os.environ.items()
                 if k not in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "JOBQUEST_MODEL")}
        with mock.patch.dict(os.environ, clean, clear=True):
            self.assertEqual(alchemy.model(), alchemy.DEFAULT_MODEL)
            serve.load_env_file(self.path)
            self.assertEqual(alchemy.credentials_hint(), "env")
            # read at call time, so a .env loaded after import still applies
            self.assertEqual(alchemy.model(), "claude-test-model")
            self.assertEqual(alchemy.build_brew_request({"recipe": {}})["model"], "claude-test-model")

    def test_example_file_is_safe_to_copy(self):
        with open(os.path.join(PROJECT, ".env.example"), encoding="utf-8") as fh:
            text = fh.read()
        self.assertNotRegex(text, r"sk-ant-[A-Za-z0-9_-]{8,}")
        with mock.patch.dict(os.environ, {}, clear=True):
            # the template's blank key loads nothing, so copying it unedited is harmless
            self.assertEqual(serve.load_env_file(os.path.join(PROJECT, ".env.example")), [])


class TestServer(ArchiveCase):
    """The alchemy routes in serve.py, over real HTTP on a random port."""

    def setUp(self):
        ArchiveCase.setUp(self)
        self._paths = (serve.ALCHEMY_STATE_PATH, serve.ALCHEMY_BACKUP_PATH, serve.STATE_PATH, serve.BACKUP_PATH)
        serve.ALCHEMY_STATE_PATH = os.path.join(self.root, "alchemy_state.json")
        serve.ALCHEMY_BACKUP_PATH = os.path.join(self.root, "alchemy_state.backup.json")
        serve.STATE_PATH = os.path.join(self.root, "job_tracker_state.json")
        serve.BACKUP_PATH = os.path.join(self.root, "job_tracker_state.backup.json")
        self._make_client = alchemy.make_client
        self.client = FakeClient(letter_events("Dear ", "Acme"), final_message())
        alchemy.make_client = lambda: self.client
        serve.Handler.log_message = lambda *a: None
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), serve.Handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        alchemy.make_client = self._make_client
        (serve.ALCHEMY_STATE_PATH, serve.ALCHEMY_BACKUP_PATH, serve.STATE_PATH, serve.BACKUP_PATH) = self._paths
        ArchiveCase.tearDown(self)

    def request(self, method, path, body=None, headers=None, host=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        data = json.dumps(body).encode() if isinstance(body, (dict, list)) else body
        hdrs = {"Content-Type": "application/json"} if data is not None else {}
        hdrs.update(headers or {})
        conn.putrequest(method, path, skip_host=host is not None)
        if host is not None:
            conn.putheader("Host", host)
        for k, v in hdrs.items():
            conn.putheader(k, v)
        if data is not None:
            conn.putheader("Content-Length", str(len(data)))
        conn.endheaders(data)
        res = conn.getresponse()
        raw = res.read()
        conn.close()
        return res.status, res.getheader("Content-Type") or "", raw

    def test_status_lists_the_archive(self):
        status, _, raw = self.request("GET", "/api/alchemy/status")
        self.assertEqual(status, 200)
        data = json.loads(raw)
        self.assertEqual(data["model"], alchemy.model())
        self.assertIn("sdk", data)
        self.assertEqual(data["docs"][0]["id"], "job_pipeline/candidate_profile.md")

    def test_state_round_trip_with_backup(self):
        self.assertEqual(json.loads(self.request("GET", "/api/alchemy/state")[2]), {})
        for n in (1, 2):
            status, _, raw = self.request("PUT", "/api/alchemy/state", {"version": 1, "n": n})
            self.assertEqual((status, json.loads(raw)), (200, {"ok": True}))
        self.assertEqual(json.loads(self.request("GET", "/api/alchemy/state")[2]), {"version": 1, "n": 2})
        with open(serve.ALCHEMY_BACKUP_PATH) as fh:
            self.assertEqual(json.load(fh)["n"], 1)
        self.assertFalse(os.path.exists(serve.STATE_PATH), "must not touch the tracker's state file")

    def test_foreign_host_and_origin_are_refused(self):
        self.assertEqual(self.request("GET", "/api/alchemy/status", host="evil.example:%d" % self.port)[0], 403)
        self.assertEqual(self.request("GET", "/api/alchemy/state",
                                      headers={"Origin": "https://evil.example"})[0], 403)
        status = self.request("POST", "/api/alchemy/brew", {"recipe": {}},
                              headers={"Origin": "http://127.0.0.1:%d" % self.port})[0]
        self.assertEqual(status, 200)  # the app's own origin is fine
        self.assertEqual(self.request("GET", "/api/alchemy/status", host="localhost:%d" % self.port)[0], 200)

    def test_posts_must_be_json(self):
        # an HTML form or no-cors fetch from another site can't send application/json
        status = self.request("POST", "/api/alchemy/brew", b'{"recipe":{}}', headers={"Content-Type": "text/plain"})[0]
        self.assertEqual(status, 415)
        self.assertEqual(self.client.requests, [])
        self.assertEqual(self.request("PUT", "/api/alchemy/state", b"[1,2]")[0], 400)

    def test_brew_streams_ndjson(self):
        status, ctype, raw = self.request("POST", "/api/alchemy/brew", {"recipe": {}, "docs": []})
        self.assertEqual(status, 200)
        self.assertTrue(ctype.startswith("application/x-ndjson"))
        events = [json.loads(line) for line in raw.decode().splitlines() if line.strip()]
        self.assertEqual("".join(e["text"] for e in events if e["type"] == "text"), "Dear Acme")
        self.assertEqual(events[-1]["type"], "done")

    def test_distill_route(self):
        status, _, raw = self.request("POST", "/api/alchemy/distill", {"docs": []})
        self.assertEqual(status, 400)
        self.assertEqual(json.loads(raw)["kind"], "input")
        self.client.final = final_message(text=json.dumps({"ingredients": [
            {"kind": "trait", "name": "Curious", "detail": "Learns fast."}]}))
        status, _, raw = self.request("POST", "/api/alchemy/distill", {"docs": ["Resources/Letters/acme.md"]})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(raw)["ingredients"][0]["name"], "Curious")

    def test_tracker_state_beacon_still_works(self):
        # the tracker flushes with navigator.sendBeacon, which POSTs to /api/state
        status = self.request("POST", "/api/state", {"version": 1, "jobs": {}})[0]
        self.assertEqual(status, 200)
        with open(serve.STATE_PATH) as fh:
            self.assertEqual(json.load(fh), {"version": 1, "jobs": {}})

    def test_unknown_alchemy_route(self):
        self.assertEqual(self.request("GET", "/api/alchemy/nope")[0], 404)

    def test_env_file_is_never_served(self):
        # only files inside tracker/ are served; .env sits next to serve.py
        for path in ("/.env", "/../.env", "/%2e%2e/.env", "/.env.example", "/../serve.py"):
            self.assertEqual(self.request("GET", path)[0], 404, path)


if __name__ == "__main__":
    unittest.main(verbosity=1)
