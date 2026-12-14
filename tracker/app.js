/* ============================================================
   JOB QUEST — app logic
   ============================================================ */
'use strict';

/* ---------- constants ---------- */

const STATUSES = [
  { id: 'none',         label: 'Unmarked',     icon: '·',  xp: 0,   color: 'grey' },
  { id: 'interested',   label: 'Wishlist',     icon: '🔖', xp: 5,   color: 'cyan' },
  { id: 'applied',      label: 'Applied',      icon: '⚔',  xp: 25,  color: 'lime' },
  { id: 'interviewing', label: 'Interviewing', icon: '🛡', xp: 75,  color: 'gold' },
  { id: 'offer',        label: 'Offer!',       icon: '👑', xp: 250, color: 'pink' },
  { id: 'rejected',     label: 'Rejected',     icon: '💀', xp: 10,  color: 'red' },
  { id: 'dismissed',    label: 'Not For Me',   icon: '🚫', xp: 0,   color: 'grey' },
];
const ST = Object.fromEntries(STATUSES.map(s => [s.id, s]));

const LEVEL_TITLES = [
  'Unemployed Apprentice', 'Resume Squire', 'Cover Letter Cadet', 'Cold Email Rogue',
  'Recruiter Whisperer', 'Interview Knight', 'Offer Hunter', 'Negotiation Mage',
  'Career Paladin', 'Grandmaster of Employment',
];

const ACHIEVEMENTS = [
  { id: 'first_blood', icon: '🩸', name: 'First Blood',   desc: 'Apply to your first role.' },
  { id: 'party_of_5',  icon: '🎲', name: 'Party of Five', desc: 'Apply to 5 roles.' },
  { id: 'raid_party',  icon: '⚔',  name: 'Raid Party',    desc: 'Apply to 10 roles.' },
  { id: 'grindset',    icon: '🔥', name: 'Grindset',      desc: 'Apply to 25 roles.' },
  { id: 'boss_hunter', icon: '🐉', name: 'Boss Hunter',   desc: 'Apply to a role ranked 80+.' },
  { id: 'shield_up',   icon: '🛡', name: 'Shield Up',     desc: 'Reach the interview stage.' },
  { id: 'crown_get',   icon: '👑', name: 'Crown Get',     desc: 'Receive an offer.' },
  { id: 'archivist',   icon: '🔖', name: 'Archivist',     desc: 'Wishlist 25 roles.' },
  { id: 'daily_quest', icon: '📅', name: 'Daily Quest',   desc: 'Apply to 3 roles in one day.' },
  { id: 'tactician',   icon: '💾', name: 'Tactician',     desc: 'Save 3 filter loadouts.' },
  { id: 'deep_dive',   icon: '🔍', name: 'Deep Dive',     desc: 'Open 50 job dossiers.' },
  { id: 'scribe',      icon: '📝', name: 'Scribe',        desc: 'Write notes on 10 roles.' },
  { id: 'survivor',    icon: '💀', name: 'Survivor',      desc: 'Log 5 rejections and keep going.' },
  { id: 'spelunker',   icon: '🕯', name: 'Spelunker',     desc: 'Mark a role from the overflow roster.' },
];

/* pixel sprites: 12x12 grids, one char per pixel */
const PIXEL_PALETTE = {
  '.': null, k: '#140f24', h: '#3b2a4f', s: '#f3c99d',
  d: '#5e5490', m: '#2de2e6', g: '#8c52ff', r: '#ff3e9d', y: '#ffd23f', w: '#ffffff',
};
function sprite(body, crown) {
  return [
    crown ? '...y.y.y....' : '............',
    crown ? '...yyyyyy...' : '....hhhh....',
    '...hhhhhh...',
    '...ssssss...',
    '...skssks...',
    '...ssssss...',
    '....ssss....',
    '..' + body.repeat(8) + '..',
    '.s' + body.repeat(8) + 's.',
    '..' + body.repeat(8) + '..',
    '..' + body + body + '....' + body + body + '..',
    '..kk....kk..',
  ];
}
const SPRITES = [sprite('d'), sprite('m'), sprite('g'), sprite('r'), sprite('y', true)];

const PRESETS = [
  { id: 'top50',     label: '🏆 Top 50',        apply: f => { f.sort = 'overall'; f.topN = 50; } },
  { id: 'untouched', label: '🆕 Not Yet Marked', apply: f => { f.statuses = ['none']; } },
  { id: 'wishlist',  label: '🔖 My Wishlist',    apply: f => { f.statuses = ['interested']; } },
  { id: 'pipeline',  label: '⚔ In Pipeline',    apply: f => { f.statuses = ['applied', 'interviewing', 'offer']; } },
  { id: 'fresh',     label: '📅 Posted ≤14d',    apply: f => { f.postedDays = 14; } },
  { id: 'paid',      label: '💰 $250K+',         apply: f => { f.minComp = 250; } },
  { id: 'remote',    label: '🏠 Remote OK',      apply: f => { f.modes = ['Remote', 'Remote-friendly']; f.locations = []; } },
  { id: 'bigfit',    label: '🎯 Fit 65+',        apply: f => { f.minFit = 65; } },
];

const DATE_RANGES = [
  { id: 0, label: 'Any' }, { id: 7, label: '7 days' }, { id: 14, label: '14 days' },
  { id: 30, label: '30 days' }, { id: 90, label: '90 days' },
];

const PAGE_SIZE = 60;

/* ---------- module state ---------- */

let JOBS = [];
let VIEW = [];
let META = {};
let shown = PAGE_SIZE;
let activeKey = null;
let serverOk = true;
/** True when the bundled demo dataset is in use because no local server
 *  answered /api/jobs -- i.e. the public GitHub Pages build. */
let DEMO = false;

const state = {
  version: 1,
  jobs: {},
  savedFilters: [],
  profile: { opened: 0, achievements: [], appliedDates: [] },
};

const F = emptyFilters();
let sortBy = 'overall';
let listView = false;

function emptyFilters() {
  return {
    q: '', statuses: [], sources: ['ranked'], companies: [], locations: [],
    modes: [], seniorities: [], departments: [],
    minOverall: 0, minInterest: 0, minFit: 0, minComp: 0, postedDays: 0, topN: 0,
  };
}

/* ---------- tiny helpers ---------- */

const $  = sel => document.querySelector(sel);
const $$ = sel => Array.from(document.querySelectorAll(sel));
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
/** Local calendar date, not UTC — an 8pm application belongs to today, not tomorrow. */
const todayISO = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function daysAgo(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const then = Date.parse(iso + 'T00:00:00');
  if (!Number.isFinite(then)) return null;
  return Math.floor((Date.now() - then) / 86400000);
}

function tidyDept(d) {
  if (!d) return '';
  const parts = d.split('/').map(p => p.trim()).filter(Boolean);
  if (parts.length === 2 && parts[0].toLowerCase() === parts[1].toLowerCase()) return parts[0];
  return parts.join(' / ');
}

/** Pull a salary range out of free-text compensation. Returns {min,max} in dollars.
 *  Comp strings often list several figures ("$160K - $180K base ... $40K - $50K bonus"),
 *  so take the highest *range* found rather than the global min and max. */
