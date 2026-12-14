/**
 * Tests the Alchemy Station page logic in tracker/alchemy.js by loading the
 * real file under a minimal DOM shim -- no browser, no dependencies.
 *
 *     node tools/test_alchemy_ui.mjs
 *
 * Covers: the streamed-response parser, demo detection, which saved copy wins
 * on load, starter seeding, the request body sent to /api/alchemy/brew, and
 * linking a tracked job. Also checks the tracker's dossier links here.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2] || path.join(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'tracker/alchemy.js'), 'utf8')
  .replace(/\nboot\(\);\s*$/, '\n');   // don't boot the page
const appSrc = fs.readFileSync(path.join(ROOT, 'tracker/app.js'), 'utf8');

/* ---------- minimal DOM shim ---------- */
function makeEl(id) {
  const el = {
    id, _cls: new Set(), textContent: '', innerHTML: '', value: '', dataset: {}, style: {}, hidden: false,
    classList: {
      add: c => el._cls.add(c), remove: (...cs) => cs.forEach(c => el._cls.delete(c)),
      contains: c => el._cls.has(c), toggle: (c, on) => { (on ?? !el._cls.has(c)) ? el._cls.add(c) : el._cls.delete(c); },
    },
    addEventListener() {}, appendChild() {}, remove() {}, focus() {},
    querySelector: () => makeEl('x'), querySelectorAll: () => [], closest: () => null,
    setAttribute() {}, getAttribute: () => null,
  };
  Object.defineProperty(el, 'className', {
    get: () => [...el._cls].join(' '),
    set: v => { el._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
  });
  return el;
}
const els = new Map();
const get = id => { const k = String(id); if (!els.has(k)) els.set(k, makeEl(k)); return els.get(k); };
const def = (k, v) => Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true });

globalThis.document = {
  body: makeEl('body'), querySelector: s => get(s), querySelectorAll: () => [],
  createElement: t => makeEl(t), addEventListener() {}, visibilityState: 'visible',
};
globalThis.window = { addEventListener() {}, open() {} };
def('navigator', { clipboard: { writeText: async () => {} } });
const store = {};
def('localStorage', {
  getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
});
globalThis.setTimeout = () => 0;              // suppress deferred saves and UI work
globalThis.clearTimeout = () => {};
let fetchImpl = async () => ({ ok: false, status: 404 });
const fetched = [];
globalThis.fetch = (u, o) => { fetched.push([u, (o && o.method) || 'GET']); return fetchImpl(u, o); };
const ok = data => ({ ok: true, status: 200, json: async () => data });

const app = new Function(src + `
  return {
    drainLines, loadStatus, loadState, buildPayload, linkJob, unlinkJob, jobContext, docIncluded,
    starterIngredients, adoptState, emptyState, A,
    get DEMO() { return DEMO; }, set DEMO(v) { DEMO = v; },
    get DOCS() { return DOCS; }, set DOCS(v) { DOCS = v; },
    set JOBS(v) { JOBS = v; },
  };`)();

/* ---------- checks ---------- */
let fails = 0;
const check = (name, cond, extra = '') => {
  if (!cond) fails++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};
const reset = () => {
  app.adoptState(app.emptyState());
  for (const k in store) delete store[k];
  fetched.length = 0;
};

// 1. The NDJSON parser copes with events split across network chunks.
{
  const seen = [];
  let buf = app.drainLines('{"type":"text","text":"Dea', e => seen.push(e));
  buf = app.drainLines(buf + 'r"}\n{"type":"te', e => seen.push(e));
  buf = app.drainLines(buf + 'xt","text":"Acme"}\nnot json\n\n{"type":"done"}\n', e => seen.push(e));
  check('parses events split across chunks', seen.map(e => e.text || e.type).join('|') === 'Dear|Acme|done',
    seen.map(e => e.text || e.type).join('|'));
  check('keeps an unfinished line for the next chunk', app.drainLines('{"a":1}\n{"b"', () => {}) === '{"b"');
}

// 2. Demo detection: no /api/alchemy/status means the public demo.
fetchImpl = async () => ({ ok: false, status: 404 });
await app.loadStatus();
check('no server -> demo mode', app.DEMO === true && app.DOCS.length === 0);
fetchImpl = async u => (u === '/api/alchemy/status'
  ? ok({ sdk: '0.125.0', credentials: null, model: 'claude-opus-5-5', docs: [{ id: 'Resources/a.pdf' }] })
  : { ok: false, status: 404 });
await app.loadStatus();
check('server answers -> local mode with its documents', app.DEMO === false && app.DOCS.length === 1);

// 3. Starters: generic only, deterministic ids; invented experience only in the demo.
{
  app.DEMO = false;
  const local = app.starterIngredients();
  app.DEMO = true;
  const demo = app.starterIngredients();
  check('local starters include no experience', !local.some(i => i.kind === 'experience'));
  check('demo starters add invented experience', demo.filter(i => i.kind === 'experience').length === 3);
  check('starter ids are unique', new Set(demo.map(i => i.id)).size === demo.length);
  check('starter ids are deterministic', JSON.stringify(app.starterIngredients().map(i => i.id)) === JSON.stringify(demo.map(i => i.id)));
}

// 4. Loading: first run seeds; the server copy wins unless the mirror is newer.
reset();
app.DEMO = false;
fetchImpl = async u => (u === '/api/alchemy/state' ? ok({}) : { ok: false, status: 404 });
await app.loadState();
check('first run seeds the starter shelves', app.A.seeded === true && app.A.ingredients.length === app.starterIngredients().length);
check('first run writes the local mirror', JSON.parse(store.jq_alchemy_mirror || '{}').seeded === true);

