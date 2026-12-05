(() => {
'use strict';

const {
  getChannels,
  getFavourites,
  setChannelOrder,
  channelById,
  toggleFavourite,
  getDay,
  getDayExtras,
  pruneCache,
  currentDayKey,
  dayWindow,
  dayRange,
  shiftDay,
  prefs
} = Flimmer.store;
const { DEMO, fetchExtras, scaledImage, logoImage } = Flimmer.api;

// Inside Claude's artifact viewer: no service worker, no history entries, downloads via the host.
const IN_ARTIFACT = globalThis.FLIMMER_ARTIFACT === true;
// A fixed day of real data embedded in the page (Claude's viewer cannot reach the feed).
const FIXED_DAY = typeof globalThis.FLIMMER_SNAPSHOT === 'string' ? globalThis.FLIMMER_SNAPSHOT : null;

/* ---------- helpers ---------- */

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const view = $('#view');
const sheet = $('#sheet');
const picker = $('#picker');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const icon = name => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const pad = n => String(n).padStart(2, '0');
const hm = ms => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const mins = ms => Math.max(1, Math.round(ms / 60000));
const keyToDate = key => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};
function dayName(key, long = false) {
  const today = currentDayKey();
  if (key === today) return 'Heute';
  if (key === shiftDay(today, 1)) return 'Morgen';
  if (key === shiftDay(today, -1)) return 'Gestern';
  const d = keyToDate(key);
  return long ? `${WD_LONG[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.` : `${WD[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}
const pct = (l, now) => Math.min(100, Math.max(0, ((now - l.start) / (l.end - l.start)) * 100));
const isLive = (l, now) => l.start <= now && l.end > now;


const registry = new Map();
function reg(chId, l) {
  const key = `${chId}|${l.start}`;
  registry.set(key, l);
  return key;
}

// Logos load lazily: the picker lists every channel, but only the rows in view fetch theirs.
const tile = ch =>
  `<span class="tile">${
    ch.logo
      ? `<img src="${esc(logoImage(ch.logo))}" alt="" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer">`
      : ''
  }<span class="tn">${esc(ch.name)}</span></span>`;

/* ---------- toast ---------- */

const toastEl = $('#toast');
let toastTimer;
function toast(msg, ms = 3200) {
  const host = [sheet, picker].find(d => d.open) || document.body; // modal dialogs sit above everything else
  if (toastEl.parentElement !== host) host.append(toastEl);
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), ms);
}

/* ---------- state ---------- */

// mode: 'now', '2015', '2200' or 'other' (with a chosen day and time)
const state = { mode: 'now', otherDay: null, otherTime: '18:00' };
let shown = null; // { days, from, to, span, ppm, lists: Map, favs, res }

const today = () => FIXED_DAY || currentDayKey();

function targetTime() {
  if (state.mode === 'now') {
    const now = Date.now();
    if (!FIXED_DAY) return now;
    const { from, to } = dayWindow(FIXED_DAY);
    return now >= from && now < to ? now : keyToDate(FIXED_DAY).setHours(20, 15, 0, 0);
  }
  if (state.mode === 'other') {
    const [h, m] = state.otherTime.split(':').map(Number);
    const d = keyToDate(state.otherDay || today());
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + (h < 5 ? 1 : 0), h, m).getTime();
  }
  const [h, m] = state.mode === '2015' ? [20, 15] : [22, 0];
  const t = keyToDate(today()).setHours(h, m, 0, 0);
  // long past (e.g. 20:15 at midnight): show the next evening instead
  if (!FIXED_DAY && Date.now() - t > 3 * 3600_000) return keyToDate(shiftDay(today(), 1)).setHours(h, m, 0, 0);
  return t;
}

/* ---------- header ---------- */

function header() {
  const other =
    state.mode === 'other' ? `${state.otherDay && state.otherDay !== currentDayKey() ? `${dayName(state.otherDay)} ` : ''}${state.otherTime}` : 'Zeit';
  const btn = (mode, label) => `<button data-mode="${mode}" aria-pressed="${state.mode === mode}">${label}</button>`;
  return `<header class="top">
      <div class="seg" role="group" aria-label="Zeitpunkt">
        ${btn('now', 'Jetzt')}${btn('2015', '20:15')}${btn('2200', '22:00')}${btn('other', `${icon('clock')}${esc(other)}`)}
      </div>
      <button class="iconbtn" data-act="pick" aria-label="Sender auswählen">${icon('channels')}</button>
    </header>`;
}

function demoNote() {
  if (!DEMO) return '';
  const d = FIXED_DAY && keyToDate(FIXED_DAY);
  const text = FIXED_DAY
    ? `Fest eingebettet: echtes Programm vom ${d.getDate()}.${d.getMonth() + 1}., 16 bis 5 Uhr.`
    : 'Beispieldaten (Demo-Modus).';
  return `<p class="demo">${esc(text)}</p>`;
}

/* ---------- timeline ---------- */

/**
 * TV days shown around moment t. The lanes are not cut at 05:00: early in the morning they start
 * with the night before, late in the evening tomorrow is included, and swiping towards the end
 * appends the next day (extendWindow).
 */
function daysAround(t) {
  const day = FIXED_DAY || currentDayKey(t);
  if (FIXED_DAY) return [day];
  const { from, to } = dayWindow(day);
  const avail = dayRange();
  const days = [day];
  if (t - from < 3 * 3600_000 && avail.includes(shiftDay(day, -1))) days.unshift(shiftDay(day, -1));
  else if (to - t < 6 * 3600_000 && avail.includes(shiftDay(day, 1))) days.push(shiftDay(day, 1));
  return days;
}

/**
 * Listings of several days for the same channels, merged. Each day contributes the shows that start
 * within it (the first day also the one already running at its start); if the days were fetched at
 * different times and the schedule moved meanwhile, a show is cut where the next one starts.
 */
async function loadDays(ids, days) {
  const parts = await Promise.all(days.map(d => getDay(ids, d)));
  const map = new Map();
  for (const id of ids) map.set(id, mergeDays(days.map((d, i) => ({ list: parts[i].map.get(id), ...dayWindow(d) }))));
  return { map, offline: parts.some(p => p.offline), at: Math.min(...parts.map(p => p.at)) };
}
function mergeDays(spans) {
  const out = [];
  spans.forEach(({ list, from, to }, i) => {
    for (const l of list || []) {
      if ((i === 0 || l.start >= from) && (i === spans.length - 1 || l.start < to)) out.push(l);
    }
  });
  out.sort((a, b) => a.start - b.start);
  for (let i = 1; i < out.length; i++) {
    if (out[i].start < out[i - 1].end) out[i - 1] = { ...out[i - 1], end: out[i].start };
  }
  return out.filter(l => l.end > l.start);
}

async function render({ reload = false } = {}) {
  const t = targetTime();
  if (!reload && shown && t >= shown.from && t < shown.to && $('.tl', view)) {
    $('.top', view).outerHTML = header();
    return scrollToTime(t, true);
  }

  view.innerHTML = `${header()}${demoNote()}<div class="tl" tabindex="0" aria-label="Programm">${'<span class="skel"></span>'.repeat(10)}</div>`;
  const tl = $('.tl', view);
  try {
    await getChannels();
    const favs = getFavourites();
    if (!favs.length) {
      tl.innerHTML = `<div class="msg"><h2>Noch keine Sender ausgewählt</h2><p>Wähle aus, welche Sender hier erscheinen.</p>
        <button class="btn primary" data-act="pick">Sender auswählen</button></div>`;
      return;
    }
    const days = daysAround(t);
    const res = await loadDays(favs.map(c => c.id), days);
    const from = dayWindow(days[0]).from;
    const to = dayWindow(days[days.length - 1]).to;
    shown = {
      days,
      from,
      to,
      span: Math.round((to - from) / 60000),
      ppm: matchMedia('(min-width: 900px)').matches ? 5 : 4,
      favs,
      res,
      lists: res.map
    };
    build(tl);
    scrollToTime(t, false);
    renderAround(tl, true);
    updateCorner();
    preloadShown();
    // widths change once the web font has loaded
    if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => tl.isConnected && fitTitles(tl, undefined, true));
  } catch (err) {
    shown = null;
    tl.innerHTML = `<div class="msg"><h2>Programm konnte nicht geladen werden</h2><p>${esc(err.message || 'Unbekannter Fehler')}</p>
      <p>Prüfe die Internetverbindung und versuche es erneut.</p><button class="btn primary" data-act="retry">Erneut versuchen</button></div>`;
  }
}

/* The corner names the day at the left edge of the lanes; near the end the next day is added. */
let edgeFrame = 0;
function onTimelineScroll() {
  if (!edgeFrame) edgeFrame = requestAnimationFrame(() => {
    edgeFrame = 0;
    const tl = $('.tl', view);
    if (!tl || !shown) return;
    updateCorner();
    renderAround(tl);
    updateNear(tl);
    fitVisible(tl);
    if (tl.scrollLeft + 2 * tl.clientWidth > tl.scrollWidth) extendWindow();
  });
}
function updateCorner() {
  const tl = $('.tl', view);
  const corner = tl && $('.corner', tl);
  if (!corner || !shown) return;
  const name = dayName(currentDayKey(shown.from + (tl.scrollLeft / shown.ppm) * 60000));
  if (corner.textContent !== name) corner.textContent = name;
}

const MAX_DAYS = 4;
let extending = null;
function extendWindow() {
  if (extending || !shown || FIXED_DAY || shown.days.length >= MAX_DAYS) return;
  const next = shiftDay(shown.days[shown.days.length - 1], 1);
  if (!dayRange().includes(next)) return;
  const was = shown;
  extending = (async () => {
    const ids = was.favs.map(c => c.id);
    const res = await getDay(ids, next);
    const tl = $('.tl', view);
    if (shown !== was || !tl) return; // the view was rebuilt meanwhile
    const oldTo = shown.to;
    shown.days.push(next);
    shown.to = dayWindow(next).to;
    shown.span = Math.round((shown.to - shown.from) / 60000);
    for (const id of ids) {
      shown.lists.set(id, mergeDays([
        { list: shown.lists.get(id), from: shown.from, to: oldTo },
        { list: res.map.get(id), from: oldTo, to: shown.to }
      ]));
    }

    $('.tl-in', tl).style.setProperty('--span', shown.span);
    $('.hours', tl).insertAdjacentHTML('beforeend', hourTicks(oldTo, shown.to));
    // blocks cut at the old end get their full length: lay the lanes out again and redraw
    shown.parts = shown.favs.map(ch => partsOf(shown.lists.get(ch.id) || []));
    shown.rendered.forEach(m => {
      m.forEach(el => el.remove());
      m.clear();
    });
    renderAround(tl, true);
    preloadShown();
  })()
    .catch(() => {}) // offline: the lanes simply end here for now
    .finally(() => (extending = null));
}

/* ---------- preloading ----------
 * Pictures and people of every show on the loaded days are fetched in the background, nearest to
 * now first, so opening a show is instant (and works offline). They are kept on the device:
 * the details by store.getDayExtras, the pictures by the service worker (or the HTTP cache). */

const PRELOAD_PARALLEL = 6;
const PICTURE_CACHE = 'flimmer-pictures-v1'; // the service worker's picture cache (sw.js)
const preloaded = new Set(); // picture URLs already loaded in this session
let preloadRun = 0;

function preloadImage(url) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      preloaded.add(url);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });
}

// The hairline at the top: shown only when the download takes longer than a moment.
const dl = $('#dl');
let dlTimer = 0;
function dlProgress(p) {
  if (p == null) {
    clearTimeout(dlTimer);
    dlTimer = 0;
    dl.classList.remove('on');
    return;
  }
  dl.style.setProperty('--p', p.toFixed(3));
  dl.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  if (!dl.classList.contains('on') && !dlTimer) {
    dlTimer = setTimeout(() => {
      dlTimer = 0;
      dl.classList.add('on');
    }, 500);
  }
}

async function preloadShown() {
  if (DEMO || FIXED_DAY || !shown) return;
  const run = ++preloadRun; // a newer run (new view, added day) takes over
  dlProgress(0.03);
  const now = Date.now();
  const shows = [];
  for (const list of shown.lists.values()) for (const l of list) if (l.pid) shows.push(l);
  shows.sort((a, b) => Math.abs(a.start - now) - Math.abs(b.start - now));

  const byDay = new Map(); // in order of the nearest show
  for (const l of shows) {
    const day = currentDayKey(l.start);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(l.pid);
  }
  const extras = {};
  for (const [day, pids] of byDay) {
    Object.assign(extras, await getDayExtras(day, pids).catch(() => ({})));
    if (run !== preloadRun) return;
  }

  const urls = [...new Set(shows.map(l => extras[l.pid] && extras[l.pid].image).filter(Boolean).map(u => scaledImage(u)))];
  // Pictures the service worker keeps already need nothing; only the missing ones are loaded.
  const kept =
    'caches' in self && navigator.serviceWorker && navigator.serviceWorker.controller
      ? await caches.open(PICTURE_CACHE).catch(() => null)
      : null;
  const missing = await Promise.all(
    urls.map(async u => {
      if (preloaded.has(u)) return false;
      if (kept && (await kept.match(u).catch(() => null))) {
        preloaded.add(u);
        return false;
      }
      return true;
    })
  );
  if (run !== preloadRun) return;
  const queue = urls.filter((u, i) => missing[i]);
  const total = queue.length;
  if (!total) return dlProgress(null);
  let done = 0;
  dlProgress(0.08); // details are in; the pictures make up the rest
  const worker = async () => {
    while (queue.length && run === preloadRun) {
      await preloadImage(queue.shift());
      if (run === preloadRun) dlProgress(0.08 + 0.92 * (++done / total));
    }
  };
  await Promise.all(Array.from({ length: PRELOAD_PARALLEL }, worker));
  if (run === preloadRun) dlProgress(null);
}

// Shows too short to hold a readable block (a 2-minute news update) are drawn as part of the
// block before them, so the lane shows no empty-looking sliver. They stay in the data for "Danach".
const MIN_BLOCK_PX = 26;
function partsOf(list) {
  const { from, span, ppm } = shown;
  const parts = [];
  for (const l of list) {
    const s = Math.max(0, (l.start - from) / 60000);
    const e = Math.min(span, (l.end - from) / 60000);
    if (e <= s) continue;
    const prev = parts[parts.length - 1];
    if ((e - s) * ppm < MIN_BLOCK_PX && prev && prev.e >= s - 0.01) {
      prev.e = e;
      continue;
    }
    parts.push({ l, s, e });
  }
  return parts;
}

/*
 * Only blocks within RENDER_PX of the screen are in the page; swiping adds the ones coming up and
 * drops those far behind. Every element inside the scrolling lanes adds to the work of each frame
 * of a swipe, and a few days of programme are a couple of thousand blocks.
 */
const RENDER_PX = 1600;
const REFILL_PX = 800;
function renderAround(tl, force = false) {
  if (!shown) return;
  const { ppm, span } = shown;
  const a0 = tl.scrollLeft / ppm;
  const b0 = (tl.scrollLeft + tl.clientWidth) / ppm;
  const keep = REFILL_PX / ppm;
  const enoughBefore = shown.ra <= 0 || a0 - shown.ra >= keep;
  const enoughAfter = shown.rb >= span || shown.rb - b0 >= keep;
  if (!force && shown.ra != null && enoughBefore && enoughAfter) return;
  const a = Math.max(0, a0 - RENDER_PX / ppm);
  const b = Math.min(span, b0 + RENDER_PX / ppm);
  shown.ra = a;
  shown.rb = b;

  const now = Date.now();
  const added = [];
  $$('.track', tl).forEach((track, i) => {
    const have = shown.rendered[i];
    have.forEach((el, p) => {
      if (p.e > a && p.s < b) return;
      el.remove();
      have.delete(p);
    });
    let html = '';
    const fresh = [];
    for (const p of shown.parts[i]) {
      if (p.s >= b) break;
      if (p.e <= a || have.has(p)) continue;
      html += blockHTML(shown.favs[i], p.l, now, p.s, p.e);
      fresh.push(p);
    }
    if (!fresh.length) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const els = [...tpl.content.children];
    track.append(tpl.content);
    fresh.forEach((p, k) => {
      els[k]._p = p; // its place in the lane, for fitting the title
      have.set(p, els[k]);
      added.push(els[k]);
    });
  });
  if (added.length) fitTitles(tl, added);
  indexNear(tl);
}

// "noch 52 Min." needs about 80px; smaller blocks say "52 Min."
const leftText = (blockPx, ms) => (blockPx < 104 ? `${mins(ms)} Min.` : `noch ${mins(ms)} Min.`);

function blockHTML(ch, l, now, s, e) {
  const { ppm } = shown;
  const d = e - s;
  const live = isLive(l, now);
  const cls = `blk${live ? ' live' : l.end <= now ? ' past' : ''}${d * ppm < 64 ? ' narrow' : ''}`;
  return `<button class="${cls}" style="--s:${s};--d:${d}${live ? `;--p:${pct(l, now).toFixed(1)}%` : ''}" data-k="${reg(ch.id, l)}" data-start="${l.start}" data-end="${l.end}">
      <span class="bin"><span class="bi"><span class="bt">${esc(l.title)}</span><span class="bm">${live ? leftText(d * ppm, l.end - now) : hm(l.start)}</span></span></span>
    </button>`;
}

function build(tl) {
  const { from, to, span, ppm, favs, lists } = shown;
  const now = Date.now();
  registry.clear();

  const n = (now - from) / 60000;
  const showNow = n >= 0 && n <= span;
  shown.parts = favs.map(ch => partsOf(lists.get(ch.id) || []));
  shown.rendered = favs.map(() => new Map()); // part -> element, filled by renderAround
  shown.ra = shown.rb = null;
  const lanes = favs.map(ch => `<div class="lane"><div class="ch">${tile(ch)}</div><div class="track"></div></div>`).join('');

  tl.innerHTML = `<div class="tl-in" style="--ppm:${ppm}px;--span:${span};--n:${n}">
      <div class="ruler"><div class="corner"></div><div class="hours">${hourTicks(from, to)}${
        showNow ? `<span class="nowpill num">${hm(now)}</span>` : ''
      }</div></div>
      ${lanes}
      ${showNow ? '<div class="nowline"></div>' : ''}
    </div>`;
  tl.addEventListener('scroll', onTimelineScroll, { passive: true });
}

// Marks blocks within a strip around the channel column's edge (.near): only those are sticky and
// get the sliding-title animations, since all of that is recalculated on every frame of a swipe.
// The strip reaches 320px either side, so a block is ready a few frames before it arrives. Plain
// arithmetic on the scroll position: classes change only when a block enters or leaves the strip.
const NEAR_PX = 320;
let nearLanes = []; // per lane: [{ el, s, e }] in minutes, sorted by start
let nearSet = new Set();
function indexNear(tl) {
  nearLanes = shown.rendered.map(m => [...m].map(([p, el]) => ({ el, s: p.s, e: p.e })).sort((a, b) => a.s - b.s));
  nearSet.forEach(el => el.isConnected || nearSet.delete(el));
  updateNear(tl);
}
function updateNear(tl) {
  if (!shown) return;
  const a = (tl.scrollLeft - NEAR_PX) / shown.ppm;
  const b = (tl.scrollLeft + NEAR_PX) / shown.ppm;
  const next = new Set();
  for (const lane of nearLanes) {
    let lo = 0;
    let hi = lane.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lane[mid].s < a - 24 * 60) lo = mid + 1; // no show runs longer than a day
      else hi = mid;
    }
    for (let i = lo; i < lane.length && lane[i].s < b; i++) if (lane[i].e > a) next.add(lane[i].el);
  }
  nearSet.forEach(el => next.has(el) || el.classList.remove('near'));
  next.forEach(el => nearSet.has(el) || el.classList.add('near'));
  nearSet = next;
}
addEventListener('resize', () => {
  const tl = $('.tl', view);
  if (!tl || !shown) return;
  renderAround(tl);
  fitTitles(tl);
});

/** Hour marks between a and b, placed relative to the start of the lanes. */
function hourTicks(a, b) {
  let html = '';
  for (let t = Math.ceil(a / 3600000) * 3600000; t < b; t += 3600000) {
    html += `<span class="hour" style="--m:${(t - shown.from) / 60000}">${hm(t)}</span>`;
  }
  return html;
}

/**
 * Titles fit the part of their block that is on screen. A title that would run into the fade at the
 * end of that part is split over two lines: as many words as fit, then the rest (which fades out if it
 * is still too long). The visible part changes while swiping (a block running past the screen edge, or
 * one sliding out under the channel column), so fitting runs on every scroll frame: word widths are
 * measured once per block from a canvas, and a title is only rewritten when its split changes.
 * With very little room (a block almost out of view) a title stays on one line and fades.
 */
const FADE_PX = 14;
const MIN_ROOM = 72;
let measureCtx = null;
let titleFont = null;

function titleMetrics(b) {
  if (b._m) return b._m;
  const bt = $('.bt', b);
  const title = (bt.dataset.t ||= bt.textContent);
  measureCtx ||= document.createElement('canvas').getContext('2d');
  titleFont ||= getComputedStyle(bt).fontFamily;
  measureCtx.font = `600 15px ${titleFont}`;
  const one = measureCtx.measureText(title).width;
  measureCtx.font = `600 ${b.classList.contains('narrow') ? 13 : 14}px ${titleFont}`;
  const words = title.split(' ');
  const prefix = words.map((_, i) => measureCtx.measureText(words.slice(0, i + 1).join(' ')).width);
  return (b._m = { title, words, one, prefix });
}

/** Room for a block's title at the current scroll position, and whether the screen's edge cuts it. */
function roomOf(tl, b) {
  const { ppm, chw } = shown;
  const pad = b.classList.contains('narrow') ? 10 : 18;
  const s = b._p.s * ppm;
  const e = b._p.e * ppm - 2;
  const x = tl.scrollLeft; // lane coordinates: the visible part runs from x to x + the lanes' width
  const right = x + tl.clientWidth - chw;
  const start = Math.max(s, x); // a show that started off-screen keeps its title at the channel column
  const end = Math.min(e, right);
  if (end <= start) return { room: e - s - pad, edge: false }; // off screen: fitted when it comes in
  return { room: end - start - pad, edge: e > right };
}

function fitBlock(tl, b) {
  const { room, edge } = roomOf(tl, b);
  const r = Math.floor(room);
  if (b._room === r) return;
  b._room = r;
  const m = titleMetrics(b);
  let n = 0; // words on the first line; 0: the whole title on one line
  if (m.one > room - FADE_PX && room >= MIN_ROOM) {
    n = 1;
    while (n < m.words.length && m.prefix[n] <= room) n++;
  }
  const cut = n > 0 && m.prefix[0] > room; // a first word that alone is too long
  const bt = $('.bt', b);
  const limit = edge ? `${Math.max(0, r)}px` : ''; // so the fade sits at the screen edge, not beyond it
  if (bt.style.maxWidth !== limit) bt.style.maxWidth = limit;
  const key = n ? `${n}${cut ? 'c' : ''}` : 'one';
  if (b.dataset.fit === key) return;
  b.dataset.fit = key;
  if (!n) {
    b.classList.remove('wrap');
    bt.textContent = m.title;
    return;
  }
  const first = m.words.slice(0, n).join(' ');
  const rest = m.words.slice(n).join(' ');
  b.classList.add('wrap');
  bt.innerHTML =
    `<span class="l1${cut ? ' cut' : ''}">${esc(first)}${rest ? ' ' : ''}</span>` +
    (rest ? `<span class="l2">${esc(rest)}</span>` : '');
}

/** Fits the given blocks anew (remeasure: after the web font has loaded). */
function fitTitles(tl, blocks = $$('.blk', tl), remeasure = false) {
  if (!shown) return;
  shown.chw = $('.ch', tl)?.offsetWidth ?? 0;
  if (remeasure) titleFont = null;
  for (const b of blocks) {
    if (!b._p) continue;
    if (remeasure) b._m = null;
    b._room = undefined;
    fitBlock(tl, b);
  }
}

/** On every scroll frame: refits the blocks whose visible room changed (those at the edges). */
function fitVisible(tl) {
  for (const m of shown.rendered) for (const b of m.values()) fitBlock(tl, b);
}

function scrollToTime(t, smooth) {
  const tl = $('.tl', view);
  if (!tl || !shown) return;
  // "Jetzt": the now line sits a third into the lanes, so a little of what ran before stays visible.
  // A chosen time (20:15, 22:00, …) sits flush at the left edge, so you see what starts then.
  const isNow = state.mode === 'now' && Math.abs(t - Date.now()) < 120000;
  const lanes = tl.clientWidth - ($('.ch', tl)?.offsetWidth ?? 0);
  const x = ((t - shown.from) / 60000) * shown.ppm - (isNow ? Math.round(lanes / 3) : 1);
  if (smooth && !reducedMotion.matches) glideTo(tl, Math.max(0, x));
  else {
    cancelAnimationFrame(glide);
    tl.scrollLeft = Math.max(0, x);
  }
}

/**
 * A quick ease-out scroll (150 to 300 ms by distance): the browser's own smooth scrolling takes much
 * longer on long jumps and cannot be sped up. A swipe during the glide takes over.
 */
let glide = 0;
function glideTo(tl, to) {
  cancelAnimationFrame(glide);
  const from = tl.scrollLeft;
  const dist = to - from;
  if (Math.abs(dist) < 2) return void (tl.scrollLeft = to);
  const ms = Math.min(300, 150 + Math.abs(dist) / 8);
  const t0 = performance.now();
  let last = from;
  const step = now => {
    if (Math.abs(tl.scrollLeft - last) > 2) return; // the user scrolled meanwhile
    const k = Math.min(1, (now - t0) / ms);
    last = from + dist * (1 - (1 - k) ** 3);
    tl.scrollLeft = last;
    last = tl.scrollLeft; // as the browser rounded it
    if (k < 1) glide = requestAnimationFrame(step);
  };
  glide = requestAnimationFrame(step);
}

// once a minute: move the now line, update running shows
setInterval(() => {
  const tl = $('.tl', view);
  if (!tl || !shown || document.hidden) return;
  const now = Date.now();
  const n = (now - shown.from) / 60000;
  if (n < 0 || n > shown.span) return;
  $('.tl-in', tl).style.setProperty('--n', n);
  const pill = $('.nowpill', tl);
  if (pill) pill.textContent = hm(now);
  $$('.blk', tl).forEach(b => {
    const l = { start: Number(b.dataset.start), end: Number(b.dataset.end) };
    const live = isLive(l, now);
    b.classList.toggle('live', live);
    b.classList.toggle('past', l.end <= now);
    if (live) {
      b.style.setProperty('--p', `${pct(l, now).toFixed(1)}%`);
      $('.bm', b).textContent = leftText(Number(b.style.getPropertyValue('--d')) * shown.ppm, l.end - now);
    } else if (b.style.getPropertyValue('--p')) {
      b.style.removeProperty('--p');
      $('.bm', b).textContent = hm(l.start);
    }
  });
}, 30_000);

view.addEventListener('click', e => {
  const item = e.target.closest('[data-k]');
  if (item) return openDetail(item.dataset.k);
  const mode = e.target.closest('[data-mode]');
  if (mode) {
    if (mode.dataset.mode === 'other') return openTimeChoice();
    state.mode = mode.dataset.mode;
    return render();
  }
  const act = e.target.closest('[data-act]');
  if (act && act.dataset.act === 'pick') openPicker();
  if (act && act.dataset.act === 'retry') render({ reload: true });
});

/* ---------- dialogs: shared behaviour ---------- */

function openDialog(dlg, tag) {
  if (dlg.open) return;
  dlg.showModal();
  // A history entry lets Android's back button close the dialog.
  if (!IN_ARTIFACT) {
    try {
      history.pushState({ [tag]: true }, '');
    } catch {
      /* not allowed here */
    }
  }
}
function closeDialog(dlg, tag) {
  if (!dlg.open) return;
  dlg.close();
  if (!IN_ARTIFACT && history.state && history.state[tag]) history.back();
}

for (const [dlg, tag] of [
  [sheet, 'sheet'],
  [picker, 'picker']
]) {
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    closeDialog(dlg, tag);
  });
  dlg.addEventListener('click', e => {
    if (e.target.closest('[data-act="close"]')) return closeDialog(dlg, tag);
    if (e.target !== dlg) return;
    // a tap on the dimmed backdrop lands on the dialog element, outside its box
    const r = dlg.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) closeDialog(dlg, tag);
  });
  enableSwipeToClose(dlg, () => closeDialog(dlg, tag));
}
addEventListener('popstate', () => [sheet, picker].forEach(d => d.open && d.close()));

/** Nearest ancestor of el (inside dlg) that scrolls vertically, or null. */
function scrollerOf(el, dlg) {
  for (let n = el; n && n !== dlg; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  }
  return null;
}

/**
 * Pull the sheet down anywhere to close it. Inside scrolled content the pull only starts
 * once that content is back at its top, so scrolling still works as usual.
 * Touch uses touch events (they can stop the page from scrolling); a mouse drags the handle.
 */
function enableSwipeToClose(dlg, close) {
  const CLOSE_PX = 90;
  const FLICK = 0.6; // px per ms
  let g = null;

  const move = dy => {
    dlg.style.transform = dy > 0 ? `translateY(${dy}px)` : '';
  };
  // speed of the last ~100 ms of movement, in px per ms
  const speed = samples => {
    const last = samples[samples.length - 1];
    const first = samples.find(s => last.t - s.t <= 100) || last;
    return last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
  };
  const release = (dy, v) => {
    const flick = dy > 24 && v > FLICK;
    if (dy > CLOSE_PX || flick) {
      if (reducedMotion.matches) {
        dlg.style.transform = '';
        return close();
      }
      dlg.style.transition = 'transform 0.16s ease-in';
      dlg.style.transform = 'translateY(100%)';
      setTimeout(() => {
        close();
        dlg.style.transition = '';
        dlg.style.transform = '';
      }, 160);
    } else if (dy > 0) {
      dlg.style.transition = 'transform 0.18s ease-out';
      dlg.style.transform = '';
      setTimeout(() => (dlg.style.transition = ''), 180);
    }
  };

  dlg.addEventListener(
    'touchstart',
    e => {
      if (e.touches.length !== 1 || e.target.closest('input, select, textarea')) return (g = null);
      const t = e.touches[0];
      g = { x: t.clientX, y: t.clientY, scroller: scrollerOf(e.target, dlg), pulling: false, y0: 0, samples: [] };
    },
    { passive: true }
  );
  dlg.addEventListener(
    'touchmove',
    e => {
      if (!g) return;
      const t = e.touches[0];
      if (!g.pulling) {
        const dx = t.clientX - g.x;
        const dy = t.clientY - g.y;
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        const atTop = !g.scroller || g.scroller.scrollTop <= 0;
        if (dy > 0 && Math.abs(dy) > Math.abs(dx) && atTop) {
          g.pulling = true;
          g.y0 = t.clientY;
        } else {
          g = null; // a scroll or a sideways swipe: leave it to the browser
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      g.samples.push({ y: t.clientY, t: e.timeStamp });
      if (g.samples.length > 12) g.samples.shift();
      move(t.clientY - g.y0);
    },
    { passive: false }
  );
  const touchEnd = e => {
    if (!g || !g.pulling) return (g = null);
    const t = e.changedTouches[0];
    const dy = e.type === 'touchcancel' ? 0 : t.clientY - g.y0;
    const v = speed(g.samples);
    g = null;
    release(dy, v);
  };
  dlg.addEventListener('touchend', touchEnd);
  dlg.addEventListener('touchcancel', touchEnd);

  // mouse and pen: drag the handle
  let p = null;
  dlg.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' || !e.target.closest('.grab')) return;
    p = { y: e.clientY, id: e.pointerId, samples: [] };
    dlg.setPointerCapture(e.pointerId);
  });
  dlg.addEventListener('pointermove', e => {
    if (!p || e.pointerId !== p.id) return;
    p.samples.push({ y: e.clientY, t: e.timeStamp });
    if (p.samples.length > 12) p.samples.shift();
    move(e.clientY - p.y);
  });
  const pointerEnd = e => {
    if (!p || e.pointerId !== p.id) return;
    const dy = e.type === 'pointercancel' ? 0 : e.clientY - p.y;
    const v = p.samples.length ? speed(p.samples) : 0;
    p = null;
    release(dy, v);
  };
  dlg.addEventListener('pointerup', pointerEnd);
  dlg.addEventListener('pointercancel', pointerEnd);
}

/* ---------- detail ---------- */

let sheetJob = 0; // bumped whenever the sheet gets new content, so late answers are dropped

const PEOPLE = [
  ['host', 'Moderation'],
  ['cast', 'Mit'],
  ['director', 'Regie']
];

function openDetail(key) {
  const l = registry.get(key);
  if (!l) return;
  const ch = channelById(key.split('|')[0]);
  const withExtras = FIXED_DAY ? true : !DEMO && !!l.pid;
  const desc = l.desc
    ? `<p class="s-desc">${esc(l.desc)}</p>`
    : FIXED_DAY
      ? '<p class="s-none">Das Bild ist ein Platzhalter. Echte Bilder und Beschreibungen gibt es nur in der Live-Version.</p>'
      : '';
  sheet.innerHTML = `<div class="grab" aria-hidden="true"></div>
    <div class="sheet-body">
      ${withExtras ? '<div class="s-img" aria-hidden="true"></div>' : ''}
      <p class="s-meta num">${esc(ch.name)}, ${esc(dayName(currentDayKey(l.start)))} ${hm(l.start)} bis ${hm(l.end)}</p>
      <h2 class="s-title" id="sheet-title" tabindex="-1">${esc(l.title)}</h2>
      ${l.sub ? `<p class="s-sub">${esc(l.sub)}</p>` : ''}
      ${desc}
    </div>`;
  const job = ++sheetJob;
  openDialog(sheet, 'sheet');
  $('#sheet-title', sheet).focus({ preventScroll: true });
  if (!withExtras) return;
  fetchExtras(l, ch.id).then(
    extras => job === sheetJob && sheet.open && showExtras(extras),
    () => job === sheetJob && showExtras(null)
  );
}

function showExtras(extras) {
  const box = $('.s-img', sheet);
  if (box && extras && extras.placeholder) {
    drawPlaceholder(box, $('#sheet-title', sheet).textContent);
  } else if (box && extras && extras.image) {
    const img = new Image();
    let fallback = false;
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => box.classList.add('ready');
    img.onerror = () => {
      if (fallback) return box.remove();
      fallback = true;
      img.src = extras.image; // the scaler failed: take the original
    };
    img.src = scaledImage(extras.image);
    if (img.complete) box.classList.add('ready', 'now'); // preloaded: no fade
    box.append(img);
  } else if (box) box.remove();

  const rows = extras
    ? PEOPLE.filter(([k]) => extras.people[k].length).map(
        ([k, label]) => `<div><dt>${label}</dt><dd>${extras.people[k].map(esc).join(', ')}</dd></div>`
      )
    : [];
  if (!rows.length) return;
  const html = `<dl class="s-people">${rows.join('')}</dl>`;
  const note = $('.s-none', sheet);
  if (note) note.insertAdjacentHTML('beforebegin', html);
  else $('.sheet-body', sheet).insertAdjacentHTML('beforeend', html);
}

/** Abstract stand-in picture for the embedded day (the viewer cannot load outside images). */
function drawPlaceholder(box, seed) {
  const W = 640;
  const H = 360;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0) % 1000) / 1000;
  const hue = Math.floor(rnd() * 360);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, `hsl(${hue} 45% 38%)`);
  bg.addColorStop(1, `hsl(${(hue + 50) % 360} 55% 18%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 4; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 90 + rnd() * 160;
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, `hsl(${(hue + 20 + i * 35) % 360} 75% 68% / 0.5)`);
    glow.addColorStop(1, `hsl(${(hue + 20 + i * 35) % 360} 75% 68% / 0)`);
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
  }
  box.append(c);
  box.classList.add('ready');
}

