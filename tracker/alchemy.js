/* ============================================================
   ALCHEMY STATION — cover-letter builder
   Shelves of ingredients → the cauldron → Claude (through
   serve.py, which adds your archive documents) → the letter.
   ============================================================ */
'use strict';

/* ---------- constants ---------- */

const KINDS = [
  { id: 'experience', icon: '📜', label: 'Experience', desc: 'Pieces of your career to feature.' },
  { id: 'trait',      icon: '✨', label: 'Persona',    desc: 'What the reader should come away believing about you.' },
  { id: 'lens',       icon: '🔭', label: 'Lens',       desc: 'How to frame your background.' },
  { id: 'tone',       icon: '🎭', label: 'Tone',       desc: 'How the letter should sound.' },
  { id: 'custom',     icon: '🧂', label: 'Special',    desc: 'One-off facts, asks and instructions.' },
];
const KIND = Object.fromEntries(KINDS.map(k => [k.id, k]));

const VESSELS = [
  { id: 'cover', label: '📜 Cover letter', name: 'Cover letter' },
  { id: 'intro', label: '🤝 Intro letter', name: 'Letter of introduction' },
  { id: 'email', label: '✉ Cold email',    name: 'Cold email' },
  { id: 'note',  label: '💬 Short note',   name: 'Short note' },
];
// Target words per form and length. Must match LENGTHS in alchemy.py
// (tools/test_alchemy.py checks).
const LENGTH_WORDS = {"cover": {"short": 200, "standard": 300, "long": 450}, "intro": {"short": 150, "standard": 250, "long": 400}, "email": {"short": 100, "standard": 170, "long": 250}, "note": {"short": 50, "standard": 90, "long": 150}};
const LENGTHS = [{ id: 'short', label: 'Short' }, { id: 'standard', label: 'Standard' }, { id: 'long', label: 'Long' }];
const POTENCIES = [
  { id: 'quick',    label: '⚡ Quick',    title: 'Fastest and cheapest; less deliberation' },
  { id: 'balanced', label: '⚖ Balanced', title: 'The default' },
  { id: 'deep',     label: '🔮 Deep',     title: 'Thinks harder about fit and structure; slower' },
];
const REFINES = ['Shorter', 'Warmer', 'More formal', 'More casual', 'Punchier opening', 'Stronger close', 'Fewer buzzwords'];

/** Generic starter ingredients. Nothing personal: this page also ships in
 *  the public demo. Your own experience comes from DISTILL or + NEW. */
const STARTERS = [
  ['tone', 'Formal', 'Polished and professional: complete sentences, no slang or contractions, a respectful distance.'],
  ['tone', 'Warm', 'Friendly and personable, like a real person who is glad to be writing.'],
  ['tone', 'Casual', 'Relaxed and conversational, like a note to a friendly acquaintance. Contractions welcome, no stiffness.'],
  ['tone', 'Bold', 'Confident and direct. Lead with impact, make a clear ask, no hedging or apologizing.'],
  ['tone', 'Humble', 'Understated confidence. Let the facts speak and credit the teams involved.'],
  ['tone', 'Witty', 'One light touch of humor or a memorable turn of phrase. Once, not throughout.'],
  ['tone', 'Concise', 'Every sentence earns its place. Short paragraphs, no throat-clearing.'],
  ['tone', 'Storyteller', 'Open with a brief, specific moment from my work that sets up the rest of the letter.'],
  ['lens', 'Engineering', 'Frame my background through technical depth: systems I built, architecture decisions, scale, quality and shipping.'],
  ['lens', 'Business', 'Frame my background through business impact: revenue, growth, conversion, retention, cost and strategy.'],
  ['lens', 'Product', 'Frame my background through product sense: users, problems, prioritization, experiments and outcomes.'],
  ['lens', 'Leadership', 'Frame my background through leading people: hiring, mentoring, alignment and hard decisions.'],
  ['lens', 'Founder', 'Frame my background through ownership and zero-to-one building: ambiguity, scrappiness, many hats.'],
  ['lens', 'Engineer × Operator', 'Emphasize the rare mix of hands-on technical skill and commercial judgment.'],
  ['trait', 'Fast learner', 'I pick up new domains quickly and ask good questions early.'],
  ['trait', 'Builder who ships', 'Biased toward action: I turn ideas into working things quickly.'],
  ['trait', 'Clear communicator', 'I translate between technical and non-technical people.'],
  ['trait', 'Ownership', 'I take responsibility end to end, beyond the job description.'],
  ['trait', 'Mission-driven', 'I care about what the company is trying to do, not just the role.'],
  ['custom', 'Why this company', 'Say specifically why this company appeals to me, drawing on the job and company context.'],
  ['custom', 'Ask for a quick call', 'Close by asking for a 20-minute conversation in the next couple of weeks.'],
  ['custom', 'Career pivot', "Acknowledge that I'm moving into a new kind of role and explain why my background transfers."],
];

/** Invented examples, seeded only on the public demo build. */
const DEMO_EXPERIENCE = [
  ['Rebuilt the checkout flow', 'At an e-commerce startup I rebuilt checkout end to end, lifting completed purchases 12% in one quarter.'],
  ['Led a team of five', 'Led five engineers through a platform migration with zero downtime, and hired two of them.'],
  ['Ran a pricing experiment', 'Designed and ran a pricing test across 40,000 users that raised annual-plan uptake by 9 points.'],
];

const TRACKER_STATUS = {
  interested: '🔖', applied: '⚔', interviewing: '🛡', offer: '👑', rejected: '💀', dismissed: '🚫',
};
const PURSUIT_RANK = { offer: 0, interviewing: 1, applied: 2, interested: 3 };

const PIXELS = {
  k: '#000000', m: '#5e5490', g: '#a8ff3e', l: '#7fd12b', d: '#2e2660', h: '#8c52ff',
  o: '#ff8e3c', y: '#ffd23f', w: '#3b2a4f',
};
const CAULDRON_SPRITE = [
  '................',
  '................',
  '.kkkkkkkkkkkkkk.',
  'kmmmmmmmmmmmmmmk',
  '.kglggglgggglgk.',
  '.kddddddddddddk.',
  'kdhddddddddddddk',
  'kdhddddddddddddk',
  '.kddddddddddddk.',
  '..kkkkkkkkkkkk..',
  '...k.oyoyoyo.k..',
  '..oyoyyoyyoyoyo.',
];
const FLASK_SPRITE = [
  '....kkkk....',
  '....kwwk....',
  '....kwwk....',
  '...kkwwkk...',
  '..kwwwwwwk..',
  '.kwwwwwwwwk.',
  '.kggggggggk.',
  'kgglgggglggk',
  'kgggggglgggk',
  'kgglgggggggk',
  '.kggggggggk.',
  '..kkkkkkkk..',
];

/* ---------- module state ---------- */

/** True when no local server answered: the public GitHub Pages build. */
let DEMO = false;
let STATUS = null;     // /api/alchemy/status: sdk, credentials hint, model, docs
let DOCS = [];
let JOBS = [];
let JOB_STATUS = {};   // tracker job key -> status, to list jobs you're pursuing first
let brewing = null;    // AbortController while a letter is being written
let dragging = null;   // { type: 'shelf' | 'pot', id }
let modalCtl = null;   // click handler for whatever the modal is showing
let modalSeq = 0;      // bumped whenever the modal changes, so late results don't land in the wrong one
let metaNote = '';     // last brew error, shown under the letter until the next brew

const A = emptyState();