const X = { id: 'x1', kind: 'experience', name: 'Shipped it', detail: 'd' };
const serverCopy = { seeded: true, savedAt: 100, ingredients: [X], draft: { pot: [{ id: 'x1' }, { id: 'gone' }], notes: 'server' } };
reset();
store.jq_alchemy_mirror = JSON.stringify({ seeded: true, savedAt: 200, ingredients: [X], draft: { notes: 'mirror' } });
fetchImpl = async u => (u === '/api/alchemy/state' ? ok(serverCopy) : { ok: false, status: 404 });
await app.loadState();
check('a newer mirror wins (lost final save)', app.A.draft.notes === 'mirror');

reset();
store.jq_alchemy_mirror = JSON.stringify({ seeded: true, savedAt: 50, ingredients: [], draft: { notes: 'mirror' } });
await app.loadState();
check('otherwise the server copy wins', app.A.draft.notes === 'server');
check('cauldron entries for deleted ingredients are dropped', app.A.draft.pot.length === 1 && app.A.draft.pot[0].id === 'x1');
check('recipient defaults are filled in', app.A.draft.recipient.company === '' && app.A.draft.vessel === 'cover');

reset();
app.DEMO = true;
await app.loadState();
check('demo never calls the server for state', !fetched.some(([u]) => u === '/api/alchemy/state'));
check('demo seeds invented experience', app.A.ingredients.some(i => i.source === 'demo'));
app.DEMO = false;

// 5. The brew request body.
reset();
app.adoptState({
  seeded: true,
  ingredients: [
    { id: 'a', kind: 'experience', name: 'Grew revenue', detail: 'Up 20%' },
    { id: 'b', kind: 'tone', name: 'Warm', detail: 'Friendly' },
  ],
  draft: {
    pot: [{ id: 'b' }, { id: 'a', lead: true }],
    recipient: { name: 'Jordan', company: 'Acme' }, vessel: 'email', length: 'short', potency: 'deep',
    context: 'Rockets', notes: 'NYC', docPrefs: { 'Resources/r.docx': true, 'Resources/old.pdf': false },
  },
});
app.DOCS = [
  { id: 'job_pipeline/candidate_profile.md' },
  { id: 'Resources/r.pdf' },
  { id: 'Resources/r.docx', suggestSkip: true },   // ticked by hand, so included
  { id: 'Resources/old.pdf' },                     // unticked by hand
  { id: 'Resources/x.docx', suggestSkip: true },   // off by default
  { id: 'Resources/huge.pdf', tooLarge: true },    // never sent
];
{
  const p = app.buildPayload();
  check('ingredients keep cauldron order with lead flags',
    JSON.stringify(p.recipe.ingredients.map(i => [i.name, i.lead])) === '[["Warm",false],["Grew revenue",true]]');
  check('ingredients carry kind and detail', p.recipe.ingredients[1].kind === 'experience' && p.recipe.ingredients[1].detail === 'Up 20%');
  check('documents follow ticks, defaults and size limits',
    JSON.stringify(p.docs) === JSON.stringify(['job_pipeline/candidate_profile.md', 'Resources/r.pdf', 'Resources/r.docx']),
    JSON.stringify(p.docs));
  check('recipe carries form, recipient, context and notes',
    p.recipe.vessel === 'email' && p.recipe.length === 'short' && p.recipe.recipient.name === 'Jordan' &&
    p.recipe.context === 'Rockets' && p.recipe.notes === 'NYC' && p.potency === 'deep');
  check('no revise block unless refining', !('revise' in p));
  const r = app.buildPayload({ previous: 'Dear Acme', instruction: 'Shorter' });
  check('refine passes the letter and the instruction', r.revise.previous === 'Dear Acme' && r.revise.instruction === 'Shorter');
}

// 6. Linking a tracked job fills the recipient and context, and unlinking undoes it.
{
  const job = {
    key: 'ashby:acme:1', title: 'Product Manager', company: 'Acme', location: 'NYC', mode: 'Hybrid',
    summary: 'Build rockets.', why: 'Shipped apps', improve: 'No aerospace', url: 'https://jobs.example/1', overall: 80,
  };
  app.JOBS = [job, Object.assign({}, job, { key: 'k2', title: 'Engineer', company: 'Beta' })];
  reset();
  app.A.draft.context = '';
  check('linking an unknown job is refused', app.linkJob('nope') === false);
  app.linkJob('ashby:acme:1');
  const d = app.A.draft;
  check('link fills company and role', d.recipient.company === 'Acme' && d.recipient.role === 'Product Manager');
  check('link writes the job context', d.context === app.jobContext(job) && /Why it fits me/.test(d.context) && /Possible gaps/.test(d.context));
  d.context = 'My own note.\n\n' + d.context;
  app.linkJob('k2');
  check('relinking swaps the job part and keeps your note',
    d.context.startsWith('My own note.') && /Engineer at Beta/.test(d.context) && !/Product Manager at Acme/.test(d.context));
  app.unlinkJob();
  check('unlinking removes the job part only', d.context === 'My own note.' && d.jobKey === '');
}

// 7. The tracker's dossier opens the station for that job.
check('dossier has a BREW LETTER button keyed to the job', /data-brew="' \+ esc\(j\._key\) \+ '"/.test(appSrc));
check('the button opens alchemy.html with the job key encoded',
  /window\.open\('\.\/alchemy\.html\?job=' \+ encodeURIComponent\(brew\.dataset\.brew\)/.test(appSrc));

console.log(fails === 0 ? '\nall alchemy page checks pass' : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
