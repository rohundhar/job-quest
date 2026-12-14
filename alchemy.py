"""
ALCHEMY STATION -- the server side of the cover-letter builder.

Takes a "recipe" from the builder page (who the letter is for, what form it
takes, and the ingredients: experience, personal traits, tone, lens, custom
notes), adds the candidate's own documents from Resources/ and the candidate
profile, and streams a letter back from Claude.

serve.py imports this module. The Anthropic SDK is imported only when a letter
is actually brewed, so the rest of Job Quest keeps working without it:

    python3 -m pip install anthropic
    ant auth login            # or put ANTHROPIC_API_KEY in .env (see .env.example)

Environment overrides (also read from .env, which serve.py loads at startup):
    JOBQUEST_MODEL   model id (default claude-opus-5-5)
"""

import base64
import json
import os
import re
import sys
import traceback
import zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.abspath(__file__))

DEFAULT_MODEL = "claude-opus-5-5"
# Server-side refusal fallback: if a safety classifier declines the request,
# the API re-runs it on a fallback model inside the same call.
FALLBACK_BETA = "server-side-fallback-2026-07-01"
MAX_TOKENS = 64000  # streamed, so a high ceiling costs nothing unless used


def model():
    """The model id: JOBQUEST_MODEL if set, read per call so a .env loaded
    by serve.py at startup applies."""
    return os.environ.get("JOBQUEST_MODEL") or DEFAULT_MODEL

# Archive documents: anything in Resources/ (a few folders deep) plus the
# pipeline's candidate profile.
ARCHIVE_FOLDER = "Resources"
PROFILE_FILE = os.path.join("job_pipeline", "candidate_profile.md")
DOC_KINDS = {".pdf": "pdf", ".docx": "docx", ".md": "text", ".markdown": "text", ".txt": "text"}
MAX_DEPTH = 2  # Resources/Letters/2026/x.pdf is found; one folder deeper is not
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_TEXT_BYTES = 2 * 1024 * 1024

# Builder "potency" -> API effort level.
EFFORTS = {"quick": "low", "balanced": "medium", "deep": "high"}

INGREDIENT_KINDS = ("experience", "trait", "lens", "tone", "custom")
KIND_HEADINGS = {
    "experience": "Experience to draw on",
    "trait": "Personal qualities to convey",
    "lens": "Lens: frame my background through",
    "tone": "Tone",
    "custom": "Other things to include",
}

# Form of the letter, and target length in words per form.
VESSELS = {
    "cover": "A cover letter for a specific role",
    "intro": "A letter of introduction: not tied to one opening, it introduces me "
             "and opens a conversation about how I could help",
    "email": "A cold email, starting with a 'Subject:' line and ending with one clear, easy ask",
    "note": "A short direct message (for example on LinkedIn) with one clear ask",
}
LENGTHS = {
    "cover": {"short": 200, "standard": 300, "long": 450},
    "intro": {"short": 150, "standard": 250, "long": 400},
    "email": {"short": 100, "standard": 170, "long": 250},
    "note": {"short": 50, "standard": 90, "long": 150},
}

MAX_FIELD = 4000      # one ingredient detail, a recipient field, notes
MAX_CONTEXT = 30000   # pasted job posting / company context
MAX_LETTER = 20000    # a previous draft sent back for revision