function parseComp(text) {
  if (!text) return null;
  if (/\b(hour|hourly|per hour)\b|\/\s*hr\b/i.test(text)) return null;
  const clean = text.replace(/,/g, '');
  const scale = (digits, kFlag) => {
    let v = parseFloat(digits);
    if (kFlag || v < 1000) v *= 1000;
    return v;
  };
  const ok = v => v >= 40000 && v <= 3000000;

  // pass 1: explicit ranges
  const rangeRe = /\$\s*(\d+(?:\.\d+)?)\s*([kK])?\s*(?:-|\u2013|\u2014|to|up to)\s*\$?\s*(\d+(?:\.\d+)?)\s*([kK])?/g;
  const ranges = [];
  let m;
  while ((m = rangeRe.exec(clean)) !== null) {
    const anyK = Boolean(m[2] || m[4]);
    const lo = scale(m[1], m[2] || anyK);
    const hi = scale(m[3], m[4] || anyK);
    if (ok(lo) && ok(hi) && hi >= lo) ranges.push({ min: lo, max: hi });
  }
  if (ranges.length) {
    return ranges.reduce((best, r) => (r.max > best.max ? r : best), ranges[0]);
  }

  // pass 2: single figures — take the largest plausible one
  const oneRe = /\$\s*(\d+(?:\.\d+)?)\s*([kK])?/g;
  let best = null;
  while ((m = oneRe.exec(clean)) !== null) {
    const v = scale(m[1], m[2]);
    if (ok(v) && (best == null || v > best)) best = v;
  }
  return best == null ? null : { min: best, max: best };
}

function fmtMoney(n) {
  if (n == null) return '—';
  return '$' + Math.round(n / 1000) + 'K';
}

function splitBullets(text) {
  if (!text) return [];
  return text.split(/\s*•\s*/).map(s => s.trim()).filter(Boolean);
}

function tierOf(score) {
  if (score == null) return 'tier-d';
  if (score >= 80) return 'tier-s';
  if (score >= 72) return 'tier-a';
  if (score >= 65) return 'tier-b';
  if (score >= 58) return 'tier-c';
  return 'tier-d';
}

/* ---------- sound (synthesised, no files) ---------- */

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
    gain.gain.setValueAtTime(vol == null ? 0.06 : vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur);
  } catch (e) { /* audio is optional */ }
}
const sfx = {
  click:  () => beep(440, 0.05, 'square', 0.03),
  mark:   () => { beep(660, 0.07); setTimeout(() => beep(880, 0.09), 60); },
  unmark: () => { beep(330, 0.07); setTimeout(() => beep(220, 0.09), 60); },
  achv:   () => [880, 1108, 1318, 1760].forEach((f, i) => setTimeout(() => beep(f, 0.12, 'square', 0.05), i * 85)),
  level:  () => [523, 659, 784, 1046, 1318].forEach((f, i) => setTimeout(() => beep(f, 0.16, 'square', 0.06), i * 95)),
};

/* ---------- persistence ---------- */

const LS_KEY = 'jq_state_mirror';
let saveTimer = null;

function setSaveDot(cls, text) {
  const el = $('#saveDot');
  el.className = 'save-dot ' + cls;
  el.textContent = text;
}

async function loadState() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    Object.assign(state, await res.json());
    serverOk = true;
  } catch (e) {
    serverOk = false;
    const raw = localStorage.getItem(LS_KEY);
    if (raw) { try { Object.assign(state, JSON.parse(raw)); } catch (_) {} }
  }
  state.jobs = state.jobs || {};
  state.savedFilters = state.savedFilters || [];
  state.profile = Object.assign({ opened: 0, achievements: [], appliedDates: [] }, state.profile);
}

function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  if (!serverOk) { setSaveDot('error', 'LOCAL ONLY'); return; }
  setSaveDot('saving', 'SAVING…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      setSaveDot('saved', 'SAVED ✓');
    } catch (e) {
      serverOk = false;
      setSaveDot('error', 'LOCAL ONLY');
    }
  }, 500);
}

/* ---------- job record helpers ---------- */

function rec(key) {
  return state.jobs[key] || null;
}
function statusOf(key) {
  const r = rec(key);
  return (r && r.status) || 'none';
}

/* ---------- XP, levels, achievements ---------- */

/** XP is earned from the furthest stage a job has ever reached, so progress never regresses. */
function totalXP() {
  let xp = 0;
  for (const key in state.jobs) {
    const reached = state.jobs[key].reached || [];
    for (const s of reached) xp += (ST[s] && ST[s].xp) || 0;
  }
  xp += (state.profile.achievements || []).length * 20;
  return xp;
}
function xpForLevel(L) { return 100 * (L - 1) + 25 * (L - 1) * (L - 2); }
function levelFromXP(xp) {
  let L = 1;
  while (xpForLevel(L + 1) <= xp && L < 99) L++;
  return L;
}
function levelTitle(L) {
  return LEVEL_TITLES[Math.min(L, LEVEL_TITLES.length) - 1] + (L > LEVEL_TITLES.length ? ' ✦' + L : '');
}

function countStatus(id) {
  let n = 0;
  for (const key in state.jobs) if (state.jobs[key].status === id) n++;
  return n;
}
function countReached(id) {
  let n = 0;
  for (const key in state.jobs) if ((state.jobs[key].reached || []).indexOf(id) !== -1) n++;
  return n;
}

/** Evaluate every badge condition against current state. */
function achievementTests() {
  const applied = countReached('applied');
  const dayCounts = {};
  (state.profile.appliedDates || []).forEach(d => { dayCounts[d] = (dayCounts[d] || 0) + 1; });
  const maxPerDay = Math.max(0, ...Object.values(dayCounts));
  const notes = Object.values(state.jobs).filter(j => (j.note || '').trim().length > 0).length;
  const bossApplied = Object.keys(state.jobs).some(k => {
    const j = JOBS.find(x => x._key === k);
    return j && (state.jobs[k].reached || []).indexOf('applied') !== -1 && (j._overall || 0) >= 80;
  });
  const overflowMarked = Object.keys(state.jobs).some(k => {
    const j = JOBS.find(x => x._key === k);
    return j && j._source === 'overflow' && state.jobs[k].status && state.jobs[k].status !== 'none';
  });

  return {
    first_blood: applied >= 1,
    party_of_5:  applied >= 5,
    raid_party:  applied >= 10,
    grindset:    applied >= 25,
    boss_hunter: bossApplied,
    shield_up:   countReached('interviewing') >= 1,
    crown_get:   countReached('offer') >= 1,
    archivist:   countReached('interested') >= 25,
    daily_quest: maxPerDay >= 3,
    tactician:   (state.savedFilters || []).length >= 3,
    deep_dive:   (state.profile.opened || 0) >= 50,
    scribe:      notes >= 10,
    survivor:    countReached('rejected') >= 5,
    spelunker:   overflowMarked,
  };
}

/** Additive pass: award anything newly earned and announce it. */
function checkAchievements() {
  const got = new Set(state.profile.achievements || []);
  const tests = achievementTests();
  const earned = [];
  ACHIEVEMENTS.forEach(a => {
    if (tests[a.id] && !got.has(a.id)) { got.add(a.id); earned.push(a); }
  });
  if (earned.length) {
    state.profile.achievements = Array.from(got);
    earned.forEach((a, i) => setTimeout(() => {
      toast('achv', a.icon + ' ACHIEVEMENT', a.name + ' — ' + a.desc);
      sfx.achv();
    }, i * 700));
  }
  return earned.length > 0;
}

/** Authoritative pass: badges no longer earned are taken back. Used after a reset. */
function recomputeAchievements() {
  const tests = achievementTests();
  state.profile.achievements = ACHIEVEMENTS.filter(a => tests[a.id]).map(a => a.id);
}