sheet.addEventListener('click', e => {
  const day = e.target.closest('[data-day]');
  if (day) {
    state.otherDay = day.dataset.day;
    $$('[data-day]', sheet).forEach(b => b.setAttribute('aria-pressed', String(b === day)));
    return;
  }
  if (e.target.closest('[data-act="show"]')) applyTimeChoice();
});

/* ---------- other time ---------- */

function openTimeChoice() {
  sheetJob++;
  const chosen = FIXED_DAY || state.otherDay || currentDayKey();
  const choices = FIXED_DAY ? [FIXED_DAY] : Array.from({ length: 7 }, (_, i) => shiftDay(currentDayKey(), i));
  sheet.innerHTML = `<div class="grab" aria-hidden="true"></div>
    <div class="sheet-body">
      <h2 class="s-head" id="sheet-title" tabindex="-1">Andere Zeit</h2>
      <div class="daychips" role="group" aria-label="Tag">${choices
        .map(d => `<button data-day="${d}" aria-pressed="${d === chosen}">${esc(dayName(d))}</button>`)
        .join('')}</div>
      <div class="timerow"><input id="ptime" type="time" step="300" value="${esc(state.otherTime)}" aria-label="Uhrzeit">
        <button class="btn primary" data-act="show">Anzeigen</button></div>
    </div>`;
  state.otherDay = chosen;
  openDialog(sheet, 'sheet');
  $('#sheet-title', sheet).focus({ preventScroll: true });
}