SYSTEM_PROMPT = """\
You write cover letters and letters of introduction for one person, the candidate, \
who is the user in this conversation. You work from their own documents and from a \
"recipe" they put together in a letter-building tool.

The documents (resume, candidate profile, past letters, other writing) are the only \
source of facts about the candidate. Never invent employers, titles, dates, numbers, \
degrees or anecdotes. If an ingredient states a fact, you may use it; if something \
the recipe asks for isn't supported anywhere, leave it out rather than guess.

The recipe says who the letter is for, what form it takes and how long it should be, \
plus the candidate's chosen ingredients:
- Experience: the parts of their background to feature.
- Personal qualities: what the reader should come away believing about them. Show \
these through specifics rather than claiming them.
- Lens: how to frame the background, for example through engineering depth or \
business impact. The same history can read very differently through different lenses.
- Tone: how the letter should sound. If tones pull in different directions, blend them.
- Other: one-off facts, asks or instructions.
Honor every ingredient. Ingredients marked LEAD get the most space and come first.

Write in the candidate's first-person voice, as a specific person rather than a \
template. Prefer concrete detail to adjectives. Avoid stock phrases such as "I am \
writing to express my interest", "passionate", "I believe I would be a great fit" \
and "I look forward to hearing from you at your earliest convenience". Don't walk \
through the resume line by line: pick the few things that matter most to this reader \
and connect them to what the reader needs. When a job posting or company context is \
given, mirror its priorities, not its wording.

Hit the requested length within about 10%. Output only the letter itself, as plain \
text: no preamble, no notes to the candidate, no markdown. If the recipient's name is \
unknown, use a natural greeting such as "Dear Acme hiring team," instead of a \
placeholder. Use [square brackets] only for something the candidate must fill in \
that the letter genuinely needs."""

DISTILL_SYSTEM = """\
You help a job seeker turn their own documents into reusable "ingredients" for cover \
letters: small, self-contained building blocks they can mix into different letters. \
Use only facts stated in the documents."""

