(() => {
'use strict';

// Local state: channel list, favourites and a day-by-day schedule cache.
// Everything lives in the browser (localStorage + Cache API), so the app works offline.

const { fetchChannels, fetchSchedules, fetchExtrasMany, primeExtras, DEMO } = Flimmer.api;

// Demo data lives under its own keys so it never mixes with real programme data.
const NS = DEMO ? 'flimmer.demo.' : 'flimmer.';
const LS_CHANNELS = NS + 'channels.v2';
const LS_FAVS = NS + 'favs.v1';
const LS_ORDER = NS + 'order.v1'; // channel ids in the order the user arranged them
const DATA_CACHE = DEMO ? 'flimmer-demo-v1' : 'flimmer-data-v2';
const CHANNEL_TTL = 3 * 24 * 3600_000;
const DAY_START_HOUR = 5; // a TV day runs 05:00 to 05:00, like printed guides

const DAYS_BACK = 1;
const DAYS_AHEAD = 13;

/* ---------- TV days ---------- */

const pad = n => String(n).padStart(2, '0');
const dayKeyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function currentDayKey(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < DAY_START_HOUR) d.setDate(d.getDate() - 1);
  return dayKeyOf(d);
}

function dayWindow(key) {
  const [y, m, d] = key.split('-').map(Number);
  return {
    from: new Date(y, m - 1, d, DAY_START_HOUR).getTime(),
    to: new Date(y, m - 1, d + 1, DAY_START_HOUR).getTime()
  };
}

function shiftDay(key, delta) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKeyOf(new Date(y, m - 1, d + delta));
}

function dayRange() {
  const today = currentDayKey();
  const out = [];
  for (let i = -DAYS_BACK; i <= DAYS_AHEAD; i++) out.push(shiftDay(today, i));
  return out;
}

/* ---------- channels & favourites ---------- */

let channels = null;
let channelsAt = 0;
let refreshing = null;

function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key));
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: keep working in memory */
  }
}

async function getChannels({ force = false } = {}) {
  if (!channels) {
    const saved = readJSON(LS_CHANNELS, null);
    if (saved && Array.isArray(saved.list)) {
      channels = saved.list;
      channelsAt = saved.at || 0;
    }
  }
  const stale = !channels || force || Date.now() - channelsAt > CHANNEL_TTL;
  if (stale) {
    const refresh = (refreshing ||= fetchChannels()
      .then(list => {
        channels = list;
        channelsAt = Date.now();
        writeJSON(LS_CHANNELS, { at: channelsAt, list });
      })
      .finally(() => (refreshing = null)));
    if (!channels || force) await refresh; // nothing cached yet (or asked to): wait for it
    else refresh.catch(() => {}); // otherwise refresh quietly in the background
  }
  ensureDefaultFavourites();
  return channels;
}


const channelById = id => (channels || []).find(c => c.id === id) || null;

const DEFAULT_EXTRA = /^(arte|one|tagesschau24|sixx|dmax|prosieben maxx|nitro|kabel eins doku|zdfinfo|ard alpha)$/i;

function ensureDefaultFavourites() {
  if (readJSON(LS_FAVS, null) !== null || !channels) return;
  const favs = channels.filter(c => c.free && (c.num <= 18 || DEFAULT_EXTRA.test(c.name))).map(c => c.id);
  writeJSON(LS_FAVS, favs);
}

/** Chosen channels: in the order the user arranged them, others (never moved, or added since) after
 *  them in channel-number order. */
function getFavourites() {
  const ids = new Set(readJSON(LS_FAVS, []));
  const rank = new Map(readJSON(LS_ORDER, []).map((id, i) => [id, i]));
  const at = c => (rank.has(c.id) ? rank.get(c.id) : Infinity);
  return (channels || []).filter(c => ids.has(c.id)).sort((a, b) => at(a) - at(b) || 0); // stable: ties keep channel order
}

/** Keeps the order of the channels as the user arranged them. */
function setChannelOrder(ids) {
  writeJSON(LS_ORDER, ids);
}

const prefs = { get: readJSON, set: writeJSON };

const isFavourite = id => readJSON(LS_FAVS, []).includes(id);

function toggleFavourite(id) {
  const favs = readJSON(LS_FAVS, []);
  const next = favs.includes(id) ? favs.filter(f => f !== id) : [...favs, id];
  writeJSON(LS_FAVS, next);
  return next.includes(id);
}

/* ---------- schedule cache ---------- */

const memory = new Map(); // `${day}|${id}` -> { at, listings }
const cacheKey = (day, id) => new URL(`data/${day}/${id}.json`, location.href).href;