function applyTimeChoice() {
  const v = $('#ptime', sheet).value;
  if (/^\d{2}:\d{2}$/.test(v)) state.otherTime = v;
  state.mode = 'other';
  closeDialog(sheet, 'sheet');
  render();
}

/* ---------- channel picker ---------- */

let pickerFilter = '';
let pickerChanged = false;

async function openPicker() {
  const all = await getChannels().catch(() => null);
  if (!all) return toast('Senderliste nicht verfügbar. Prüfe die Verbindung.');
  pickerFilter = '';
  pickerChanged = false;
  picker.innerHTML = `<div class="grab" aria-hidden="true"></div>
    <div class="p-head"><h2 id="picker-title">Meine Sender</h2><button class="btn primary" data-act="close">Fertig</button></div>
    <label class="searchbox">${icon('search')}<input id="chfilter" type="search" placeholder="Sender suchen" autocomplete="off" aria-label="Sender suchen"></label>
    <ul class="chlist"></ul>
    <div class="p-foot"><button class="btn install" data-act="install">App installieren</button></div>`;
  drawPicker(all);
  openDialog(picker, 'picker');
  $('#chfilter', picker).addEventListener('input', e => {
    pickerFilter = e.target.value;
    drawPicker(all);
  });
}

function drawPicker(all) {
  const q = pickerFilter.trim().toLocaleLowerCase('de');
  const favs = getFavourites();
  const favIds = new Set(favs.map(c => c.id));
  const rank = new Map(favs.map((c, i) => [c.id, i]));
  const at = c => (rank.has(c.id) ? rank.get(c.id) : Infinity);
  // chosen channels first (in the order of the lanes), then the rest in channel-number order
  const list = all
    .filter(c => !q || c.name.toLocaleLowerCase('de').includes(q))
    .sort((a, b) => at(a) - at(b) || a.num - b.num); // chosen first, in the user's order
  $('.chlist', picker).innerHTML = list.length
    ? list
        .map(
          c => `<li class="chrow">${tile(c)}<span class="chname">${esc(c.name)}<small>${c.free ? 'Free-TV' : 'Pay-TV'}</small></span>
          <button class="switch" data-fav="${c.id}" aria-pressed="${favIds.has(c.id)}" aria-label="${esc(c.name)} anzeigen"></button></li>`
        )
        .join('')
    : `<li class="msg"><p>Kein Sender passt zu „${esc(pickerFilter)}“.</p></li>`;
}