DISTILL_SCHEMA = {
    "type": "object",
    "properties": {
        "ingredients": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "kind": {"type": "string", "enum": ["experience", "trait"]},
                    "name": {"type": "string"},
                    "detail": {"type": "string"},
                },
                "required": ["kind", "name", "detail"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["ingredients"],
    "additionalProperties": False,
}


class AlchemyError(Exception):
    """A failure with a message that is safe and useful to show in the page."""

    def __init__(self, kind, message):
        Exception.__init__(self, message)
        self.kind = kind
        self.message = message


# ---------------------------------------------------------------------------
# Archive: the candidate's documents
# ---------------------------------------------------------------------------

def _entry(path, doc_id, label=None):
    ext = os.path.splitext(path)[1].lower()
    kind = DOC_KINDS[ext]
    size = os.path.getsize(path)
    limit = MAX_PDF_BYTES if kind == "pdf" else MAX_TEXT_BYTES
    return {
        "id": doc_id,
        "name": label or os.path.basename(path),
        "folder": os.path.dirname(doc_id),
        "kind": kind,
        "size": size,
        "modified": os.path.getmtime(path),
        "tooLarge": size > limit,
    }


def list_archive():
    """Every document the builder may send to the model, profile first.

    Ids are paths relative to the project root with forward slashes, and are
    the only way a request can name a document: see resolve_docs().
    """
    docs = []
    profile = os.path.join(ROOT, PROFILE_FILE)
    if os.path.isfile(profile):
        docs.append(_entry(profile, PROFILE_FILE.replace(os.sep, "/"), "Candidate profile"))

    base = os.path.join(ROOT, ARCHIVE_FOLDER)
    if os.path.isdir(base):
        for dirpath, dirnames, filenames in os.walk(base):
            rel_dir = os.path.relpath(dirpath, base)
            depth = 0 if rel_dir == "." else rel_dir.count(os.sep) + 1
            dirnames[:] = sorted(d for d in dirnames if not d.startswith(".")) if depth < MAX_DEPTH else []
            for name in sorted(filenames, key=str.lower):
                # ~$ files are Word's lock files, not documents
                if name.startswith(".") or name.startswith("~$"):
                    continue
                if os.path.splitext(name)[1].lower() not in DOC_KINDS:
                    continue
                path = os.path.join(dirpath, name)
                doc_id = os.path.relpath(path, ROOT).replace(os.sep, "/")
                docs.append(_entry(path, doc_id))

    # A .docx next to a PDF of the same name is almost always the same resume.
    pdf_stems = {os.path.splitext(d["id"])[0] for d in docs if d["kind"] == "pdf"}
    for d in docs:
        if d["kind"] == "docx" and os.path.splitext(d["id"])[0] in pdf_stems:
            d["suggestSkip"] = True
            d["note"] = "same name as a PDF"
    return docs


def resolve_docs(ids):
    """Map requested ids onto the current archive listing. Anything not in the
    listing (a typo, a stale id, '../serve.py') is dropped, never opened."""
    if not isinstance(ids, list):
        return []
    by_id = {d["id"]: d for d in list_archive()}
    seen = set()
    out = []
    for doc_id in ids:
        if isinstance(doc_id, str) and doc_id in by_id and doc_id not in seen:
            seen.add(doc_id)
            out.append(by_id[doc_id])
    return out


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def docx_text(path):
    """Plain text of a .docx, standard library only."""
    with zipfile.ZipFile(path) as zf:
        root = ET.fromstring(zf.read("word/document.xml"))
    paragraphs = []
    for para in root.iter(_W + "p"):
        parts = []
        for node in para.iter():
            if node.tag == _W + "t":
                parts.append(node.text or "")
            elif node.tag == _W + "tab":
                parts.append("\t")
            elif node.tag in (_W + "br", _W + "cr"):
                parts.append("\n")
        paragraphs.append("".join(parts))
    return re.sub(r"\n{3,}", "\n\n", "\n".join(paragraphs)).strip()


def document_block(doc):
    """One archive document as a Claude content block, or None if unusable."""
    if doc.get("tooLarge"):
        return None
    path = os.path.join(ROOT, doc["id"])
    if doc["kind"] == "pdf":
        with open(path, "rb") as fh:
            data = base64.standard_b64encode(fh.read()).decode("ascii")
        return {
            "type": "document",
            "title": doc["name"],
            "source": {"type": "base64", "media_type": "application/pdf", "data": data},
        }
    if doc["kind"] == "docx":
        try:
            text = docx_text(path)
        except (zipfile.BadZipFile, KeyError, ET.ParseError):
            return None
    else:
        with open(path, encoding="utf-8", errors="replace") as fh:
            text = fh.read().strip()
    if not text:
        return None
    return {
        "type": "document",
        "title": doc["name"],
        "source": {"type": "text", "media_type": "text/plain", "data": text},
    }


def document_blocks(ids):
    """Content blocks for the requested docs. The last one carries a cache
    breakpoint: documents rarely change between brews, the recipe after them
    does, so repeat brews within a few minutes read the documents from cache."""
    blocks = [b for b in (document_block(d) for d in resolve_docs(ids)) if b]
    if blocks:
        blocks[-1] = dict(blocks[-1], cache_control={"type": "ephemeral"})
    return blocks


# ---------------------------------------------------------------------------
# Prompt building (pure functions: no SDK, no network)
# ---------------------------------------------------------------------------

def _clean(value, limit=MAX_FIELD):
    if not isinstance(value, str):
        return ""
    return value.strip()[:limit]


def recipe_text(recipe):
    """Render the builder's recipe as the instruction block for the model."""
    recipe = recipe if isinstance(recipe, dict) else {}
    vessel = recipe.get("vessel") if recipe.get("vessel") in VESSELS else "cover"
    length = recipe.get("length") if recipe.get("length") in ("short", "standard", "long") else "standard"
    sections = ["<form>%s. Length: about %d words.</form>" % (VESSELS[vessel], LENGTHS[vessel][length])]

    rcpt = recipe.get("recipient") if isinstance(recipe.get("recipient"), dict) else {}
    fields = [
        ("Name", _clean(rcpt.get("name"))),
        ("Their title", _clean(rcpt.get("title"))),
        ("Company", _clean(rcpt.get("company"))),
        ("Role I'm applying for", _clean(rcpt.get("role"))),
    ]
    known = ["%s: %s" % (k, v) for k, v in fields if v]
    sections.append(
        "<recipient>\n%s\n</recipient>" % "\n".join(known) if known
        else "<recipient>Not specified. Write it so it works for any reader.</recipient>"
    )

    context = _clean(recipe.get("context"), MAX_CONTEXT)
    if context:
        sections.append("<job_and_company_context>\n%s\n</job_and_company_context>" % context)

    grouped = {k: [] for k in INGREDIENT_KINDS}
    for ing in recipe.get("ingredients") or []:
        if not isinstance(ing, dict):
            continue
        kind = ing.get("kind") if ing.get("kind") in INGREDIENT_KINDS else "custom"
        name, detail = _clean(ing.get("name"), 200), _clean(ing.get("detail"))
        if name or detail:
            grouped[kind].append((bool(ing.get("lead")), name, detail))
    lines = []
    for kind in INGREDIENT_KINDS:
        items = grouped[kind]
        if not items:
            continue
        lines.append("%s:" % KIND_HEADINGS[kind])
        # LEAD ingredients first; otherwise keep the order they were added
        for lead, name, detail in sorted(items, key=lambda it: not it[0]):
            label = name + (" [LEAD]" if lead else "")
            lines.append("- %s%s" % (label, ": " + detail if detail and detail != name else ""))
    if lines:
        sections.append("<ingredients>\n%s\n</ingredients>" % "\n".join(lines))
    else:
        sections.append("<ingredients>None chosen. Pick the strongest material from my documents.</ingredients>")

    notes = _clean(recipe.get("notes"))
    if notes:
        sections.append("<notes>\n%s\n</notes>" % notes)
    return "\n\n".join(sections)


def build_messages(payload, doc_blocks):
    """The conversation for a brew: documents, then the recipe; for a revision,
    the previous draft and the change requested are appended after that, so
    the documents stay a cacheable prefix."""
    lead_in = (
        "The documents above are mine." if doc_blocks
        else "No documents are attached, so the ingredients below are the only facts about me."
    )
    text = "%s Here is the recipe for this letter.\n\n<recipe>\n%s\n</recipe>\n\nWrite the letter." % (
        lead_in, recipe_text(payload.get("recipe")))
    messages = [{"role": "user", "content": list(doc_blocks) + [{"type": "text", "text": text}]}]

    revise = payload.get("revise") if isinstance(payload.get("revise"), dict) else None
    if revise:
        previous = _clean(revise.get("previous"), MAX_LETTER)
        instruction = _clean(revise.get("instruction"))
        if not previous or not instruction:
            raise AlchemyError("input", "To refine, there must be a letter and an instruction.")
        messages.append({"role": "assistant", "content": previous})
        messages.append({"role": "user", "content": (
            "Revise that letter: %s\n\nLeave everything the request doesn't touch as it is, "
            "including any edits I made by hand. Output the complete revised letter only." % instruction)})
    return messages


def _base_request(effort, system, messages):
    return {
        "model": model(),
        "max_tokens": MAX_TOKENS,
        "system": system,
        "messages": messages,
        "thinking": {"type": "adaptive"},
        "output_config": {"effort": effort},
        "betas": [FALLBACK_BETA],
        "fallbacks": "default",
    }


def build_brew_request(payload):
    """Keyword arguments for client.beta.messages.stream()."""
    if not isinstance(payload, dict):
        raise AlchemyError("input", "Malformed request.")
    effort = EFFORTS.get(payload.get("potency"), "medium")
    messages = build_messages(payload, document_blocks(payload.get("docs")))
    return _base_request(effort, SYSTEM_PROMPT, messages)


def build_distill_request(payload):
    payload = payload if isinstance(payload, dict) else {}
    blocks = document_blocks(payload.get("docs"))
    if not blocks:
        raise AlchemyError("input", "Pick at least one archive document to distill from.")
    existing = [_clean(n, 200) for n in (payload.get("existing") or []) if isinstance(n, str)]
    focus = _clean(payload.get("focus"), 500)
    text = (
        "Read my documents and distill them into cover-letter ingredients.\n\n"
        '- "experience": one specific role, project or accomplishment. Name it in at most six '
        "words. In the detail, give one to three sentences with the facts a letter could use: "
        "where, what I did, and the outcome, with numbers whenever the documents have them.\n"
        '- "trait": a personal quality the documents give real evidence for. Name it in at most '
        "four words and put the evidence in the detail.\n\n"
        "Aim for 8 to 14 experience ingredients covering different sides of my background "
        "(for example technical, business, leadership, education) and 3 to 6 traits. "
        "Write details in the first person."
    )
    if focus:
        text += "\n\nFocus especially on: %s" % focus
    if existing:
        text += ("\n\nI already have these ingredients, so skip anything they cover:\n<existing>\n%s\n</existing>"
                 % "\n".join("- " + n for n in existing if n))
    request = _base_request("medium", DISTILL_SYSTEM,
                            [{"role": "user", "content": blocks + [{"type": "text", "text": text}]}])
    request["output_config"]["format"] = {"type": "json_schema", "schema": DISTILL_SCHEMA}
    return request


# ---------------------------------------------------------------------------
# Talking to Claude
# ---------------------------------------------------------------------------

SETUP_HINT = ("Sign in with `ant auth login` (no restart needed), or copy .env.example to .env "
              "next to serve.py, add your ANTHROPIC_API_KEY and restart serve.py.")


def make_client():
    """Build a client per request, so a fresh `ant auth login` is picked up
    without restarting the server. Tests replace this function."""
    try:
        import anthropic
    except ImportError:
        raise AlchemyError("setup", "The Anthropic SDK isn't installed. Run `python3 -m pip install "
                                    "anthropic`, then restart serve.py.")
    return anthropic.Anthropic()


def sdk_version():
    try:
        from importlib.metadata import version, PackageNotFoundError
    except ImportError:  # pragma: no cover - Python < 3.8
        return None
    try:
        return version("anthropic")
    except PackageNotFoundError:
        return None


def credentials_hint():
    """A guess at where credentials will come from, without reading them."""
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return "env"
    config = os.environ.get("ANTHROPIC_CONFIG_DIR") or os.path.join(os.path.expanduser("~"), ".config", "anthropic")
    if os.path.isdir(os.path.join(config, "credentials")):
        return "profile"
    return None


def status():
    return {
        "sdk": sdk_version(),
        "credentials": credentials_hint(),
        "model": model(),
        "docs": list_archive(),
    }


def _api_message(exc):
    """The API's own error message, without the SDK's 'Error code: ...' dump."""
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict) and err.get("message"):
            return str(err["message"])
    return getattr(exc, "message", None) or str(exc)