function emptyState() {
  return { version: 1, seeded: false, savedAt: 0, ingredients: [], draft: emptyDraft(), grimoire: [] };
}
function emptyDraft() {
  return {
    pot: [],
    recipient: { name: '', title: '', company: '', role: '' },
    jobKey: '', jobLabel: '', autoContext: '', context: '',
    vessel: 'cover', length: 'standard', potency: 'balanced', notes: '',
    docPrefs: {}, letter: '', prevLetter: '', lastRun: null,
  };
}

/* ---------- tiny helpers ---------- */

const $ = sel => document.querySelector(sel);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const wordCount = s => (String(s).trim().match(/\S+/g) || []).length;
const ingById = id => A.ingredients.find(i => i.id === id) || null;
const inPot = id => A.draft.pot.some(p => p.id === id);
const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const fmtTokens = n => (n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n || 0));
const fmtSize = n => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

function spriteSVG(rows, w, h, extra) {
  let rects = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = PIXELS[row[x]];
      if (c) rects += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + c + '"/>';
    }
  });
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" shape-rendering="crispEdges">' + rects + (extra || '') + '</svg>';
}

/* ---------- sound (shares the tracker's mute setting) ---------- */

let audioCtx = null;
let soundOn = localStorage.getItem('jq_sound') !== 'off';
function beep(freq, dur, type, vol) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol == null ? 0.05 : vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch (e) { /* audio is optional */ }
}
const sfx = {
  click: () => beep(440, 0.05, 'square', 0.03),
  plop:  () => { beep(260, 0.06, 'triangle', 0.08); setTimeout(() => beep(520, 0.08, 'triangle', 0.06), 50); },
  out:   () => beep(200, 0.08, 'triangle', 0.06),
  mark:  () => { beep(660, 0.07); setTimeout(() => beep(880, 0.09), 60); },
  done:  () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.12, 'square', 0.05), i * 85)),
  fail:  () => { beep(330, 0.1); setTimeout(() => beep(196, 0.16), 90); },
};

/* ---------- toasts & modal ---------- */

function toast(kind, title, sub) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = '<span>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>';
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3700);
}

function openModal(title, html, onClick) {
  modalSeq++;
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  modalCtl = onClick || null;
  $('#modal').classList.add('open');
}
function closeModal() {
  modalSeq++;
  $('#modal').classList.remove('open');
  modalCtl = null;
}
const modalOpen = () => $('#modal').classList.contains('open');

/* ---------- persistence ---------- */

const LS_KEY = 'jq_alchemy_mirror';
let saveTimer = null;

function setSaveDot(cls, text) {
  const el = $('#saveDot');
  el.className = 'save-dot ' + cls;
  el.textContent = text;
}