/** Undo a mis-click: forget the job entirely and hand back its XP and badges. */
function resetJob(key) {
  const r = state.jobs[key];
  if (!r) return;
  if (r.appliedOn) {
    const i = (state.profile.appliedDates || []).indexOf(r.appliedOn);
    if (i !== -1) state.profile.appliedDates.splice(i, 1);
  }
  const before = levelFromXP(totalXP());
  delete state.jobs[key];
  recomputeAchievements();
  const after = levelFromXP(totalXP());
  save();
  renderHUD();
  renderCards();
  if (activeKey === key) renderDrawer(key);
  sfx.unmark();
  toast('xp', '\u21ba RESET', after < before ? 'Back to level ' + after : 'XP and badges recalculated');
}

/** Wipe all tracking and start again at level 1. Saved loadouts are kept. */
function resetAllProgress() {
  const n = Object.keys(state.jobs).length;
  if (!confirm('Reset ALL progress?\n\n' + n + ' tracked job(s), every status, note, badge and all XP will be cleared and you will drop to level 1.\n\nYour saved loadouts are kept. This cannot be undone.')) return;
  state.jobs = {};
  state.profile = { opened: 0, achievements: [], appliedDates: [] };
  save();
  renderHUD();
  renderFilters();
  refresh();
  closeModal();
  sfx.unmark();
  toast('xp', '\u21ba PROGRESS RESET', 'Back to level 1');
}

function setStatus(key, newStatus) {
  const prevLevel = levelFromXP(totalXP());
  const r = state.jobs[key] || { status: 'none', reached: [], note: '', history: [] };
  const old = r.status || 'none';
  if (old === newStatus) return;

  r.status = newStatus;
  r.reached = r.reached || [];
  r.updated = new Date().toISOString();
  r.history = r.history || [];
  r.history.push({ status: newStatus, at: r.updated });

  const gained = newStatus !== 'none' && newStatus !== 'dismissed' && r.reached.indexOf(newStatus) === -1;
  if (gained) r.reached.push(newStatus);
  if (newStatus === 'applied' && !r.appliedOn) {
    r.appliedOn = todayISO();
    state.profile.appliedDates = (state.profile.appliedDates || []).concat(r.appliedOn);
  }
  state.jobs[key] = r;

  if (gained && ST[newStatus].xp > 0) {
    toast('xp', '+' + ST[newStatus].xp + ' XP', ST[newStatus].icon + ' ' + ST[newStatus].label);
    sfx.mark();
  } else if (newStatus === 'none') {
    sfx.unmark();
  } else {
    sfx.click();
  }

  checkAchievements();
  const newLevel = levelFromXP(totalXP());
  if (newLevel > prevLevel) showLevelUp(newLevel);

  save();
  renderHUD();
  renderCards();
  if (activeKey === key) renderDrawer(key);
}

/* ---------- toasts / level up ---------- */

function toast(kind, title, sub) {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.innerHTML = '<span>' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</span>';
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 3700);
}

function showLevelUp(L) {
  sfx.level();
  const el = document.createElement('div');
  el.className = 'levelup';
  el.innerHTML = '<div class="levelup-card"><div class="t">LEVEL ' + L + '!</div>' +
                 '<div class="n">' + esc(levelTitle(L)) + '</div></div>';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2900);
}

/* ---------- data loading ---------- */

/** Load from the local server when it is there, otherwise fall back to the
 *  bundled demo dataset so the static GitHub Pages build still works.
 *  The demo file is shaped exactly like the /api/jobs response, so there is
 *  nothing extra to parse here. */
async function loadJobs() {
  let data = null;
  let demo = false;
  try {
    const res = await fetch('/api/jobs', { cache: 'no-store' });
    if (res.ok) data = await res.json();
  } catch (e) {
    /* no local server -- fall through to the demo data */
  }
  if (!data) {
    // Must stay relative: on GitHub Pages the app is served from /job-quest/.
    const res = await fetch('./demo/jobs.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    data = await res.json();
    demo = true;
  }
  META = data.meta || {};
  // The local server also reports demo:true when it falls back to demo_data/,
  // so a fresh clone with no real CSVs is labelled correctly too. Assigned
  // outright rather than only ever set true, so a reload cannot strand the
  // app in demo mode.
  DEMO = demo || !!META.demo;
  JOBS = (data.jobs || []).map(normalise);
}

function normalise(r) {
  const comp = parseComp(r['Compensation']);
  return {
    _key: r._key,
    _source: r._source,
    title: r['Job Name'] || '(untitled)',
    company: r['Company'] || '',
    location: r['Location'] || '',
    mode: r['Work Mode'] || '',
    locations: r['Locations Listed'] || '',
    _overall: num(r['Overall Ranking']),
    _interest: num(r['My Interest Score']),
    _fit: num(r['Their Fit Score']),
    rank: num(r['Rank']),
    summary: r['Summary'] || '',
    why: r['Why It’s a Good Fit'] || r["Why It's a Good Fit"] || '',
    improve: r['How to Improve Fit'] || '',
    comp: r['Compensation'] || '',
    _comp: comp,
    q1: r['Interview Question 1'] || '',
    q2: r['Interview Question 2'] || '',
    q3: r['Interview Question 3'] || '',
    seniority: r['Seniority'] || '',
    dept: tidyDept(r['Department'] || ''),
    deptRaw: r['Department'] || '',
    posted: r['Date Posted'] || '',
    firstSeen: r['First Seen'] || '',
    isNew: (r['New This Week'] || '').trim() !== '',
    url: r['Job Posting URL'] || '',
    applyUrl: r['Application URL'] || '',
    analysed: (r['Analysis Status'] || '').toLowerCase().indexOf('analyzed') === 0,
    _hay: [
      r['Job Name'], r['Company'], r['Summary'], r["Why It's a Good Fit"],
      r['How to Improve Fit'], r['Department'], r['Seniority'], r['Location'],
      r['Work Mode'], r['Locations Listed'], r['Compensation'],
    ].join(' ').toLowerCase(),
  };
}

/* ---------- filter engine ---------- */

function parseQuery(q) {
  const terms = [];
  const negs = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(q)) !== null) {
    let t = (m[1] || m[2]).toLowerCase();
    if (t.startsWith('-') && t.length > 1) negs.push(t.slice(1));
    else terms.push(t);
  }
  return { terms, negs };
}

function applyFilters() {
  const { terms, negs } = parseQuery(F.q.trim());
  const statusSet = F.statuses.length ? new Set(F.statuses) : null;
  const coSet   = F.companies.length ? new Set(F.companies) : null;
  const deptSet = F.departments.length ? new Set(F.departments) : null;
  const locSet  = F.locations.length ? new Set(F.locations) : null;
  const modeSet = F.modes.length ? new Set(F.modes) : null;
  const senSet  = F.seniorities.length ? new Set(F.seniorities) : null;
  const srcSet  = F.sources.length ? new Set(F.sources) : null;
  const minComp = F.minComp * 1000;

  let out = JOBS.filter(j => {
    if (srcSet && !srcSet.has(j._source)) return false;

    const st = statusOf(j._key);
    if (statusSet) { if (!statusSet.has(st)) return false; }
    else if (st === 'dismissed') return false;

    if (coSet && !coSet.has(j.company)) return false;
    if (deptSet && !deptSet.has(j.dept)) return false;
    if (locSet && !locSet.has(j.location)) return false;
    if (modeSet && !modeSet.has(j.mode)) return false;
    if (senSet && !senSet.has(j.seniority)) return false;

    if (F.minOverall  && (j._overall  == null || j._overall  < F.minOverall))  return false;
    if (F.minInterest && (j._interest == null || j._interest < F.minInterest)) return false;
    if (F.minFit      && (j._fit      == null || j._fit      < F.minFit))      return false;
    if (minComp && (!j._comp || j._comp.max < minComp)) return false;

    if (F.postedDays) {
      const d = daysAgo(j.posted);
      if (d == null || d > F.postedDays) return false;
    }

    if (terms.length || negs.length) {
      const note = ((rec(j._key) || {}).note || '').toLowerCase();
      const hay = j._hay + ' ' + note;
      for (const t of terms) if (hay.indexOf(t) === -1) return false;
      for (const t of negs)  if (hay.indexOf(t) !== -1) return false;
    }
    return true;
  });

  out.sort(sorter(sortBy));
  if (F.topN) out = out.slice(0, F.topN);
  VIEW = out;
}