def describe_error(exc):
    """Turn any failure into (kind, message) for the page."""
    if isinstance(exc, AlchemyError):
        return exc.kind, exc.message
    text = str(exc)
    if "Could not resolve authentication method" in text:
        return "auth", "No Anthropic credentials found. " + SETUP_HINT
    try:
        import anthropic
    except ImportError:
        anthropic = None
    if anthropic is not None:
        msg = _api_message(exc)
        if isinstance(exc, anthropic.AuthenticationError):
            return "auth", "Anthropic rejected the credentials. " + SETUP_HINT
        if isinstance(exc, anthropic.PermissionDeniedError):
            return "auth", "These credentials can't use %s: %s" % (model(), msg)
        if isinstance(exc, anthropic.NotFoundError):
            return "api", "Model %s wasn't found. Set JOBQUEST_MODEL to another model id. (%s)" % (model(), msg)
        if isinstance(exc, anthropic.RateLimitError):
            return "rate", "Rate limited by the Anthropic API. Wait a minute and try again."
        if isinstance(exc, anthropic.BadRequestError):
            # includes "Your credit balance is too low...", which names the fix itself
            return "api", "The Anthropic API refused the request: %s" % msg
        if isinstance(exc, anthropic.APIStatusError):
            status = getattr(exc, "status_code", 0) or 0
            if status == 529 or status >= 500:
                return "api", "The Anthropic API is having trouble right now (%s: %s). Try again shortly." % (status, msg)
            return "api", "Anthropic API error (%s): %s" % (status, msg)
        if isinstance(exc, anthropic.APIConnectionError):  # includes timeouts
            return "network", "Couldn't reach the Anthropic API. Check your connection and try again."
    traceback.print_exc(file=sys.stderr)
    return "internal", "Unexpected error: %s: %s" % (type(exc).__name__, text)