/** Mirror to localStorage at once; PUT to serve.py shortly after. */
function save() {
  A.savedAt = Date.now();
  try { localStorage.setItem(LS_KEY, JSON.stringify(A)); } catch (e) {}
  if (DEMO) { setSaveDot('demo', 'DEMO · LOCAL'); return; }
  setSaveDot('saving', 'SAVING…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => pushState(false), 400);
}

async function pushState(keepalive) {
  saveTimer = null;
  try {
    const body = JSON.stringify(A);
    const res = await fetch('/api/alchemy/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      // keepalive lets the request outlive a closing tab, but caps the body at 64 KB
      keepalive: !!keepalive && body.length < 60000,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    setSaveDot('saved', 'SAVED ✓');
  } catch (e) {
    setSaveDot('error', 'LOCAL ONLY');
  }
}

function flushNow() {
  if (DEMO || !saveTimer) return;
  clearTimeout(saveTimer);
  pushState(true);
}

/** Copy `src` into A, filling anything missing with defaults. */
function adoptState(src) {
  src = src && typeof src === 'object' ? src : {};
  const draft = Object.assign(emptyDraft(), src.draft || {});
  draft.recipient = Object.assign(emptyDraft().recipient, (src.draft || {}).recipient || {});
  draft.docPrefs = Object.assign({}, draft.docPrefs || {});
  Object.assign(A, emptyState(), src, { draft });
  A.ingredients = (Array.isArray(src.ingredients) ? src.ingredients : [])
    .filter(i => i && i.id && KIND[i.kind] && typeof i.name === 'string');
  A.grimoire = Array.isArray(src.grimoire) ? src.grimoire : [];
  A.draft.pot = (Array.isArray(A.draft.pot) ? A.draft.pot : []).filter(p => p && ingById(p.id));
}

async function loadState() {
  let server = null;
  if (!DEMO) {
    try {
      const res = await fetch('/api/alchemy/state', { cache: 'no-store' });
      if (res.ok) server = await res.json();
    } catch (e) { /* fall back to the mirror */ }
  }
  let mirror = null;
  try { mirror = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) {}

  // The server copy is authoritative. The mirror only wins when it is newer
  // than a server copy that exists, i.e. the last save before the tab closed
  // never arrived, or when there is no server at all (the demo).
  let src = server;
  let fromMirror = false;
  if (mirror && (server == null || (server.savedAt && (mirror.savedAt || 0) > server.savedAt))) {
    src = mirror;
    fromMirror = server != null;
  }
  adoptState(src);
  if (!A.seeded) {
    A.ingredients = starterIngredients().concat(A.ingredients);
    A.seeded = true;
    save();
  } else if (fromMirror) {
    save();
  }
}

function starterIngredients() {
  const list = STARTERS.map(([kind, name, detail]) =>
    ({ id: 'seed-' + kind + '-' + slug(name), kind, name, detail, source: 'starter' }));
  if (DEMO) {
    return DEMO_EXPERIENCE.map(([name, detail]) =>
      ({ id: 'demo-' + slug(name), kind: 'experience', name, detail, source: 'demo' })).concat(list);
  }
  return list;
}

function restoreStarters() {
  const have = new Set(A.ingredients.map(i => i.id));
  const missing = starterIngredients().filter(i => !have.has(i.id));
  A.ingredients = A.ingredients.concat(missing);
  save();
  renderShelves();
  toast('xp', '↺ STARTERS RESTORED', missing.length ? missing.length + ' put back on the shelves' : 'Nothing was missing');
}

/* ---------- loading: server status, documents, tracked jobs ---------- */

async function loadStatus() {
  try {
    const res = await fetch('/api/alchemy/status', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    STATUS = await res.json();
    DOCS = STATUS.docs || [];
    DEMO = false;
  } catch (e) {
    STATUS = null;
    DOCS = [];
    DEMO = true;
  }
}

async function loadJobs() {
  let data = null;
  if (!DEMO) {
    try {
      const res = await fetch('/api/jobs', { cache: 'no-store' });
      if (res.ok) data = await res.json();
    } catch (e) {}
  }
  if (!data) {
    try {
      const res = await fetch('./demo/jobs.json', { cache: 'no-store' });
      if (res.ok) data = await res.json();
    } catch (e) {}
  }
  JOBS = ((data && data.jobs) || []).map(normaliseJob);

  let tracker = null;
  if (!DEMO) {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      if (res.ok) tracker = await res.json();
    } catch (e) {}
  }
  if (!tracker) {
    try { tracker = JSON.parse(localStorage.getItem('jq_state_mirror') || 'null'); } catch (e) {}
  }
  JOB_STATUS = {};
  const tracked = (tracker && tracker.jobs) || {};
  for (const k in tracked) JOB_STATUS[k] = (tracked[k] && tracked[k].status) || 'none';
}

function normaliseJob(r) {
  const n = parseFloat(r['Overall Ranking']);
  return {
    key: r._key,
    title: r['Job Name'] || '(untitled)',
    company: r['Company'] || '',
    location: r['Location'] || '',
    mode: r['Work Mode'] || '',
    summary: r['Summary'] || '',
    why: r["Why It's a Good Fit"] || r['Why It’s a Good Fit'] || '',
    improve: r['How to Improve Fit'] || '',
    url: r['Job Posting URL'] || '',
    overall: Number.isFinite(n) ? n : null,
  };
}

/* ---------- linking a tracked job ---------- */

/** What the tracker knows about a posting, written for the model. */
function jobContext(j) {
  const where = [j.location, j.mode && j.mode !== 'Not specified' ? j.mode : ''].filter(Boolean).join(', ');
  const lines = ['Posting: ' + j.title + (j.company ? ' at ' + j.company : '') + (where ? ' (' + where + ')' : '')];
  if (j.summary) lines.push('Summary: ' + j.summary);
  if (j.why) lines.push("Why it fits me (from my job tracker's analysis): " + j.why);
  if (j.improve) lines.push("Possible gaps to address (from my job tracker's analysis): " + j.improve);
  if (j.url) lines.push('Posting URL: ' + j.url);
  return lines.join('\n');
}

function linkJob(key) {
  const j = JOBS.find(x => x.key === key);
  if (!j) return false;
  const d = A.draft;
  const ctx = jobContext(j);
  if (!d.context.trim() || d.context === d.autoContext) d.context = ctx;
  else if (d.autoContext && d.context.indexOf(d.autoContext) !== -1) d.context = d.context.split(d.autoContext).join(ctx);
  else d.context = d.context.trim() + '\n\n' + ctx;
  d.autoContext = ctx;
  d.jobKey = j.key;
  d.jobLabel = j.title + (j.company ? ' · ' + j.company : '');
  d.recipient.company = j.company;
  d.recipient.role = j.title;
  save();
  renderRecipient();
  return true;
}

function unlinkJob() {
  const d = A.draft;
  if (d.autoContext && d.context.indexOf(d.autoContext) !== -1) {
    d.context = d.context.split(d.autoContext).join('').trim();
  }
  d.jobKey = ''; d.jobLabel = ''; d.autoContext = '';
  save();
  renderRecipient();
}

function searchJobs(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rank = j => (j.key in JOB_STATUS && JOB_STATUS[j.key] in PURSUIT_RANK ? PURSUIT_RANK[JOB_STATUS[j.key]] : 9);
  const pool = terms.length
    ? JOBS.filter(j => { const hay = (j.title + ' ' + j.company).toLowerCase(); return terms.every(t => hay.indexOf(t) !== -1); })
    : JOBS.filter(j => rank(j) < 9);
  return pool.sort((a, b) => rank(a) - rank(b) || (b.overall || 0) - (a.overall || 0)).slice(0, 10);
}

function renderJobResults() {
  const box = $('#jobResults');
  const q = $('#jobSearch').value;
  const hits = searchJobs(q);
  if (!JOBS.length) {
    box.innerHTML = '<div class="job-result"><span class="t">No tracked jobs loaded.</span></div>';
  } else if (!hits.length) {
    box.innerHTML = '<div class="job-result"><span class="t">' +
      (q.trim() ? 'No matches.' : 'Type to search, or mark jobs in the tracker to list them here.') + '</span></div>';
  } else {
    box.innerHTML = hits.map((j, i) =>
      '<div class="job-result' + (i === 0 ? ' active' : '') + '" data-job="' + esc(j.key) + '">' +
        '<span class="s">' + (TRACKER_STATUS[JOB_STATUS[j.key]] || '·') + '</span>' +
        '<span class="t">' + esc(j.title) + ' <span class="c">· ' + esc(j.company) + '</span></span>' +
        (j.overall != null ? '<span class="r">' + Math.round(j.overall) + '</span>' : '') +
      '</div>').join('');
  }
  box.hidden = false;
}

/* ---------- rendering ---------- */

function emptyShelfText(kind) {
  if (kind === 'experience') {
    return 'Nothing here yet. ⚗ DISTILL reads your archive and suggests ingredients, or + writes one by hand.';
  }
  return 'Empty. + writes a new one.';
}

function tileHTML(i, potted) {
  return '<div class="ing k-' + i.kind + (potted ? ' in-pot' : '') + '" draggable="true" tabindex="0" data-id="' +
    esc(i.id) + '" title="' + esc(i.detail) + '">' +
    '<span class="ing-ico">' + KIND[i.kind].icon + '</span>' +
    '<span class="ing-name">' + esc(i.name) + '</span>' +
    '<button class="ing-edit" data-edit="' + esc(i.id) + '" title="Edit" tabindex="-1">✎</button></div>';
}

function renderShelves() {
  const q = $('#ingSearch').value.trim().toLowerCase();
  $('#shelfList').innerHTML = KINDS.map(k => {
    const all = A.ingredients.filter(i => i.kind === k.id);
    const shown = q ? all.filter(i => (i.name + ' ' + i.detail).toLowerCase().indexOf(q) !== -1) : all;
    return '<div class="shelf" data-kind="' + k.id + '">' +
      '<div class="shelf-head"><span class="nm">' + k.icon + ' ' + esc(k.label) + '</span>' +
        '<span class="n">' + all.length + '</span>' +
        (k.id === 'experience'
          ? '<button class="mini-btn distill-btn" data-distill title="Read your archive and suggest experience and persona ingredients">⚗ DISTILL</button>'
          : '') +
        '<button class="mini-btn" data-new="' + k.id + '" title="Write a new ' + esc(k.label.toLowerCase()) + ' ingredient">+</button>' +
      '</div>' +
      '<div class="shelf-desc">' + esc(k.desc) + '</div>' +
      '<div class="shelf-items">' + (shown.length
        ? shown.map(i => tileHTML(i, inPot(i.id))).join('')
        : '<div class="shelf-empty">' + (q ? 'No matches.' : esc(emptyShelfText(k.id))) + '</div>') +
      '</div></div>';
  }).join('');
}

function renderPot() {
  const pot = A.draft.pot;
  $('#cauldron').classList.toggle('has-items', pot.length > 0);
  $('#potCount').textContent = pot.length ? pot.length + ' ingredient' + (pot.length === 1 ? '' : 's') : '';
  $('#potList').innerHTML = pot.length ? pot.map(p => {
    const i = ingById(p.id);
    if (!i) return '';
    const id = esc(i.id);
    return '<div class="pot-item k-' + i.kind + (p.lead ? ' lead' : '') + '" draggable="true" data-pot="' + id + '">' +
      '<span class="ing-ico">' + KIND[i.kind].icon + '</span>' +
      '<div class="pot-text"><div class="pot-name">' + esc(i.name) +
        '<span class="pot-kind">' + esc(KIND[i.kind].label.toUpperCase()) + '</span></div>' +
        (i.detail ? '<div class="pot-detail">' + esc(i.detail) + '</div>' : '') + '</div>' +
      '<button class="pot-btn lead-btn' + (p.lead ? ' on' : '') + '" data-lead="' + id + '" title="' +
        (p.lead ? 'Leading: gets the most space and comes first' : 'Lead with this') + '">★</button>' +
      '<button class="pot-btn" data-edit="' + id + '" title="Edit">✎</button>' +
      '<button class="pot-btn" data-remove="' + id + '" title="Take it out">✕</button>' +
    '</div>';
  }).join('') : '<div class="cauldron-empty">DRAG INGREDIENTS HERE<br>OR CLICK THEM ON THE SHELF</div>';
}

function renderCauldronArt() {
  const bubbles = [[4, 1], [8, 0], [11, 1], [6, 0]].map(([x, y]) =>
    '<rect class="bubble" x="' + x + '" y="' + y + '" width="1" height="1" fill="#c3ff78"/>').join('');
  $('#cauldronArt').innerHTML = spriteSVG(CAULDRON_SPRITE, 16, 12, bubbles);
  $('#flaskIcon').innerHTML = spriteSVG(FLASK_SPRITE, 12, 12);
}

function chips(el, items, selected, onPick) {
  el.innerHTML = items.map(it =>
    '<span class="chip' + (it.id === selected ? ' on' : '') + '" role="button" tabindex="0" data-id="' + esc(it.id) + '"' +
    (it.title ? ' title="' + esc(it.title) + '"' : '') + '>' + esc(it.label) + '</span>').join('');
  el.onclick = e => {
    const c = e.target.closest('.chip');
    if (!c) return;
    sfx.click();
    onPick(c.dataset.id);
  };
  el.onkeydown = e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.chip')) { e.preventDefault(); e.target.click(); }
  };
}

function renderControls() {
  const d = A.draft;
  chips($('#vesselChips'), VESSELS, d.vessel, id => { d.vessel = id; save(); renderControls(); });
  chips($('#lengthChips'), LENGTHS.map(l => ({ id: l.id, label: l.label + ' ~' + (LENGTH_WORDS[d.vessel] || LENGTH_WORDS.cover)[l.id] + 'w' })),
    d.length, id => { d.length = id; save(); renderControls(); });
  chips($('#potencyChips'), POTENCIES, d.potency, id => { d.potency = id; save(); renderControls(); });
  chips($('#refineChips'), REFINES.map(r => ({ id: r, label: r })), null, id => {
    $('#refineInput').value = id;
    refine();
  });
}

function renderRecipient() {
  const d = A.draft;
  $('#rName').value = d.recipient.name;
  $('#rTitle').value = d.recipient.title;
  $('#rCompany').value = d.recipient.company;
  $('#rRole').value = d.recipient.role;
  $('#rContext').value = d.context;
  $('#notes').value = d.notes;
  $('#linkedJob').innerHTML = d.jobKey
    ? '<div class="linked-job"><div class="lj-text"><span class="lj-k">LINKED JOB</span><b>' + esc(d.jobLabel) +
      '</b></div><button class="mini-btn" data-unlink title="Unlink this job">✕</button></div>'
    : '';
}

function docIncluded(doc) {
  if (doc.tooLarge) return false;
  const pref = A.draft.docPrefs[doc.id];
  return pref == null ? !doc.suggestSkip : !!pref;
}

function renderArchive() {
  const list = $('#archiveList');
  if (DEMO) {
    list.innerHTML = '<div class="shelf-empty" style="padding:6px 0">The public demo has no archive. Run locally and ' +
      'this lists your resume and the other documents in Resources/.</div>';
    $('#archiveCount').textContent = '';
    return;
  }
  if (!DOCS.length) {
    list.innerHTML = '<div class="shelf-empty" style="padding:6px 0">No documents found yet.</div>';
    $('#archiveCount').textContent = 'none found';
    $('#archive').open = true;
    return;
  }
  list.innerHTML = DOCS.map(doc => {
    const on = docIncluded(doc);
    const notes = [doc.folder, doc.note, doc.tooLarge ? 'too large to send' : ''].filter(Boolean).join(' · ');
    return '<label class="doc-row' + (on ? '' : ' off') + '"><input type="checkbox" data-doc="' + esc(doc.id) + '"' +
      (on ? ' checked' : '') + (doc.tooLarge ? ' disabled' : '') + '>' +
      '<span class="dn">' + esc(doc.name) + (notes ? '<small>' + esc(notes) + '</small>' : '') + '</span>' +
      '<span class="tag">' + esc(doc.kind) + '</span><span class="hint">' + fmtSize(doc.size) + '</span></label>';
  }).join('');
  const n = DOCS.filter(docIncluded).length;
  $('#archiveCount').textContent = n + ' of ' + DOCS.length + ' documents';
}

function setElixirStatus(text, cls) {
  const el = $('#elixirStatus');
  el.textContent = text || '';
  el.className = 'elixir-status' + (cls ? ' ' + cls : '');
}

function renderMeta() {
  const d = A.draft;
  const bits = [];
  if (metaNote) bits.push('<span class="meta-err">' + esc(metaNote) + '</span>');
  const n = wordCount($('#letter').value);
  if (n) bits.push('<b>' + n + ' words</b>');
  const run = d.lastRun;
  if (run && run.usage && d.letter) {
    const u = run.usage;
    bits.push(esc(run.model || ''));
    bits.push(fmtTokens((u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0)) + ' in' +
      (u.cacheRead ? ' (' + fmtTokens(u.cacheRead) + ' from cache)' : '') + ' · ' + fmtTokens(u.output) + ' out');
  }
  $('#elixirMeta').innerHTML = bits.join(' · ');
  $('#btnUndo').hidden = !d.prevLetter || brewing != null;
}

function renderElixir() {
  $('#letter').value = A.draft.letter || '';
  renderMeta();
}

function renderStationNote() {
  $('#stationNote').textContent = DEMO
    ? 'demo · saved in this browser only'
    : DOCS.length + ' archive docs · ' + A.ingredients.length + ' ingredients · ' + ((STATUS && STATUS.model) || '');
}

function renderBanner() {
  const el = $('#setupBanner');
  let html = '';
  if (DEMO) {
    html = '<b>DEMO</b>Brewing is switched off on the public demo: it needs Job Quest running on your machine with ' +
      'your own Anthropic credentials. Everything else works here and saves in this browser.';
    el.classList.add('demo');
  } else if (STATUS && !STATUS.sdk) {
    html = '<b>SETUP</b>To brew letters, install the Anthropic SDK: <code>python3 -m pip install anthropic</code>, ' +
      'then restart serve.py.';
  } else if (STATUS && !STATUS.credentials) {
    html = '<b>SETUP</b>No Anthropic credentials found yet. Run <code>ant auth login</code>, or copy ' +
      '<code>.env.example</code> to <code>.env</code>, add your API key and restart serve.py.';
  }
  el.innerHTML = html;
  el.hidden = !html;
}

function renderAll() {
  renderShelves();
  renderPot();
  renderControls();
  renderRecipient();
  renderArchive();
  renderElixir();
  renderStationNote();
  renderBanner();
}

/* ---------- the cauldron ---------- */

function addToPot(id, beforeId) {
  if (!ingById(id)) return;
  if (inPot(id)) { if (beforeId) movePot(id, beforeId); return; }
  const entry = { id, lead: false };
  const at = beforeId ? A.draft.pot.findIndex(p => p.id === beforeId) : -1;
  if (at === -1) A.draft.pot.push(entry); else A.draft.pot.splice(at, 0, entry);
  sfx.plop();
  save(); renderPot(); renderShelves();
}

function movePot(id, beforeId) {
  if (id === beforeId) return;
  const pot = A.draft.pot;
  const from = pot.findIndex(p => p.id === id);
  if (from === -1) return;
  const [entry] = pot.splice(from, 1);
  const at = beforeId ? pot.findIndex(p => p.id === beforeId) : -1;
  if (at === -1) pot.push(entry); else pot.splice(at, 0, entry);
  sfx.click();
  save(); renderPot();
}

function removeFromPot(id) {
  A.draft.pot = A.draft.pot.filter(p => p.id !== id);
  sfx.out();
  save(); renderPot(); renderShelves();
}

function toggleLead(id) {
  const p = A.draft.pot.find(x => x.id === id);
  if (!p) return;
  p.lead = !p.lead;
  sfx.click();
  save(); renderPot();
}

/* ---------- brewing ---------- */

/** The request body for /api/alchemy/brew. */
function buildPayload(revise) {
  const d = A.draft;
  const payload = {
    recipe: {
      vessel: d.vessel,
      length: d.length,
      recipient: Object.assign({}, d.recipient),
      context: d.context,
      ingredients: d.pot.map(p => {
        const i = ingById(p.id);
        return i ? { kind: i.kind, name: i.name, detail: i.detail, lead: !!p.lead } : null;
      }).filter(Boolean),
      notes: d.notes,
    },
    docs: DOCS.filter(docIncluded).map(doc => doc.id),
    potency: d.potency,
  };
  if (revise) payload.revise = revise;
  return payload;
}

/** Split complete lines off an NDJSON buffer, hand each parsed event to
 *  onEvent, and return whatever partial line is left over. */
function drainLines(buf, onEvent) {
  let nl;
  while ((nl = buf.indexOf('\n')) !== -1) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let ev;
    try { ev = JSON.parse(line); } catch (e) { continue; }
    onEvent(ev);
  }
  return buf;
}