picker.addEventListener('click', e => {
  const fav = e.target.closest('[data-fav]');
  if (fav) {
    fav.setAttribute('aria-pressed', String(toggleFavourite(fav.dataset.fav)));
    pickerChanged = true;
    return;
  }
  if (e.target.closest('[data-act="install"]') && installEvent) {
    installEvent.prompt();
    installEvent = null;
    document.body.classList.remove('can-install');
  }
});
picker.addEventListener('close', () => {
  if (pickerChanged) applyChannelChanges();
});

/**
 * After the picker: only channels that were added are fetched (their schedule for the loaded days,
 * then their pictures and people), removed ones simply go. The lanes keep their scroll position.
 */
async function applyChannelChanges() {
  if (extending) await extending.catch(() => {}); // a day being added would miss the new lanes
  const tl = $('.tl', view);
  const favs = getFavourites();
  if (!shown || !tl || !favs.length) return render({ reload: true });

  const was = shown;
  const had = new Set(was.favs.map(c => c.id));
  const added = favs.filter(c => !had.has(c.id)).map(c => c.id);
  if (added.length) {
    try {
      const res = await loadDays(added, was.days);
      if (shown !== was) return; // the view was rebuilt meanwhile, with the new channels
      added.forEach(id => was.lists.set(id, res.map.get(id) || []));
    } catch {
      return toast('Neue Sender konnten nicht geladen werden. Prüfe die Verbindung.');
    }
  }

  const keep = new Set(favs.map(c => c.id));
  for (const id of [...was.lists.keys()]) if (!keep.has(id)) was.lists.delete(id);
  was.favs = favs;
  relayout(tl);
  if (added.length) preloadShown();
}