def _usage(message):
    u = getattr(message, "usage", None)
    if u is None:
        return {}
    return {
        "input": getattr(u, "input_tokens", 0) or 0,
        "output": getattr(u, "output_tokens", 0) or 0,
        "cacheRead": getattr(u, "cache_read_input_tokens", 0) or 0,
        "cacheWrite": getattr(u, "cache_creation_input_tokens", 0) or 0,
    }


def _refusal_message(message):
    details = getattr(message, "stop_details", None)
    category = getattr(details, "category", None)
    return ("The model declined to write this one%s. Try rewording the ingredients or notes."
            % (" (%s)" % category if category else ""))


def _close(client):
    close = getattr(client, "close", None)
    if callable(close):
        try:
            close()
        except Exception:
            pass


def _is_disconnect(exc):
    return isinstance(exc, (BrokenPipeError, ConnectionResetError))


def brew(payload, emit):
    """Stream a letter. Calls emit(event) with dicts:

        {"type": "status", "phase": "thinking" | "writing"}
        {"type": "text", "text": "..."}                 # append to the letter
        {"type": "fallback", "model": "..."}            # a fallback model took over
        {"type": "done", "stopReason": ..., "model": ..., "usage": {...}}
        {"type": "error", "kind": ..., "message": ...}  # discard any partial text

    If emit raises because the browser went away, that propagates so the
    caller can stop quietly; leaving the `with` block closes the API stream.
    """
    client = None
    try:
        request = build_brew_request(payload)
        client = make_client()
        writing = False
        with client.beta.messages.stream(**request) as stream:
            for event in stream:
                if event.type == "content_block_start":
                    block = event.content_block
                    if block.type == "thinking" and not writing:
                        emit({"type": "status", "phase": "thinking"})
                    elif block.type == "text" and not writing:
                        writing = True
                        emit({"type": "status", "phase": "writing"})
                    elif block.type == "fallback":
                        to = getattr(block, "to", None)
                        emit({"type": "fallback", "model": getattr(to, "model", None)})
                elif event.type == "content_block_delta" and event.delta.type == "text_delta":
                    emit({"type": "text", "text": event.delta.text})
            final = stream.get_final_message()
    except Exception as exc:
        if _is_disconnect(exc):
            raise
        kind, message = describe_error(exc)
        emit({"type": "error", "kind": kind, "message": message})
        return
    finally:
        _close(client)

    if final.stop_reason == "refusal":
        emit({"type": "error", "kind": "refusal", "message": _refusal_message(final)})
        return
    emit({
        "type": "done",
        "stopReason": final.stop_reason,
        "model": getattr(final, "model", None) or model(),
        "usage": _usage(final),
    })