async function readEvents(body, onEvent) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf = drainLines(buf + decoder.decode(value, { stream: true }), onEvent);
  }
  drainLines(buf + decoder.decode() + '\n', onEvent);
}

async function errorText(res) {
  try {
    const data = await res.json();
    if (data && data.error) return data.error;
  } catch (e) {}
  return 'serve.py answered HTTP ' + res.status;
}

function setBrewing(on, label) {
  document.body.classList.toggle('brewing', on);
  const b = $('#btnBrew');
  b.classList.toggle('stop', on);
  b.textContent = on ? '✕ STOP ' + label : '⚗ BREW LETTER';
  $('#letter').readOnly = on;
  $('#btnRefine').disabled = on;
  if (on) setElixirStatus('🫧 STEEPING…', 'busy');
  renderMeta();
}

async function brew(revise) {
  if (brewing) return;
  if (DEMO) { showDemoNotice(); return; }
  const payload = buildPayload(revise);
  const r = payload.recipe;
  if (!revise && !r.ingredients.length && !payload.docs.length && !r.context.trim()) {
    sfx.fail();
    toast('err', '⚗ EMPTY CAULDRON', 'Add some ingredients, link a job or pick archive documents first.');
    return;
  }

  const ta = $('#letter');
  const before = ta.value;
  let text = '';
  let result = null;
  let failure = null;
  metaNote = '';
  brewing = new AbortController();
  setBrewing(true, revise ? 'REFINING' : 'BREWING');
  sfx.plop();

  try {
    const res = await fetch('/api/alchemy/brew', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: brewing.signal,
    });
    if (!res.ok || !res.body) throw new Error(await errorText(res));
    await readEvents(res.body, ev => {
      if (ev.type === 'status') {
        setElixirStatus(ev.phase === 'writing' ? '✒ WRITING…' : '🫧 STEEPING…', 'busy');
      } else if (ev.type === 'text') {
        text += ev.text;
        ta.value = text;
        ta.scrollTop = ta.scrollHeight;
        renderMeta();
      } else if (ev.type === 'fallback') {
        toast('xp', '⚗ BACKUP CAULDRON', 'Finished on ' + (ev.model || 'a fallback model'));
      } else if (ev.type === 'done') {
        result = ev;
      } else if (ev.type === 'error') {
        failure = ev;
      }
    });
  } catch (e) {
    failure = e && e.name === 'AbortError'
      ? { kind: 'stopped', message: 'Stopped.' }
      : { kind: 'network', message: (e && e.message) || 'Lost the connection to serve.py.' };
  }
  brewing = null;
  setBrewing(false);

  const d = A.draft;
  if (failure && failure.kind === 'stopped') {
    if (text.trim()) { d.prevLetter = before; d.letter = text; } else { ta.value = before; }
    d.lastRun = null;
    setElixirStatus('■ STOPPED', '');
  } else if (failure || !result) {
    ta.value = before;  // a failed brew never replaces the letter you had
    showFailure(failure || { kind: 'network', message: 'The connection closed before the letter was finished.' });
  } else {
    d.prevLetter = before;
    d.letter = text.trim();
    d.lastRun = { model: result.model, usage: result.usage, stopReason: result.stopReason, at: new Date().toISOString() };
    ta.value = d.letter;
    if (result.stopReason === 'max_tokens') {
      setElixirStatus('⚠ CUT OFF', 'err');
      toast('err', '⚠ CUT OFF', 'The letter hit the length limit before it finished.');
    } else {
      setElixirStatus('✓ ' + (revise ? 'REFINED' : 'BREWED'), 'ok');
      sfx.done();
      toast('achv', revise ? '↻ REFINED' : '⚗ ELIXIR BREWED', wordCount(d.letter) + ' words');
      if (revise) $('#refineInput').value = '';
    }
  }
  save();
  renderMeta();
}