/** Lanes drawn again for shown.favs (new set or order of channels), where the user was looking. */
function relayout(tl) {
  const left = tl.scrollLeft;
  const top = tl.scrollTop;
  build(tl);
  tl.scrollLeft = left;
  tl.scrollTop = top;
  renderAround(tl, true);
  updateCorner();
}

/* ---------- reordering channels ----------
 * Holding a row still for a moment lifts it; dragging moves it up or down while the other rows make
 * room, and letting go keeps the new order. Touch and mouse alike. Moving before the hold completes
 * scrolls as usual, and a tap still opens the show. */

const HOLD_MS = 450;
const HOLD_SLOP = 8; // px a finger may wander while holding
const EDGE_PX = 48; // near the top or bottom edge the lanes scroll along
let hold = null; // { id, x, y, cy, lane, timer }
let drag = null; // { id, tl, lane, lanes, from, to, h, y0, y, top0, frame }

function cancelHold() {
  if (hold) clearTimeout(hold.timer);
  hold = null;
}

view.addEventListener('pointerdown', e => {
  cancelHold();
  if (drag || !shown || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const lane = e.target.closest('.lane');
  if (!lane) return;
  hold = { id: e.pointerId, x: e.clientX, y: e.clientY, cy: e.clientY, lane, timer: setTimeout(startDrag, HOLD_MS) };
});
addEventListener('pointermove', e => {
  if (hold && e.pointerId === hold.id) {
    if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD_SLOP) cancelHold();
    else hold.cy = e.clientY;
  } else if (drag && e.pointerId === drag.id) drag.y = e.clientY;
});
const endPointer = e => {
  if (hold && e.pointerId === hold.id) cancelHold();
  if (drag && e.pointerId === drag.id) finishDrag(e.type === 'pointercancel');
};
addEventListener('pointerup', endPointer);
addEventListener('pointercancel', endPointer);
// while a row is held or dragged: no page scrolling, no long-press menu or text selection
view.addEventListener('touchmove', e => drag && e.cancelable && e.preventDefault(), { passive: false });
view.addEventListener('contextmenu', e => (hold || drag) && e.preventDefault());