function sorter(mode) {
  const byNum = (a, b, key) => {
    const av = a[key], bv = b[key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    return bv - av;
  };
  switch (mode) {
    case 'interest': return (a, b) => byNum(a, b, '_interest');
    case 'fit':      return (a, b) => byNum(a, b, '_fit');
    case 'comp':     return (a, b) => {
      const av = a._comp ? a._comp.max : null, bv = b._comp ? b._comp.max : null;
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return bv - av;
    };
    case 'posted':   return (a, b) => (b.posted || '').localeCompare(a.posted || '');
    case 'company':  return (a, b) => a.company.localeCompare(b.company) || (b._overall || 0) - (a._overall || 0);
    case 'title':    return (a, b) => a.title.localeCompare(b.title);
    case 'updated':  return (a, b) => {
      const au = (rec(a._key) || {}).updated || '';
      const bu = (rec(b._key) || {}).updated || '';
      return bu.localeCompare(au) || (b._overall || 0) - (a._overall || 0);
    };
    default: return (a, b) => byNum(a, b, '_overall');
  }
}

/* ---------- rendering: HUD ---------- */

function renderAvatar(L) {
  const grid = SPRITES[Math.min(Math.floor((L - 1) / 2), SPRITES.length - 1)];
  let rects = '';
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = PIXEL_PALETTE[row[x]];
      if (c) rects += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + c + '"/>';
    }
  });
  $('#avatar').innerHTML = '<svg viewBox="0 0 12 12" shape-rendering="crispEdges">' + rects + '</svg>';
}

function renderHUD() {
  const xp = totalXP();
  const L = levelFromXP(xp);
  const cur = xpForLevel(L);
  const next = xpForLevel(L + 1);
  const pct = Math.max(0, Math.min(100, ((xp - cur) / (next - cur)) * 100));

  $('#levelNum').textContent = 'LV ' + L;
  $('#levelTitle').textContent = levelTitle(L);
  $('#xpFill').style.width = pct + '%';
  $('#xpText').textContent = (xp - cur) + ' / ' + (next - cur) + ' XP';
  renderAvatar(L);

  const cells = [
    { id: 'interested',   lab: 'Wishlist' },
    { id: 'applied',      lab: 'Applied' },
    { id: 'interviewing', lab: 'Interviews' },
    { id: 'offer',        lab: 'Offers' },
  ];
  $('#hudStats').innerHTML = cells.map(c =>
    '<div class="stat ' + c.id + '"><span class="stat-num">' + countStatus(c.id) +
    '</span><span class="stat-lab">' + c.lab + '</span></div>'
  ).join('') +
  '<div class="stat"><span class="stat-num" style="color:var(--gold)">' +
    (state.profile.achievements || []).length + '/' + ACHIEVEMENTS.length +
  '</span><span class="stat-lab">Badges</span></div>';
}

/* ---------- rendering: filter controls ---------- */

function uniqueCounts(getter) {
  const map = new Map();
  JOBS.forEach(j => {
    if (F.sources.length && F.sources.indexOf(j._source) === -1) return;
    const v = getter(j);
    if (!v) return;
    map.set(v, (map.get(v) || 0) + 1);
  });
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function chipRow(el, items, selected, onToggle) {
  el.innerHTML = items.map(it =>
    '<span class="chip' + (selected.indexOf(it.id) !== -1 ? ' on ' + (it.color ? 'c-' + it.color : '') : '') +
    '" data-id="' + esc(it.id) + '">' + esc(it.label) +
    (it.count != null ? '<span class="n">' + it.count + '</span>' : '') + '</span>'
  ).join('');
  el.onclick = e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    sfx.click();
    onToggle(chip.dataset.id);
  };
}

function toggleIn(arr, v) {
  const i = arr.indexOf(v);
  if (i === -1) arr.push(v); else arr.splice(i, 1);
  return arr;
}

function renderMultiSelect(listEl, searchEl, entries, selected, onToggle) {
  const term = (searchEl.value || '').toLowerCase();
  const rows = entries.filter(([name]) => !term || name.toLowerCase().indexOf(term) !== -1);
  const pinned = rows.filter(([n]) => selected.indexOf(n) !== -1);
  const rest = rows.filter(([n]) => selected.indexOf(n) === -1);
  listEl.innerHTML = pinned.concat(rest).slice(0, 400).map(([name, count]) =>
    '<div class="ms-item' + (selected.indexOf(name) !== -1 ? ' on' : '') + '" data-v="' + esc(name) + '">' +
    '<span class="ms-box">' + (selected.indexOf(name) !== -1 ? '✓' : '') + '</span>' +
    '<span>' + esc(name) + '</span><span class="ms-count">' + count + '</span></div>'
  ).join('') || '<div class="empty-note" style="padding:6px">no matches</div>';
  listEl.onclick = e => {
    const item = e.target.closest('.ms-item');
    if (!item) return;
    sfx.click();
    onToggle(item.dataset.v);
  };
}

function renderFilters() {
  chipRow($('#presetChips'), PRESETS.map(p => ({ id: p.id, label: p.label })), [], id => {
    const p = PRESETS.find(x => x.id === id);
    if (!p) return;
    const draft = Object.assign(emptyFilters(), { sources: F.sources.slice() });
    p.apply(draft);
    if (draft.sort) { sortBy = draft.sort; $('#sortSel').value = sortBy; }
    delete draft.sort;
    Object.assign(F, draft);
    syncControls();
    refresh();
  });

  const statusItems = STATUSES.map(s => ({
    id: s.id,
    label: s.icon + ' ' + s.label,
    color: s.color,
    count: s.id === 'none'
      ? JOBS.filter(j => statusOf(j._key) === 'none').length
      : countStatus(s.id),
  }));
  chipRow($('#statusChips'), statusItems, F.statuses, id => {
    toggleIn(F.statuses, id); renderFilters(); refresh();
  });

  const srcCounts = { ranked: 0, overflow: 0 };
  JOBS.forEach(j => { srcCounts[j._source]++; });
  chipRow($('#sourceChips'), [
    { id: 'ranked',   label: '🏅 Top Ranked', count: srcCounts.ranked,   color: 'gold' },
    { id: 'overflow', label: '📦 Overflow',   count: srcCounts.overflow, color: 'cyan' },
  ], F.sources, id => {
    toggleIn(F.sources, id);
    if (!F.sources.length) F.sources = ['ranked', 'overflow'];
    renderFilters(); refresh();
  });

  chipRow($('#locChips'), uniqueCounts(j => j.location).map(([v, c]) => ({ id: v, label: v, count: c })),
    F.locations, v => { toggleIn(F.locations, v); renderFilters(); refresh(); });

  chipRow($('#modeChips'), uniqueCounts(j => j.mode).map(([v, c]) => ({ id: v, label: v, count: c })),
    F.modes, v => { toggleIn(F.modes, v); renderFilters(); refresh(); });

  const senOrder = ['Entry / New grad', 'Mid', 'Senior', 'Staff+', 'Manager', 'Director+'];
  const sen = uniqueCounts(j => j.seniority)
    .sort((a, b) => senOrder.indexOf(a[0]) - senOrder.indexOf(b[0]));
  chipRow($('#senChips'), sen.map(([v, c]) => ({ id: v, label: v, count: c })),
    F.seniorities, v => { toggleIn(F.seniorities, v); renderFilters(); refresh(); });

  chipRow($('#dateChips'), DATE_RANGES.map(d => ({ id: String(d.id), label: d.label })),
    [String(F.postedDays)], v => {
      F.postedDays = Number(v) === F.postedDays ? 0 : Number(v);
      renderFilters(); refresh();
    });

  renderMultiSelect($('#coList'), $('#coSearch'), uniqueCounts(j => j.company), F.companies,
    v => { toggleIn(F.companies, v); renderFilters(); refresh(); });
  renderMultiSelect($('#deptList'), $('#deptSearch'), uniqueCounts(j => j.dept), F.departments,
    v => { toggleIn(F.departments, v); renderFilters(); refresh(); });

  $('#coHint').textContent = F.companies.length ? F.companies.length + ' picked' : '';
  $('#deptHint').textContent = F.departments.length ? F.departments.length + ' picked' : '';
  renderSavedFilters();
}