function refine() {
  const letter = $('#letter').value.trim();
  const instruction = $('#refineInput').value.trim();
  if (!letter) { toast('err', '↻ NOTHING TO REFINE', 'Brew a letter first.'); return; }
  if (!instruction) { $('#refineInput').focus(); toast('err', '↻ HOW?', 'Say what to change, or pick a chip.'); return; }
  brew({ previous: letter, instruction });
}

function showFailure(f) {
  sfx.fail();
  setElixirStatus('✕ FAILED', 'err');
  metaNote = f.message || 'Something went wrong.';
  renderMeta();
  if (f.kind === 'auth' || f.kind === 'setup') {
    openModal('⚙ SETUP NEEDED',
      '<div class="dblock"><h4>' + (f.kind === 'setup' ? 'Install the SDK' : 'Credentials') + '</h4><p>' + esc(f.message) + '</p></div>' +
      setupHelpHTML());
  } else {
    toast('err', '✕ BREW FAILED', f.message);
  }
}

function setupHelpHTML() {
  return '<div class="dblock"><h4>One-time setup</h4><ul class="bullets">' +
    '<li>Install the SDK: <code>python3 -m pip install anthropic</code>, then restart serve.py.</li>' +
    '<li>Sign in with <code>ant auth login</code> (install it with <code>brew install anthropics/tap/ant</code>). ' +
      'No restart needed.</li>' +
    '<li>Or use an API key: copy <code>.env.example</code> to <code>.env</code> next to serve.py, paste the key ' +
      'after <code>ANTHROPIC_API_KEY=</code>, and restart serve.py. <code>.env</code> is gitignored.</li>' +
    '</ul></div>';
}

function showDemoNotice() {
  sfx.fail();
  openModal('⚗ BREWING NEEDS YOUR MACHINE',
    '<div class="dblock"><h4>This is the public demo</h4>' +
      '<p>Writing a letter sends your recipe and your own documents to Claude, so it only runs when Job Quest is ' +
      'running locally with your Anthropic credentials. Shelves, the cauldron and the grimoire all work here and ' +
      'save in this browser.</p></div>' + setupHelpHTML());
}

/* ---------- letters: copy, download, grimoire ---------- */

function copyLetter() {
  const text = $('#letter').value;
  if (!text.trim()) return;
  navigator.clipboard.writeText(text).then(() => toast('xp', '📋 COPIED', wordCount(text) + ' words')).catch(() => {});
}

function letterTitle() {
  const d = A.draft;
  const v = VESSELS.find(x => x.id === d.vessel) || VESSELS[0];
  const who = d.recipient.company || d.recipient.name;
  return [v.name, who, d.recipient.role].filter(Boolean).join(' · ');
}

