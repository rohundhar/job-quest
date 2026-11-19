/**
 * Tests the demo-mode wiring in tracker/app.js by loading the real file under a
 * minimal DOM shim -- no browser, no dependencies.
 *
 *     node tools/test_demo_mode.mjs
 *
 * Covers the three things that must not regress:
 *   1. With no local server, the app falls back to ./demo/jobs.json (relative,
 *      so it works under the /job-quest/ GitHub Pages prefix).
 *   2. With a server serving real postings, demo mode stays off and apply URLs
 *      survive intact.
 *   3. A posting with no usable https:// link routes to the popup instead of
 *      window.open.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.argv[2] || path.join(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'tracker/app.js'), 'utf8')
  .replace(/\ninit\(\);\s*$/, '\n');   // don't boot the app
const demoJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'tracker/demo/jobs.json'), 'utf8'));

/* ---------- minimal DOM shim ---------- */
function makeEl(id) {
  const el = {
    id, _cls: new Set(), textContent: '', innerHTML: '', value: '', dataset: {}, style: {},
    classList: {
      add: c => el._cls.add(c), remove: c => el._cls.delete(c), contains: c => el._cls.has(c),
    },
    addEventListener() {}, appendChild() {}, remove() {},
    querySelector: () => makeEl('x'), closest: () => null,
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
  body: makeEl('body'), documentElement: makeEl('html'),
  querySelector: s => get(s), querySelectorAll: () => [],
  getElementById: id => get('#' + id), createElement: t => makeEl(t),
  addEventListener() {}, visibilityState: 'visible',
};
globalThis.window = {
  addEventListener() {},
  open(u) { globalThis.window._opened = u; },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
};
def('navigator', { clipboard: { writeText: async () => {} }, sendBeacon: () => true });
def('localStorage', {
  _d: {}, getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
});
def('URL', { createObjectURL: () => 'blob:x', revokeObjectURL() {} });
globalThis.AudioContext = function () {
  return {
    createOscillator: () => ({ connect() {}, start() {}, stop() {}, type: '', frequency: { value: 0, setValueAtTime() {} } }),
    createGain: () => ({ connect() {}, gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} } }),
    destination: {}, currentTime: 0, state: 'running', resume() {},
  };
};
globalThis.requestAnimationFrame = cb => cb(0);
globalThis.setTimeout = () => 0;              // suppress deferred UI work
let fetchImpl = async () => ({ ok: false, status: 404 });
globalThis.fetch = (...a) => fetchImpl(...a);

const app = new Function(src + `
  return { loadJobs, showNoPosting, get DEMO(){return DEMO}, get JOBS(){return JOBS}, get META(){return META} };`)();

/* ---------- checks ---------- */
let fails = 0;
const check = (name, cond, extra = '') => {
  if (!cond) fails++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
};

// 1. No server -> bundled demo data.
const asked = [];
fetchImpl = async (u) => {
  asked.push(u);
  if (u === '/api/jobs') return { ok: false, status: 404 };
  if (u === './demo/jobs.json') return { ok: true, status: 200, json: async () => demoJson };
  throw new Error('unexpected fetch: ' + u);
};
await app.loadJobs();
check('falls back to demo data when /api/jobs 404s', app.DEMO === true);
check('loads every bundled demo posting', app.JOBS.length === demoJson.jobs.length, `${app.JOBS.length} rows`);
check('uses a RELATIVE demo path (works under /job-quest/)', asked[1] === './demo/jobs.json', asked[1]);
check('no demo posting has a link behind it', app.JOBS.every(j => !j.applyUrl && !j.url));
check('demo postings have titles and companies', app.JOBS.every(j => j.title && j.company));
check('analysed demo rows carry a score', app.JOBS.filter(j => j.analysed).every(j => j._overall > 0));

// 2. Real server data -> demo mode off, URLs intact.
const realRow = {
  _key: 'ashby:acme:1', _source: 'ranked', 'Job Name': 'Product Manager', 'Company': 'Acme',
  'Job Posting URL': 'https://jobs.ashbyhq.com/acme/1',
  'Application URL': 'https://jobs.ashbyhq.com/acme/1/application',
  'Analysis Status': 'Analyzed', 'Overall Ranking': '80',
  'My Interest Score': '80', 'Their Fit Score': '80',
};
fetchImpl = async (u) => {
  if (u !== '/api/jobs') throw new Error('must not fetch demo data when the server answers: ' + u);
  return { ok: true, status: 200, json: async () => ({ jobs: [realRow], meta: { files: [], missing: [] } }) };
};
await app.loadJobs();
check('real server data does not enable demo mode', app.DEMO === false);
check('real apply URL survives normalisation', app.JOBS[0].applyUrl === realRow['Application URL']);

// 3. serve.py reporting demo:true (a fresh clone with no real CSVs).
fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ jobs: [], meta: { demo: true, files: [] } }) });
await app.loadJobs();
check('honours meta.demo from the local server', app.DEMO === true);

// 4. The popup renders into the shared modal.
app.showNoPosting();
check('popup sets the modal title', /NO POSTING AVAILABLE/.test(get('#modalTitle').textContent));
check('popup body says it is demo data', /demo data/i.test(get('#modalBody').innerHTML));
check('popup opens the modal', get('#modal').classList.contains('open'));

// 5. The click gate in source: only http(s) reaches window.open.
check('app.js gates window.open on an https?:// test',
  /if \(!\/\^https\?:\\\/\\\/\/i\.test\(url\)\) \{ showNoPosting\(\); return; \}/.test(src));
check('apply button renders even with no URL',
  /\$\('#drawerFoot'\)\.innerHTML =\s*\n\s*'<button class="apply-btn"/.test(src));

console.log(fails === 0 ? '\nall demo-mode checks pass' : `\n${fails} FAILURE(S)`);
process.exit(fails ? 1 : 0);