function syncControls() {
  $('#q').value = F.q;
  $('#minOverall').value = F.minOverall;   $('#valOverall').textContent = F.minOverall || '0';
  $('#minInterest').value = F.minInterest; $('#valInterest').textContent = F.minInterest || '0';
  $('#minFit').value = F.minFit;           $('#valFit').textContent = F.minFit || '0';
  $('#minComp').value = F.minComp;         $('#valComp').textContent = F.minComp ? '$' + F.minComp + 'K' : 'any';
  renderFilters();
}

/* ---------- rendering: saved filters ---------- */

function renderSavedFilters() {
  const list = $('#savedList');
  if (!state.savedFilters.length) {
    list.innerHTML = '<div class="empty-note">No loadouts yet. Set up filters, then hit SAVE.</div>';
    return;
  }
  list.innerHTML = state.savedFilters.map(sf =>
    '<div class="saved-item" data-id="' + esc(sf.id) + '">' +
      '<span class="nm" data-act="apply" title="Apply this loadout">' + esc(sf.name) + '</span>' +
      '<button class="mini-btn" data-act="update" title="Overwrite with current filters">⟳</button>' +
      '<button class="mini-btn" data-act="delete" title="Delete">✕</button>' +
    '</div>'
  ).join('');
  list.onclick = e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = e.target.closest('.saved-item').dataset.id;
    const sf = state.savedFilters.find(x => x.id === id);
    if (!sf) return;
    const act = btn.dataset.act;
    if (act === 'apply') {
      Object.assign(F, emptyFilters(), sf.f);
      sortBy = sf.sort || 'overall';
      $('#sortSel').value = sortBy;
      sfx.mark();
      syncControls(); refresh();
    } else if (act === 'update') {
      sf.f = JSON.parse(JSON.stringify(F));
      sf.sort = sortBy;
      save(); sfx.click();
      toast('xp', '⟳ LOADOUT UPDATED', sf.name);
    } else if (act === 'delete') {
      if (!confirm('Delete loadout "' + sf.name + '"?')) return;
      state.savedFilters = state.savedFilters.filter(x => x.id !== id);
      save(); renderSavedFilters(); sfx.unmark();
    }
  };
}

function saveCurrentFilter() {
  const suggested = describeFilters() || 'My loadout';
  const name = prompt('Name this filter loadout:', suggested);
  if (!name) return;
  state.savedFilters.push({
    id: 'sf' + Date.now().toString(36),
    name: name.slice(0, 60),
    f: JSON.parse(JSON.stringify(F)),
    sort: sortBy,
    created: new Date().toISOString(),
  });
  save();
  checkAchievements();
  renderHUD();
  renderSavedFilters();
  sfx.mark();
  toast('xp', '💾 LOADOUT SAVED', name);
}

function describeFilters() {
  const bits = [];
  if (F.q) bits.push('"' + F.q + '"');
  if (F.companies.length) bits.push(F.companies.slice(0, 2).join(', ') + (F.companies.length > 2 ? '+' : ''));
  if (F.seniorities.length) bits.push(F.seniorities.join('/'));
  if (F.modes.length) bits.push(F.modes.join('/'));
  if (F.statuses.length) bits.push(F.statuses.map(s => ST[s].label).join('/'));
  if (F.minOverall) bits.push('rank ' + F.minOverall + '+');
  if (F.minFit) bits.push('fit ' + F.minFit + '+');
  if (F.minComp) bits.push('$' + F.minComp + 'K+');
  if (F.postedDays) bits.push('≤' + F.postedDays + 'd');
  return bits.join(' · ');
}

/* ---------- rendering: cards ---------- */

function scoreMini(label, value, cls) {
  const v = value == null ? 0 : value;
  return '<div class="score-mini"><div class="lab"><span>' + label + '</span><span>' +
    (value == null ? '—' : v) + '</span></div><div class="bar"><div class="fill ' + cls +
    '" style="width:' + v + '%"></div></div></div>';
}

function cardHTML(j) {
  const st = statusOf(j._key);
  const r = rec(j._key);
  const overall = j._overall;
  const tags = [];
  if (j.isNew) tags.push('<span class="tag new">NEW</span>');
  if (!j.analysed) tags.push('<span class="tag unranked">UNRANKED</span>');
  if (j.seniority) tags.push('<span class="tag">' + esc(j.seniority) + '</span>');
  if (j.mode && j.mode !== 'Not specified') {
    tags.push('<span class="tag' + (/remote/i.test(j.mode) ? ' remote' : '') + '">' + esc(j.mode) + '</span>');
  }
  if (j._comp) tags.push('<span class="tag comp">' + fmtMoney(j._comp.min) + '–' + fmtMoney(j._comp.max) + '</span>');
  const age = daysAgo(j.posted);
  if (age != null && age <= 14) tags.push('<span class="tag">' + (age === 0 ? 'TODAY' : age + 'D AGO') + '</span>');

  const next = st === 'none' ? 'interested' : st === 'interested' ? 'applied' : null;

  return '<article class="card ' + (st !== 'none' ? 'st-' + st : '') + ' ' + (j._source === 'overflow' ? 'overflow' : '') +
    '" data-key="' + esc(j._key) + '" tabindex="0">' +
    '<div class="card-top">' +
      '<div class="rankbadge ' + tierOf(overall) + '"><span class="v">' +
        (overall == null ? '—' : overall.toFixed(0)) + '</span><span class="l">RANK</span></div>' +
      '<div class="card-head">' +
        '<h3 class="card-title">' + esc(j.title) + '</h3>' +
        '<div class="card-co">' + esc(j.company) + '<span class="dot">◆</span>' +
          '<span class="loc">' + esc(j.location) + '</span></div>' +
      '</div>' +
    '</div>' +
    '<div class="card-body">' +
      (j.summary ? '<div class="card-summary">' + esc(j.summary) + '</div>'
                 : '<div class="card-summary" style="color:var(--ink-faint);font-style:italic">Not analysed yet — open to see the raw posting.</div>') +
      '<div class="meta-row">' + tags.join('') + '</div>' +
      '<div class="scores">' + scoreMini('INTEREST', j._interest, 'fill-interest') +
        scoreMini('FIT', j._fit, 'fill-fit') + '</div>' +
    '</div>' +
    '<div class="card-foot">' +
      '<span class="status-pill ' + (st !== 'none' ? st : '') + '">' + ST[st].icon + ' ' + ST[st].label + '</span>' +
      (r && (r.note || '').trim() ? '<span class="note-dot" title="Has notes">✎</span>' : '') +
      '<span class="spacer"></span>' +
      (next ? '<button class="quick-btn" data-quick="' + next + '" data-key="' + esc(j._key) + '">' +
        ST[next].icon + ' ' + ST[next].label + '</button>' : '') +
      (st !== 'none' ? '<button class="quick-btn" data-quick="none" data-key="' + esc(j._key) + '" title="Clear status">✕</button>' : '') +
    '</div>' +
  '</article>';
}