function downloadLetter() {
  const text = $('#letter').value;
  if (!text.trim()) return;
  const name = slug([A.draft.recipient.company || 'letter', A.draft.recipient.role].filter(Boolean).join(' ')) || 'letter';
  const blob = new Blob([text], { type: 'text/plain' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name + '-' + todayISO() + '.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}

function draftSnapshot() {
  const snap = JSON.parse(JSON.stringify(A.draft));
  delete snap.letter; delete snap.prevLetter; delete snap.lastRun;
  return snap;
}

function saveLetter() {
  const letter = $('#letter').value.trim();
  if (!letter) { toast('err', '📖 NOTHING TO SAVE', 'Brew or write a letter first.'); return; }
  const last = A.grimoire[0];
  if (last && last.letter === letter) { toast('xp', '📖 ALREADY SAVED', last.title); return; }
  A.grimoire.unshift({ id: uid('L'), title: letterTitle(), created: new Date().toISOString(), letter, recipe: draftSnapshot() });
  A.grimoire = A.grimoire.slice(0, 200);
  save();
  sfx.mark();
  toast('achv', '📖 SAVED TO GRIMOIRE', A.grimoire[0].title);
}

function openGrimoire() {
  const rows = A.grimoire.map(g =>
    '<div class="grim-item" data-grim="' + esc(g.id) + '">' +
      '<div class="grim-head"><span class="t">' + esc(g.title) + '</span><span class="d">' +
        esc(String(g.created).slice(0, 10)) + ' · ' + wordCount(g.letter) + 'w</span></div>' +
      '<div class="grim-preview">' + esc(g.letter.slice(0, 280)) + '</div>' +
      '<div class="grim-actions"><button data-act="load">⤴ LOAD</button><button data-act="copy">📋 COPY</button>' +
      '<span class="toolbar-spacer" style="flex:1"></span><button data-act="delete" title="Delete">✕</button></div>' +
    '</div>').join('');
  openModal('📖 GRIMOIRE · ' + A.grimoire.length + ' SAVED',
    rows || '<div class="dblock"><p>No saved letters yet. Brew one, then hit 📖 SAVE under the letter.</p></div>',
    e => {
      const btn = e.target.closest('[data-act]');
      const item = e.target.closest('[data-grim]');
      if (!btn || !item) return;
      const g = A.grimoire.find(x => x.id === item.dataset.grim);
      if (!g) return;
      if (btn.dataset.act === 'copy') {
        navigator.clipboard.writeText(g.letter).then(() => toast('xp', '📋 COPIED', g.title)).catch(() => {});
      } else if (btn.dataset.act === 'delete') {
        if (!confirm('Delete "' + g.title + '" from the grimoire?')) return;
        A.grimoire = A.grimoire.filter(x => x.id !== g.id);
        save(); sfx.out(); openGrimoire();
      } else if (btn.dataset.act === 'load') {
        const current = $('#letter').value.trim();
        const saved = A.grimoire.some(x => x.letter === current);
        if (current && !saved && !confirm('Replace the letter on the parchment? It is not saved in the grimoire.')) return;
        const recipe = Object.assign(emptyDraft(), JSON.parse(JSON.stringify(g.recipe || {})));
        recipe.pot = (recipe.pot || []).filter(p => ingById(p.id));
        recipe.docPrefs = A.draft.docPrefs;
        recipe.prevLetter = current;
        recipe.letter = g.letter;
        recipe.lastRun = null;
        A.draft = recipe;
        save(); closeModal(); renderAll(); sfx.mark();
        setElixirStatus('📖 LOADED', 'ok');
      }
    });
}

/* ---------- ingredient editor ---------- */

function openEditor(id, kind) {
  const ing = id ? ingById(id) : null;
  let k = ing ? ing.kind : (KIND[kind] ? kind : 'custom');
  const pick = () => KINDS.map(x =>
    '<span class="chip' + (x.id === k ? ' on' : '') + '" data-kindpick="' + x.id + '">' + x.icon + ' ' + esc(x.label) + '</span>').join('');
  openModal(ing ? '✎ EDIT INGREDIENT' : '+ NEW INGREDIENT',
    '<div class="kind-picker" id="edKinds">' + pick() + '</div>' +
    '<label class="field"><span>Name (what the tile says)</span><input type="text" id="edName" maxlength="60" value="' +
      esc(ing ? ing.name : '') + '" placeholder="e.g. Launched the referral program"></label>' +
    '<label class="field"><span>Detail (what the model reads)</span><textarea id="edDetail" rows="5" maxlength="1500" ' +
      'placeholder="The specifics: where, what you did, the result. Numbers help.">' + esc(ing ? ing.detail : '') + '</textarea></label>' +
    (ing ? '' : '<label class="doc-row" style="border:0"><input type="checkbox" id="edToPot" checked><span class="dn">Also drop it in the cauldron</span></label>') +
    '<div class="ed-error" id="edError"></div>' +
    '<div class="modal-actions"><button class="apply-btn" data-act="save">✓ SAVE</button>' +
      '<button data-act="cancel">CANCEL</button><span class="toolbar-spacer"></span>' +
      (ing ? '<button class="danger-btn" data-act="delete">✕ DELETE</button>' : '') + '</div>',
    e => {
      const kp = e.target.closest('[data-kindpick]');
      if (kp) { k = kp.dataset.kindpick; $('#edKinds').innerHTML = pick(); sfx.click(); return; }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'cancel') return closeModal();
      if (btn.dataset.act === 'delete') {
        if (!confirm('Delete the "' + ing.name + '" ingredient?')) return;
        A.ingredients = A.ingredients.filter(x => x.id !== ing.id);
        A.draft.pot = A.draft.pot.filter(p => p.id !== ing.id);
        save(); closeModal(); renderShelves(); renderPot(); renderStationNote(); sfx.out();
        return;
      }
      const name = $('#edName').value.trim();
      const detail = $('#edDetail').value.trim();
      if (!name) { $('#edError').textContent = 'Give it a name.'; return; }
      if (ing) {
        Object.assign(ing, { kind: k, name, detail, edited: new Date().toISOString() });
      } else {
        const fresh = { id: uid('i'), kind: k, name, detail, source: 'custom', created: new Date().toISOString() };
        A.ingredients.push(fresh);
        const toPot = $('#edToPot');
        if (toPot && toPot.checked) A.draft.pot.push({ id: fresh.id, lead: false });
      }
      save(); closeModal(); renderShelves(); renderPot(); renderStationNote(); sfx.mark();
    });
  setTimeout(() => { const el = $('#edName'); if (el) el.focus(); }, 30);
}

/* ---------- distilling ingredients from the archive ---------- */

function openDistill() {
  if (DEMO) { showDemoNotice(); return; }
  const docs = DOCS.filter(docIncluded);
  if (!docs.length) {
    openModal('⚗ DISTILL', '<div class="dblock"><p>Tick at least one document in the 📚 Archive (under the cauldron) first. ' +
      'Distilling reads those documents and suggests ingredients from them.</p></div>');
    $('#archive').open = true;
    return;
  }
  openModal('⚗ DISTILL FROM YOUR ARCHIVE',
    '<div class="dblock"><p>Claude reads these documents and proposes experience and persona ingredients. ' +
      'You choose which ones go on the shelves.</p>' +
      '<ul class="bullets" style="margin-top:10px">' + docs.map(d => '<li>' + esc(d.name) + '</li>').join('') + '</ul></div>' +
    '<label class="field"><span>Focus (optional)</span><input type="text" id="dsFocus" ' +
      'placeholder="e.g. my growth and business work, or my leadership"></label>' +
    '<div class="modal-actions"><button class="distill-btn" data-act="run">⚗ DISTILL</button><button data-act="cancel">CANCEL</button></div>',
    e => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      if (btn.dataset.act === 'cancel') return closeModal();
      if (btn.dataset.act === 'run') runDistill(docs.map(d => d.id), $('#dsFocus').value.trim());
    });
}

async function runDistill(docIds, focus) {
  $('#modalBody').innerHTML = '<div class="spinner-row"><span class="spinner"></span>' +
    'Reading your documents and distilling ingredients. This can take a minute…</div>';
  modalCtl = null;
  const seq = modalSeq;
  const stillHere = () => modalOpen() && modalSeq === seq;
  let data;
  try {
    const res = await fetch('/api/alchemy/distill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docs: docIds, focus, existing: A.ingredients.filter(i => i.kind === 'experience' || i.kind === 'trait').map(i => i.name) }),
    });
    data = await res.json().catch(() => ({ ok: false, error: 'serve.py answered HTTP ' + res.status }));
    if (!res.ok || !data.ok) throw Object.assign(new Error(data.error || 'Distilling failed.'), { kind: data.kind });
  } catch (e) {
    if (!stillHere()) return;
    if (e.kind === 'auth' || e.kind === 'setup') { showFailure({ kind: e.kind, message: e.message }); return; }
    sfx.fail();
    $('#modalBody').innerHTML = '<div class="dblock"><h4>Distilling failed</h4><p>' + esc(e.message) + '</p></div>';
    return;
  }
  if (!stillHere()) return;
  const have = new Set(A.ingredients.map(i => i.name.toLowerCase()));
  const found = (data.ingredients || []).filter(i => KIND[i.kind] && !have.has(i.name.toLowerCase()));
  if (!found.length) {
    $('#modalBody').innerHTML = '<div class="dblock"><p>Nothing new: your shelves already cover what is in these documents.</p></div>';
    return;
  }
  sfx.done();
  $('#modalBody').innerHTML =
    '<div class="dblock"><p>' + found.length + ' ingredients distilled. Untick any you don’t want, and edit the rest later with ✎.</p></div>' +
    '<div class="distill-list">' + found.map((i, n) =>
      '<label class="distill-item k-' + i.kind + '"><input type="checkbox" data-pick="' + n + '" checked>' +
        '<div><div class="nm">' + KIND[i.kind].icon + ' ' + esc(i.name) + '</div><div class="dt">' + esc(i.detail) + '</div></div></label>').join('') +
    '</div>' +
    '<div class="modal-actions"><button class="apply-btn" data-act="add">✓ ADD TO SHELVES</button><button data-act="cancel">CANCEL</button></div>';
  modalCtl = e => {
    const box = e.target.closest('[data-pick]');
    if (box) { box.closest('.distill-item').classList.toggle('off', !box.checked); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'cancel') return closeModal();
    const picked = Array.from(document.querySelectorAll('[data-pick]')).filter(b => b.checked).map(b => found[Number(b.dataset.pick)]);
    const now = new Date().toISOString();
    picked.forEach(i => A.ingredients.push({ id: uid('d'), kind: i.kind, name: i.name, detail: i.detail, source: 'distilled', created: now }));
    save(); closeModal(); renderShelves(); renderStationNote(); sfx.mark();
    toast('achv', '⚗ DISTILLED', picked.length + ' new ingredients on the shelves');
  };
}