def _clean_ingredient(item):
    if not isinstance(item, dict) or item.get("kind") not in ("experience", "trait"):
        return None
    name, detail = _clean(item.get("name"), 80), _clean(item.get("detail"), 1200)
    if not name or not detail:
        return None
    return {"kind": item["kind"], "name": name, "detail": detail}


def distill(payload):
    """Propose experience and trait ingredients from the archive documents.
    Returns {"ingredients": [...], "usage": {...}}; raises AlchemyError."""
    client = None
    try:
        request = build_distill_request(payload)
        client = make_client()
        # Streamed even though nothing is shown live: it keeps a long read of
        # several documents clear of HTTP timeouts.
        with client.beta.messages.stream(**request) as stream:
            final = stream.get_final_message()
    except Exception as exc:
        raise AlchemyError(*describe_error(exc))
    finally:
        _close(client)

    if final.stop_reason == "refusal":
        raise AlchemyError("refusal", _refusal_message(final))
    if final.stop_reason == "max_tokens":
        raise AlchemyError("api", "The response was cut off before it finished. Try fewer documents.")
    # After a mid-response fallback the JSON can span several text blocks.
    text = "".join(b.text for b in final.content if getattr(b, "type", "") == "text")
    try:
        data = json.loads(text)
    except ValueError:
        raise AlchemyError("api", "The model returned something that wasn't valid JSON. Try again.")
    items = [i for i in (_clean_ingredient(x) for x in data.get("ingredients") or []) if i]
    return {"ingredients": items, "usage": _usage(final)}