function renderCards() {
  const host = $('#cards');
  host.className = 'cards' + (listView ? ' list-view' : '');
  if (!VIEW.length) {
    host.innerHTML = '<div class="no-results pix"><div style="font-size:34px">👾</div>' +
      '<h3>NO QUESTS FOUND</h3><p>No postings match these filters. Try widening the search or hitting RESET.</p></div>';
    $('#loadMore').innerHTML = '';
    return;
  }
  const slice = VIEW.slice(0, shown);
  host.innerHTML = slice.map(cardHTML).join('');
  $('#loadMore').innerHTML = shown < VIEW.length
    ? '<button id="btnMore">▼ LOAD ' + Math.min(PAGE_SIZE, VIEW.length - shown) + ' MORE (' + (VIEW.length - shown) + ' left)</button>'
    : (VIEW.length > PAGE_SIZE ? '<span class="empty-note">— end of list —</span>' : '');
}

function renderCount() {
  const total = JOBS.length;
  const desc = describeFilters();
  $('#resultCount').innerHTML = VIEW.length + ' / ' + total + ' QUESTS' +
    (desc ? '<small>' + esc(desc) + '</small>' : '');
}

function refresh() {
  shown = PAGE_SIZE;
  applyFilters();
  renderCount();
  renderCards();
}

/* ---------- rendering: drawer ---------- */

function openDrawer(key) {
  activeKey = key;
  state.profile.opened = (state.profile.opened || 0) + 1;
  if (checkAchievements()) renderHUD();
  save();
  renderDrawer(key);
  $('#drawer').classList.add('open');
  $('#drawer').setAttribute('aria-hidden', 'false');
  $('#scrim').classList.add('open');
  $('#drawerBody').scrollTop = 0;
}

function closeDrawer() {
  activeKey = null;
  $('#drawer').classList.remove('open');
  $('#drawer').setAttribute('aria-hidden', 'true');
  $('#scrim').classList.remove('open');
}

function bigBar(label, value, color) {
  const v = value == null ? 0 : value;
  return '<div class="statcell"><div class="k">' + label + '</div>' +
    '<div class="v">' + (value == null ? '—' : v) + '</div>' +
    '<div class="bigbar"><i style="width:' + v + '%;background:' + color + '"></i></div></div>';
}