/* ---------- help ---------- */

function showHelp() {
  const s = STATUS || {};
  const cred = { env: 'API key (.env or environment)', profile: '`ant auth login` profile' }[s.credentials] || 'none found yet';
  openModal('❓ HOW THE STATION WORKS',
    '<div class="dblock"><h4>Recipe</h4><ul class="bullets">' +
      '<li><b>Shelves</b> hold ingredients: experience, persona, lens, tone and special one-offs. Drag them into the ' +
        'cauldron or click them. ✎ edits one; + writes a new one.</li>' +
      '<li><b>⚗ DISTILL</b> reads your archive and suggests experience and persona ingredients for you to keep or drop.</li>' +
      '<li><b>★</b> in the cauldron marks an ingredient to lead with. Drag to reorder; drag back to the shelves to remove.</li>' +
      '<li><b>Recipient</b>: link a tracked job (or open one in the tracker and hit ⚗ BREW LETTER) to fill in the company, ' +
        'role and what the tracker knows about the posting. Paste the full job description for a sharper letter.</li>' +
      '<li><b>Vessel</b> picks the form, <b>Length</b> the size, <b>Potency</b> how hard the model thinks.</li>' +
      '<li>The letter is editable. <b>↻ REFINE</b> revises it, keeping your hand edits; <b>↶ PREVIOUS</b> undoes the last brew.</li>' +
    '</ul></div>' +
    '<div class="dblock"><h4>Engine</h4><div class="statgrid">' +
      '<div class="statcell"><div class="k">Mode</div><div class="v">' + (DEMO ? 'Public demo' : 'Local') + '</div></div>' +
      '<div class="statcell"><div class="k">Model</div><div class="v">' + esc(s.model || '—') + '</div></div>' +
      '<div class="statcell"><div class="k">SDK</div><div class="v">' + esc(s.sdk ? 'anthropic ' + s.sdk : (DEMO ? '—' : 'not installed')) + '</div></div>' +
      '<div class="statcell"><div class="k">Credentials</div><div class="v">' + esc(DEMO ? '—' : cred) + '</div></div>' +
    '</div></div>' +
    '<div class="dblock"><h4>What gets sent</h4><p>Each brew sends the ticked archive documents, the recipe and the ' +
      'ingredients to the Anthropic API from serve.py on your machine. Documents go first and are cached for a few ' +
      'minutes, so brewing again or refining shortly after costs less.</p></div>' +
    '<div class="dblock"><h4>Where it is saved</h4><p>' + (DEMO
      ? 'In this browser only (localStorage).'
      : 'Ingredients, the current draft and the grimoire live in <b>alchemy_state.json</b> next to serve.py, with a ' +
        'rolling backup. It is gitignored, like your tracker progress.') + '</p></div>' +
    '<div class="dblock"><h4>Keyboard</h4>' +
      '<div class="help-row"><span class="kbd">Ctrl/⌘ + Enter</span>Brew</div>' +
      '<div class="help-row"><span class="kbd">Esc</span>Close this window</div></div>' +
    (DEMO ? '' : setupHelpHTML()) +
    '<div class="modal-actions"><button data-act="starters">↺ RESTORE STARTER INGREDIENTS</button></div>',
    e => { if (e.target.closest('[data-act="starters"]')) restoreStarters(); });
}

/* ---------- events ---------- */

function clearDropMarks() {
  document.querySelectorAll('.drop-ok, .drop-before, .dragging-src').forEach(el =>
    el.classList.remove('drop-ok', 'drop-before', 'dragging-src'));
}

function wireDragAndDrop() {
  const shelves = $('#shelves');
  const cauldron = $('#cauldron');

  shelves.addEventListener('dragstart', e => {
    const tile = e.target.closest('.ing');
    if (!tile) return;
    const ing = ingById(tile.dataset.id);
    dragging = { type: 'shelf', id: tile.dataset.id };
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('text/plain', ing ? ing.name : '');  // Firefox needs data to start a drag
    tile.classList.add('dragging-src');
  });
  cauldron.addEventListener('dragstart', e => {
    const item = e.target.closest('.pot-item');
    if (!item) return;
    const ing = ingById(item.dataset.pot);
    dragging = { type: 'pot', id: item.dataset.pot };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ing ? ing.name : '');
    item.classList.add('dragging-src');
  });
  document.addEventListener('dragend', () => { dragging = null; clearDropMarks(); });

  cauldron.addEventListener('dragover', e => {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = dragging.type === 'shelf' ? 'copy' : 'move';
    cauldron.classList.add('drop-ok');
    const over = e.target.closest('.pot-item');
    document.querySelectorAll('.pot-item.drop-before').forEach(el => { if (el !== over) el.classList.remove('drop-before'); });
    if (over && over.dataset.pot !== dragging.id) over.classList.add('drop-before');
  });
  cauldron.addEventListener('dragleave', e => {
    if (!cauldron.contains(e.relatedTarget)) clearDropMarks();
  });
  cauldron.addEventListener('drop', e => {
    if (!dragging) return;
    e.preventDefault();
    const over = e.target.closest('.pot-item');
    const beforeId = over ? over.dataset.pot : null;
    if (dragging.type === 'shelf') addToPot(dragging.id, beforeId);
    else movePot(dragging.id, beforeId);
    dragging = null;
    clearDropMarks();
  });

  // drag a cauldron ingredient back onto the shelves to take it out
  shelves.addEventListener('dragover', e => {
    if (!dragging || dragging.type !== 'pot') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    shelves.classList.add('drop-ok');
  });
  shelves.addEventListener('dragleave', e => {
    if (!shelves.contains(e.relatedTarget)) shelves.classList.remove('drop-ok');
  });
  shelves.addEventListener('drop', e => {
    if (!dragging || dragging.type !== 'pot') return;
    e.preventDefault();
    removeFromPot(dragging.id);
    dragging = null;
    clearDropMarks();
  });
}