async function openCache() {
  if (DEMO) return null; // generated on the fly, nothing to keep
  if (location.protocol === 'file:') return null; // opened from disk: the Cache API refuses file:// URLs
  try {
    return 'caches' in self ? await caches.open(DATA_CACHE) : null;
  } catch {
    return null;
  }
}

function maxAge(day) {
  const today = currentDayKey();
  if (day < today) return Infinity;
  if (day === today) return 2 * 3600_000;
  return 12 * 3600_000;
}

/**
 * Listings for `ids` on TV day `day`.
 * Returns { map: Map<id, listing[]>, offline: boolean, at: oldest fetch time }.
 */
async function getDay(ids, day, { signal } = {}) {
  const cache = await openCache();
  const fresh = new Map();
  const stale = new Map();
  const age = maxAge(day);

  await Promise.all(
    ids.map(async id => {
      const k = `${day}|${id}`;
      let hit = memory.get(k);
      if (!hit && cache) {
        const res = await cache.match(cacheKey(day, id));
        if (res) {
          try {
            hit = await res.json();
            memory.set(k, hit);
          } catch {
            /* corrupt entry */
          }
        }
      }
      if (hit && Date.now() - hit.at < age) fresh.set(id, hit);
      else if (hit) stale.set(id, hit);
    })
  );

  const missing = ids.filter(id => !fresh.has(id));
  let offline = false;

  if (missing.length) {
    const { from, to } = dayWindow(day);
    try {
      const got = await fetchSchedules(missing, from, to, signal);
      const at = Date.now();
      await Promise.all(
        missing.map(async id => {
          const entry = { at, listings: got.get(id) || [] };
          memory.set(`${day}|${id}`, entry);
          fresh.set(id, entry);
          if (cache) {
            await cache.put(
              cacheKey(day, id),
              new Response(JSON.stringify(entry), { headers: { 'Content-Type': 'application/json' } })
            );
          }
        })
      );
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      if (!missing.every(id => stale.has(id))) throw err;
      offline = true;
      missing.forEach(id => fresh.set(id, stale.get(id)));
    }
  }

  const { from, to } = dayWindow(day);
  const map = new Map();
  let oldest = Date.now();
  for (const id of ids) {
    const entry = fresh.get(id);
    if (!entry) continue;
    oldest = Math.min(oldest, entry.at);
    map.set(
      id,
      entry.listings.filter(l => l.end > from && l.start < to)
    );
  }
  return { map, offline, at: oldest };
}

/* ---------- pictures and people per day ---------- */

const extrasMemory = new Map(); // day -> { pid: extras }

/**
 * Pictures and people for the programmes `pids` of TV day `day`, kept on the device next to the
 * schedule (data/<day>/extras.json, so pruneCache drops it with the day). Only missing ones are fetched.
 */
async function getDayExtras(day, pids, { signal } = {}) {
  const cache = await openCache();
  const key = new URL(`data/${day}/extras.json`, location.href).href;
  let saved = extrasMemory.get(day);
  if (!saved && cache) {
    const res = await cache.match(key);
    if (res) {
      try {
        saved = await res.json();
      } catch {
        /* corrupt entry */
      }
    }
  }
  saved ||= {};
  extrasMemory.set(day, saved);
  primeExtras(saved);

  const missing = [...new Set(pids)].filter(p => !(p in saved));
  if (missing.length) {
    Object.assign(saved, await fetchExtrasMany(missing, signal));
    if (cache) {
      await cache
        .put(key, new Response(JSON.stringify(saved), { headers: { 'Content-Type': 'application/json' } }))
        .catch(() => {});
    }
  }
  return saved;
}

/** Drop cached days older than yesterday. */
async function pruneCache() {
  // v1 entries lack the programme id that pictures and people need
  if (!DEMO && 'caches' in self) caches.delete('flimmer-data-v1').catch(() => {});
  const cache = await openCache();
  if (!cache) return;
  const keep = shiftDay(currentDayKey(), -DAYS_BACK);
  const keys = await cache.keys();
  await Promise.all(
    keys.map(req => {
      const m = req.url.match(/data\/(\d{4}-\d{2}-\d{2})\//);
      return m && m[1] < keep ? cache.delete(req) : null;
    })
  );
  for (const k of memory.keys()) if (k.split('|')[0] < keep) memory.delete(k);
  for (const k of extrasMemory.keys()) if (k < keep) extrasMemory.delete(k);
}

Object.assign((globalThis.Flimmer ||= {}), {
  store: { DAYS_BACK, DAYS_AHEAD, dayKeyOf, currentDayKey, dayWindow, shiftDay, dayRange, getChannels, channelById, getFavourites, setChannelOrder, prefs, isFavourite, toggleFavourite, getDay, getDayExtras, pruneCache }
});
})();