function renderDrawer(key) {
  const j = JOBS.find(x => x._key === key);
  if (!j) return;
  const r = rec(key) || {};
  const st = statusOf(key);

  $('#drawerHead').innerHTML =
    '<div class="rankbadge ' + tierOf(j._overall) + '" style="width:56px">' +
      '<span class="v">' + (j._overall == null ? '—' : j._overall.toFixed(0)) + '</span>' +
      '<span class="l">RANK</span></div>' +
    '<div style="flex:1;min-width:0">' +
      '<h2>' + esc(j.title) + '</h2>' +
      '<div class="co">' + esc(j.company) + ' <span style="color:var(--ink-faint)">◆</span> ' +
        '<span style="color:var(--ink-dim)">' + esc(j.locations || j.location) + '</span></div>' +
    '</div>' +
    '<button id="drawerClose">✕</button>';

  const parts = [];

  const earnedHere = (r.reached || []).reduce((sum, x) => sum + ((ST[x] && ST[x].xp) || 0), 0);
  parts.push('<div class="dblock"><h4>⚙ Status</h4><div class="status-picker">' +
    STATUSES.map(s => '<button class="sp-' + s.id + (st === s.id ? ' on' : '') +
      '" data-status="' + s.id + '">' + s.icon + ' ' + s.label +
      (s.xp ? ' <span style="opacity:.7">+' + s.xp + '</span>' : '') + '</button>').join('') +
    '</div>' +
    (state.jobs[key]
      ? '<div class="reset-row"><button class="reset-btn" data-reset="' + esc(key) + '">↺ UNDO THIS JOB' +
          (earnedHere ? ' (−' + earnedHere + ' XP)' : '') + '</button>' +
        '<span class="reset-note">Clicked the wrong thing? This forgets the job completely and takes back its XP and badges. ' +
        '“Unmarked” only clears the label and keeps the XP you earned.</span></div>'
      : '') +
    '</div>');

  parts.push('<div class="dblock"><h4>📊 Scores</h4><div class="statgrid">' +
    bigBar('Overall', j._overall, 'var(--gold)') +
    bigBar('My Interest', j._interest, 'var(--pink)') +
    bigBar('Their Fit', j._fit, 'var(--cyan)') +
    '</div></div>');

  const facts = [
    ['Compensation', j.comp || 'Not listed'],
    ['Seniority', j.seniority || '—'],
    ['Department', j.dept || '—'],
    ['Work Mode', j.mode || '—'],
    ['Posted', j.posted ? j.posted + (daysAgo(j.posted) != null ? ' (' + daysAgo(j.posted) + 'd ago)' : '') : '—'],
    ['Roster', j._source === 'ranked' ? 'Top ranked #' + (j.rank || '?') : 'Overflow #' + (j.rank || '?')],
  ];
  parts.push('<div class="dblock"><h4>📋 Details</h4><div class="statgrid">' +
    facts.map(([k, v]) => '<div class="statcell"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>').join('') +
    '</div></div>');

  if (j.summary) parts.push('<div class="dblock"><h4>📖 Summary</h4><p>' + esc(j.summary) + '</p></div>');

  const why = splitBullets(j.why);
  if (why.length) parts.push('<div class="dblock"><h4>✅ Why It\'s a Good Fit</h4><ul class="bullets">' +
    why.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul></div>');

  const imp = splitBullets(j.improve);
  if (imp.length) parts.push('<div class="dblock"><h4>🛠 How to Improve Fit</h4><ul class="bullets improve">' +
    imp.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul></div>');

  const qs = [j.q1, j.q2, j.q3].filter(q => q && q.trim());
  if (qs.length) parts.push('<div class="dblock"><h4>🎤 Likely Interview Questions</h4><ul class="bullets quiz">' +
    qs.map(q => '<li>' + esc(q) + '</li>').join('') + '</ul></div>');

  parts.push('<div class="dblock"><h4>📝 Your Notes</h4>' +
    '<textarea class="note" id="noteBox" placeholder="Recruiter name, referral, where you are in the process, what to prep…">' +
    esc(r.note || '') + '</textarea></div>');

  if (r.history && r.history.length) {
    parts.push('<div class="dblock"><h4>🕘 History</h4><ul class="bullets">' +
      r.history.slice().reverse().slice(0, 10).map(h =>
        '<li>' + (ST[h.status] ? ST[h.status].icon + ' ' + ST[h.status].label : esc(h.status)) +
        ' <span style="color:var(--ink-faint)">— ' + esc(String(h.at).slice(0, 10)) + '</span></li>').join('') +
      '</ul></div>');
  }

  $('#drawerBody').innerHTML = parts.join('');

  // Both buttons always render, even with no URL behind them: the click
  // handler shows the "no posting available" popup in that case. Demo data has
  // no URLs, real data always does.
  $('#drawerFoot').innerHTML =
    '<button class="apply-btn" data-open="' + esc(j.applyUrl) + '">🚀 APPLY NOW</button>' +
    '<button class="link-btn" data-open="' + esc(j.url) + '">🔗 VIEW POSTING</button>' +
    '<button data-copy="' + esc(j.title + ' — ' + j.company + '\n' + (j.url || '')) + '">📋 COPY</button>' +
    '<button class="brew-link-btn" data-brew="' + esc(j._key) + '" title="Write a cover letter for this job">⚗ BREW LETTER</button>' +
    '<span style="flex:1"></span>' +
    '<button id="prevJob" title="Previous (←)">◀</button>' +
    '<button id="nextJob" title="Next (→)">▶</button>';
}

/* ---------- modals ---------- */

function openModal(title, html) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  $('#modal').classList.add('open');
}
function closeModal() { $('#modal').classList.remove('open'); }

/** Shown when a posting has no usable application link. The demo dataset has
 *  none by design; real postings scraped from job boards always do, so this
 *  never fires when you run Job Quest locally on your own CSVs. */
function showNoPosting() {
  sfx.unmark();
  openModal('🚫 NO POSTING AVAILABLE',
    '<div class="dblock"><h4>This is demo data</h4>' +
      '<p>There is no live job posting behind this card. The public demo ships with ' +
      'invented companies and roles so the tracker can be explored without showing ' +
      'anyone’s real job search.</p>' +
      '<p style="margin-top:12px">Run Job Quest locally with your own ' +
      '<code>postings.csv</code> and these buttons open the real listings instead.</p>' +
    '</div>');
}

function showAchievements() {
  const got = new Set(state.profile.achievements || []);
  const xp = totalXP();
  const L = levelFromXP(xp);
  const html =
    '<div class="dblock"><h4>Progress</h4><div class="statgrid">' +
      '<div class="statcell"><div class="k">Level</div><div class="v">' + L + ' — ' + esc(levelTitle(L)) + '</div></div>' +
      '<div class="statcell"><div class="k">Total XP</div><div class="v">' + xp + '</div></div>' +
      '<div class="statcell"><div class="k">Applications</div><div class="v">' + countReached('applied') + '</div></div>' +
      '<div class="statcell"><div class="k">Badges</div><div class="v">' + got.size + ' / ' + ACHIEVEMENTS.length + '</div></div>' +
    '</div></div>' +
    '<div class="dblock"><h4>Badges</h4><div class="achv-grid">' +
      ACHIEVEMENTS.map(a => '<div class="achv' + (got.has(a.id) ? ' got' : '') + '">' +
        '<span class="ico">' + a.icon + '</span><div><div class="nm">' + esc(a.name) + '</div>' +
        '<div class="ds">' + esc(a.desc) + '</div></div></div>').join('') +
    '</div></div>' +
    '<div class="dblock"><h4>XP Table</h4><ul class="bullets">' +
      STATUSES.filter(s => s.xp > 0).map(s => '<li>' + s.icon + ' ' + s.label + ' — <b style="color:var(--lime)">+' + s.xp + ' XP</b> (first time each job reaches it)</li>').join('') +
      '<li>🏆 Each badge — <b style="color:var(--lime)">+20 XP</b></li>' +
    '</ul></div>' +
    '<div class="dblock"><h4>Start over</h4>' +
      '<p>Undo a single mis-click from that job\u2019s dossier instead — this clears everything.</p>' +
      '<div style="margin-top:10px"><button id="btnResetProgress" class="danger-btn">⚠ RESET ALL PROGRESS</button></div>' +
    '</div>';
  openModal('🏆 ACHIEVEMENTS', html);
}

function showHelp() {
  const rows = [
    ['/', 'Jump to search'],
    ['Esc', 'Close panel / modal'],
    ['← →', 'Previous / next job while a dossier is open'],
    ['0-6', 'Set status on the open dossier (0 clears it)'],
    ['R', 'Reset all filters'],
  ];
  const files = (META.files || []).map(f =>
    '<li>' + esc(f.name) + ' — ' + f.count + ' rows, updated ' +
    new Date(f.modified * 1000).toLocaleString() + '</li>').join('');
  openModal('❓ HOW TO PLAY',
    '<div class="dblock"><h4>Keyboard</h4>' +
      rows.map(([k, d]) => '<div class="help-row"><span class="kbd">' + esc(k) + '</span>' + esc(d) + '</div>').join('') +
    '</div>' +
    '<div class="dblock"><h4>Search syntax</h4><ul class="bullets">' +
      '<li>Multiple words must <b>all</b> appear: <code>forward deployed nyc</code></li>' +
      '<li>Quote a phrase: <code>"chief of staff"</code></li>' +
      '<li>Exclude with a minus: <code>engineer -senior</code></li>' +
      '<li>Your own notes are searched too.</li>' +
    '</ul></div>' +
    '<div class="dblock"><h4>Where your data lives</h4><p>' + (DEMO
      ? 'These postings are <b>invented demo data</b> — no real job listings are shown, and ' +
        'the apply buttons have nothing behind them. Statuses, notes and XP are kept in this ' +
        'browser only (localStorage), so they survive a reload but are not saved to any server.'
      : 'Statuses, notes, saved loadouts and XP are written to <b>job_tracker_state.json</b> ' +
        'next to the CSVs, with a rolling backup in <b>job_tracker_state.backup.json</b>. ' +
        'The weekly scheduled task only rewrites the CSVs, so your progress is never overwritten. ' +
        'The browser also keeps a mirror copy as a safety net.') + '</p></div>' +
    '<div class="dblock"><h4>Loaded data</h4><ul class="bullets">' + files + '</ul></div>' +
    '<div class="dblock"><h4>Backup</h4><p>Use the buttons below to export or restore your progress as a JSON file.</p>' +
      '<div style="display:flex;gap:8px;margin-top:10px"><button id="btnExport">⬇ EXPORT</button>' +
      '<button id="btnImport">⬆ IMPORT</button></div></div>');
}

function exportState() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'job_tracker_state_' + todayISO() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
}