function wireEvents() {
  wireDragAndDrop();

  $('#shelves').addEventListener('click', e => {
    const edit = e.target.closest('[data-edit]');
    if (edit) { e.stopPropagation(); openEditor(edit.dataset.edit); return; }
    const fresh = e.target.closest('[data-new]');
    if (fresh) { openEditor(null, fresh.dataset.new); return; }
    if (e.target.closest('[data-distill]')) { openDistill(); return; }
    const tile = e.target.closest('.ing');
    if (tile) { if (inPot(tile.dataset.id)) removeFromPot(tile.dataset.id); else addToPot(tile.dataset.id); }
  });
  $('#shelves').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tile = e.target.closest('.ing');
    if (!tile || e.target !== tile) return;
    e.preventDefault();
    if (inPot(tile.dataset.id)) removeFromPot(tile.dataset.id); else addToPot(tile.dataset.id);
  });
  $('#ingSearch').addEventListener('input', renderShelves);
  $('#btnNewIng').addEventListener('click', () => openEditor(null, 'custom'));

  $('#cauldron').addEventListener('click', e => {
    const lead = e.target.closest('[data-lead]');
    if (lead) return toggleLead(lead.dataset.lead);
    const rm = e.target.closest('[data-remove]');
    if (rm) return removeFromPot(rm.dataset.remove);
    const edit = e.target.closest('[data-edit]');
    if (edit) return openEditor(edit.dataset.edit);
  });

  // recipient fields
  [['#rName', 'name'], ['#rTitle', 'title'], ['#rCompany', 'company'], ['#rRole', 'role']].forEach(([sel, key]) => {
    $(sel).addEventListener('input', e => { A.draft.recipient[key] = e.target.value; save(); });
  });
  $('#rContext').addEventListener('input', e => { A.draft.context = e.target.value; save(); });
  $('#notes').addEventListener('input', e => { A.draft.notes = e.target.value; save(); });

  // tracked-job search
  const js = $('#jobSearch');
  js.addEventListener('input', renderJobResults);
  js.addEventListener('focus', renderJobResults);
  js.addEventListener('blur', () => setTimeout(() => { $('#jobResults').hidden = true; }, 160));
  js.addEventListener('keydown', e => {
    const box = $('#jobResults');
    const rows = Array.from(box.querySelectorAll('[data-job]'));
    const at = rows.findIndex(r => r.classList.contains('active'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!rows.length) return;
      const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      rows.forEach((r, i) => r.classList.toggle('active', i === next));
    } else if (e.key === 'Enter' && rows.length) {
      e.preventDefault();
      pickJob(rows[Math.max(0, at)].dataset.job);
    } else if (e.key === 'Escape') {
      box.hidden = true;
    }
  });
  $('#jobResults').addEventListener('mousedown', e => {
    const row = e.target.closest('[data-job]');
    if (row) { e.preventDefault(); pickJob(row.dataset.job); }
  });
  $('#linkedJob').addEventListener('click', e => { if (e.target.closest('[data-unlink]')) { unlinkJob(); sfx.out(); } });

  // archive
  $('#archiveList').addEventListener('change', e => {
    const box = e.target.closest('[data-doc]');
    if (!box) return;
    A.draft.docPrefs[box.dataset.doc] = box.checked;
    save();
    renderArchive();
  });

  // brew / letter
  $('#btnBrew').addEventListener('click', () => { if (brewing) brewing.abort(); else brew(); });
  $('#letter').addEventListener('input', e => { A.draft.letter = e.target.value; save(); renderMeta(); });
  $('#btnCopy').addEventListener('click', copyLetter);
  $('#btnDownload').addEventListener('click', downloadLetter);
  $('#btnSaveLetter').addEventListener('click', saveLetter);
  $('#btnUndo').addEventListener('click', () => {
    const d = A.draft;
    [d.letter, d.prevLetter] = [d.prevLetter, $('#letter').value];
    d.lastRun = null;
    save(); renderElixir(); sfx.click();
    setElixirStatus('↶ PREVIOUS', '');
  });
  $('#btnClearLetter').addEventListener('click', () => {
    const cur = $('#letter').value;
    if (!cur.trim()) return;
    A.draft.prevLetter = cur;
    A.draft.letter = '';
    A.draft.lastRun = null;
    save(); renderElixir(); setElixirStatus('', ''); sfx.out();
  });
  $('#btnRefine').addEventListener('click', refine);
  $('#refineInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); refine(); } });

  // HUD
  $('#btnBoard').addEventListener('click', () => { location.href = './index.html'; });
  $('#btnGrimoire').addEventListener('click', () => { sfx.click(); openGrimoire(); });
  $('#btnHelp').addEventListener('click', () => { sfx.click(); showHelp(); });
  $('#btnSound').addEventListener('click', () => {
    soundOn = !soundOn;
    localStorage.setItem('jq_sound', soundOn ? 'on' : 'off');
    $('#btnSound').textContent = soundOn ? '🔊' : '🔇';
    if (soundOn) sfx.mark();
  });
  $('#btnCrt').addEventListener('click', () => {
    document.body.classList.toggle('no-crt');
    localStorage.setItem('jq_crt', document.body.classList.contains('no-crt') ? 'off' : 'on');
  });

  $('#modal').addEventListener('click', e => {
    if (e.target.id === 'modal' || e.target.closest('#modalClose')) return closeModal();
    if (modalCtl) modalCtl(e);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modalOpen()) { closeModal(); return; }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !modalOpen()) { e.preventDefault(); if (!brewing) brew(); }
  });

  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); });
}

function pickJob(key) {
  if (linkJob(key)) {
    sfx.mark();
    toast('xp', '🔗 JOB LINKED', A.draft.jobLabel);
  }
  $('#jobSearch').value = '';
  $('#jobResults').hidden = true;
}

/* ---------- boot ---------- */

async function boot() {
  if (localStorage.getItem('jq_crt') === 'off') document.body.classList.add('no-crt');
  $('#btnSound').textContent = soundOn ? '🔊' : '🔇';
  renderCauldronArt();

  await loadStatus();
  if (DEMO) {
    document.body.classList.add('is-demo');
    setSaveDot('demo', 'DEMO · LOCAL');
  }
  await loadState();
  await loadJobs();
  if (!DEMO) setSaveDot('', 'READY');

  // Arriving from the tracker's "⚗ BREW LETTER" button: ?job=<job key>
  const params = new URLSearchParams(location.search);
  const key = params.get('job');
  if (key) {
    if (key !== A.draft.jobKey && linkJob(key)) toast('xp', '🔗 JOB LINKED', A.draft.jobLabel);
    history.replaceState(null, '', location.pathname);
  }

  wireEvents();
  renderAll();
}

boot();