function startDrag() {
  const { id, lane, cy } = hold;
  hold = null;
  const tl = $('.tl', view);
  if (!tl || !lane.isConnected) return;
  const lanes = $$('.lane', tl);
  const from = lanes.indexOf(lane);
  drag = { id, tl, lane, lanes, from, to: from, h: lane.offsetHeight, y0: cy, y: cy, top0: tl.scrollTop, frame: 0 };
  tl.classList.add('reordering');
  lane.classList.add('lifted');
  if (navigator.vibrate) navigator.vibrate(12);
  drag.frame = requestAnimationFrame(dragFrame);
}

function dragFrame() {
  if (!drag) return;
  const { tl, lane, lanes, from, h } = drag;
  // near the edges the lanes scroll along, faster the closer the finger gets
  const r = tl.getBoundingClientRect();
  const top = r.top + ($('.ruler', tl)?.offsetHeight ?? 0);
  if (drag.y < top + EDGE_PX) tl.scrollTop -= Math.ceil((top + EDGE_PX - drag.y) / 4);
  else if (drag.y > r.bottom - EDGE_PX) tl.scrollTop += Math.ceil((drag.y - r.bottom + EDGE_PX) / 4);

  const dy = drag.y - drag.y0 + (tl.scrollTop - drag.top0);
  lane.style.transform = `translateY(${dy}px)`;
  const to = Math.max(0, Math.min(lanes.length - 1, from + Math.round(dy / h)));
  if (to !== drag.to) {
    drag.to = to;
    lanes.forEach((l, i) => {
      if (l === lane) return;
      const shift = from < i && i <= to ? -h : to <= i && i < from ? h : 0;
      l.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }
  drag.frame = requestAnimationFrame(dragFrame);
}

function finishDrag(cancelled) {
  const d = drag;
  drag = null;
  cancelAnimationFrame(d.frame);
  d.tl.classList.remove('reordering');
  d.lane.classList.remove('lifted');
  d.lanes.forEach(l => (l.style.transform = ''));
  // the release must not also open the show under the finger
  const swallow = e => {
    e.stopPropagation();
    e.preventDefault();
  };
  addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', swallow, { capture: true }), 400);

  if (cancelled || d.to === d.from || !shown || $('.tl', view) !== d.tl) return;
  const ids = shown.favs.map(c => c.id);
  ids.splice(d.to, 0, ...ids.splice(d.from, 1));
  setChannelOrder(ids);
  shown.favs = getFavourites();
  relayout(d.tl);
}

/* ---------- logos ---------- */

// Colour logos made for light backgrounds (dark blue, black lettering) would vanish on the dark page.
// Such a logo is shown with its lightness flipped and its hues kept (.inv in styles.css). Whether a
// logo is dark is measured once, from its pixels, and kept on the device per logo address.
const DARK_LOGOS = 'flimmer.darkLogos.v1';
let darkLogos = null;
const toLinear = Array.from({ length: 256 }, (_, v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));

function isDarkLogo(img) {
  darkLogos ||= prefs.get(DARK_LOGOS, {});
  const key = img.currentSrc || img.src;
  if (key in darkLogos) return darkLogos[key];
  let dark = false;
  try {
    const w = Math.min(img.naturalWidth, 150);
    const h = Math.max(1, Math.round((img.naturalHeight / img.naturalWidth) * w));
    const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    let solid = 0;
    let low = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue; // transparent: the page shows through
      solid++;
      const lum = 0.2126 * toLinear[d[i]] + 0.7152 * toLinear[d[i + 1]] + 0.0722 * toLinear[d[i + 2]];
      if (lum < 0.12) low++; // under 3:1 contrast against the page background
    }
    dark = solid > 0 && low / solid > 0.5;
  } catch {
    return false; // pixels not readable: show the logo as it is, try again next time
  }
  darkLogos[key] = dark;
  prefs.set(DARK_LOGOS, darkLogos);
  return dark;
}

document.addEventListener(
  'load',
  e => {
    const t = e.target;
    if (t.tagName !== 'IMG' || !t.closest('.tile') || t.naturalWidth <= 1) return;
    if (isDarkLogo(t)) t.classList.add('inv');
    t.closest('.tile').classList.add('ok');
  },
  true
);
document.addEventListener(
  'error',
  e => {
    const t = e.target;
    if (t.tagName === 'IMG' && t.closest('.tile')) t.remove();
  },
  true
);

/* ---------- app lifecycle ---------- */

let installEvent = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvent = e;
  document.body.classList.add('can-install');
});
addEventListener('appinstalled', () => document.body.classList.remove('can-install'));
addEventListener('offline', () => toast('Offline. Gespeicherte Programmdaten werden angezeigt.'));
addEventListener('online', () => toast('Wieder online.'));

// Coming back after a while: back to "Jetzt" with fresh data.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 10 * 60_000 && !sheet.open && !picker.open) {
    state.mode = 'now';
    render({ reload: true });
  }
});

// Arrow keys scroll the lanes by half an hour.
document.addEventListener('keydown', e => {
  if (sheet.open || picker.open || e.target.closest('input')) return;
  const tl = $('.tl', view);
  if (!tl || !shown || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault();
  tl.scrollBy({ left: (e.key === 'ArrowLeft' ? -30 : 30) * shown.ppm, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
});

if (!IN_ARTIFACT && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  try {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  } catch {
    /* not allowed here */
  }
}

pruneCache().catch(() => {});
view.classList.add('fill');
render();
})();