function importState() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.onchange = () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || typeof data !== 'object') throw new Error('not an object');
        if (!confirm('Replace your current progress with this file?')) return;
        Object.assign(state, { jobs: {}, savedFilters: [], profile: {} }, data);
        save(); renderHUD(); renderFilters(); refresh(); closeModal();
        toast('achv', '⬆ IMPORTED', Object.keys(state.jobs).length + ' tracked jobs');
      } catch (e) {
        alert('Could not read that file: ' + e.message);
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

/* ---------- events ---------- */

function debounce(fn, ms) {
  let t;
  return function () {
    const args = arguments;
    clearTimeout(t);
    t = setTimeout(() => fn.apply(null, args), ms);
  };
}

function wireEvents() {
  $('#q').addEventListener('input', debounce(e => { F.q = e.target.value; refresh(); }, 180));

  const sliders = [
    ['#minOverall', 'minOverall', '#valOverall', v => v || '0'],
    ['#minInterest', 'minInterest', '#valInterest', v => v || '0'],
    ['#minFit', 'minFit', '#valFit', v => v || '0'],
    ['#minComp', 'minComp', '#valComp', v => (v ? '$' + v + 'K' : 'any')],
  ];
  sliders.forEach(([sel, field, out, fmt]) => {
    const el = $(sel);
    el.addEventListener('input', () => {
      F[field] = Number(el.value);
      $(out).textContent = fmt(F[field]);
      refreshDebounced();
    });
  });

  $('#coSearch').addEventListener('input', debounce(() =>
    renderMultiSelect($('#coList'), $('#coSearch'), uniqueCounts(j => j.company), F.companies,
      v => { toggleIn(F.companies, v); renderFilters(); refresh(); }), 140));
  $('#deptSearch').addEventListener('input', debounce(() =>
    renderMultiSelect($('#deptList'), $('#deptSearch'), uniqueCounts(j => j.dept), F.departments,
      v => { toggleIn(F.departments, v); renderFilters(); refresh(); }), 140));

  $('#sortSel').addEventListener('change', e => { sortBy = e.target.value; refresh(); });
  $('#btnView').addEventListener('click', () => {
    listView = !listView;
    $('#btnView').textContent = listView ? '▤' : '▦';
    localStorage.setItem('jq_view', listView ? 'list' : 'grid');
    renderCards();
  });
  $('#btnReset').addEventListener('click', resetFilters);
  $('#btnSaveFilter').addEventListener('click', saveCurrentFilter);
  $('#btnAlchemy').addEventListener('click', () => { location.href = './alchemy.html'; });
  $('#btnAchievements').addEventListener('click', () => { sfx.click(); showAchievements(); });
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
  $('#btnMobileFilters').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  $('#cards').addEventListener('click', e => {
    const quick = e.target.closest('[data-quick]');
    if (quick) { e.stopPropagation(); setStatus(quick.dataset.key, quick.dataset.quick); return; }
    const card = e.target.closest('.card');
    if (card) openDrawer(card.dataset.key);
  });
  $('#cards').addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest('.card');
    if (card) { e.preventDefault(); openDrawer(card.dataset.key); }
  });

  $('#loadMore').addEventListener('click', e => {
    if (!e.target.closest('#btnMore')) return;
    shown += PAGE_SIZE;
    renderCards();
  });

  $('#scrim').addEventListener('click', closeDrawer);
  $('#drawer').addEventListener('click', e => {
    if (e.target.closest('#drawerClose')) return closeDrawer();
    const st = e.target.closest('[data-status]');
    if (st) return setStatus(activeKey, st.dataset.status);
    const rs = e.target.closest('[data-reset]');
    if (rs) return resetJob(rs.dataset.reset);
    const open = e.target.closest('[data-open]');
    if (open) {
      const url = open.dataset.open || '';
      // Anything that is not a real http(s) link gets the popup instead. This
      // covers the demo dataset (no URLs at all) and refuses to hand a
      // malformed or javascript: value to window.open.
      if (!/^https?:\/\//i.test(url)) { showNoPosting(); return; }
      window.open(url, '_blank', 'noopener');
      return;
    }
    const brew = e.target.closest('[data-brew]');
    if (brew) {
      // A new tab keeps your place on the board. The station has its own
      // state file, so the two pages never overwrite each other's saves.
      window.open('./alchemy.html?job=' + encodeURIComponent(brew.dataset.brew), '_blank');
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      navigator.clipboard.writeText(copy.dataset.copy)
        .then(() => toast('xp', '📋 COPIED', ''))
        .catch(() => {});
      return;
    }
    if (e.target.closest('#prevJob')) return stepJob(-1);
    if (e.target.closest('#nextJob')) return stepJob(1);
  });
  $('#drawer').addEventListener('input', e => {
    if (e.target.id !== 'noteBox') return;
    const r = state.jobs[activeKey] || { status: 'none', reached: [], history: [] };
    r.note = e.target.value;
    r.updated = new Date().toISOString();
    state.jobs[activeKey] = r;
    save();                 // mirrors to localStorage at once, PUTs shortly after
    afterNoteDebounced();   // badge check + card repaint can wait
  });

  $('#modal').addEventListener('click', e => {
    if (e.target.id === 'modal' || e.target.closest('#modalClose')) return closeModal();
    if (e.target.closest('#btnExport')) return exportState();
    if (e.target.closest('#btnImport')) return importState();
    if (e.target.closest('#btnResetProgress')) return resetAllProgress();
  });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === 'Escape') {
      if ($('#modal').classList.contains('open')) return closeModal();
      if (activeKey) return closeDrawer();
      $('#sidebar').classList.remove('open');
      return;
    }
    if (typing) return;
    if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
    if (e.key === 'r' || e.key === 'R') { resetFilters(); return; }
    if (activeKey) {
      if (e.key === 'ArrowLeft')  { stepJob(-1); return; }
      if (e.key === 'ArrowRight') { stepJob(1); return; }
      const n = parseInt(e.key, 10);
      if (n >= 0 && n <= 6) setStatus(activeKey, STATUSES[n].id);
    }
  });
}

const refreshDebounced = debounce(refresh, 140);
const afterNoteDebounced = debounce(() => {
  if (checkAchievements()) renderHUD();
  renderCards();
}, 700);

/** Last-ditch write when the tab is closing: localStorage is synchronous, and
 *  sendBeacon survives teardown where fetch would be cancelled. */
function flushNow() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  if (!serverOk || !navigator.sendBeacon) return;
  try {
    navigator.sendBeacon('/api/state', new Blob([JSON.stringify(state)], { type: 'application/json' }));
  } catch (e) { /* nothing more we can do */ }
}
window.addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushNow();
});

function stepJob(delta) {
  const i = VIEW.findIndex(j => j._key === activeKey);
  if (i === -1) return;
  const next = VIEW[i + delta];
  if (!next) return;
  if (i + delta >= shown) { shown += PAGE_SIZE; renderCards(); }
  sfx.click();
  openDrawer(next._key);
}

function resetFilters() {
  Object.assign(F, emptyFilters());
  sortBy = 'overall';
  $('#sortSel').value = 'overall';
  $('#coSearch').value = '';
  $('#deptSearch').value = '';
  sfx.unmark();
  syncControls();
  refresh();
}

/* ---------- boot ---------- */

async function init() {
  if (localStorage.getItem('jq_crt') === 'off') document.body.classList.add('no-crt');
  $('#btnSound').textContent = soundOn ? '🔊' : '🔇';
  listView = localStorage.getItem('jq_view') === 'list';
  $('#btnView').textContent = listView ? '▤' : '▦';

  try {
    await loadJobs();
  } catch (e) {
    document.querySelector('.layout').innerHTML =
      '<div class="no-results pix" style="grid-column:1/-1"><div style="font-size:40px">🕹</div>' +
      '<h3>CARTRIDGE NOT FOUND</h3>' +
      '<p>Could not reach the local server, and the bundled demo data ' +
      '(<code>tracker/demo/jobs.json</code>) could not be loaded either.</p>' +
      '<p style="margin-top:14px;color:var(--ink)">Open a terminal in the project folder and run:</p>' +
      '<p style="margin-top:8px"><code style="background:var(--bg);border:2px solid #000;padding:8px 12px;display:inline-block">python3 serve.py</code></p>' +
      '<p style="margin-top:14px;color:var(--ink-faint);font-size:11px">(' + esc(e.message) + ')</p></div>';
    return;
  }

  await loadState();
  if (DEMO) {
    document.body.classList.add('is-demo');
    setSaveDot('demo', 'DEMO · LOCAL');
  } else {
    setSaveDot(serverOk ? '' : 'error', serverOk ? 'READY' : 'LOCAL ONLY');
  }

  const fileNote = (META.files || []).map(f => f.count + ' ' + f.source).join(' + ');
  $('#dataNote').textContent = fileNote + ' · ' + Object.keys(state.jobs).length + ' tracked';
  $('#searchHint').textContent = JOBS.length + ' rows';

  wireEvents();
  renderHUD();
  syncControls();
  refresh();

  if (!Object.keys(state.jobs).length && !state.savedFilters.length) {
    setTimeout(() => toast('achv', '🕹 WELCOME, LEVEL 1', 'Open a quest and mark it to earn XP. Press ? for help.'), 600);
  }
}

init();
