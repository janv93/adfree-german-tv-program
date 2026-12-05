(() => {
'use strict';

// Data access for the public MagentaTV schedule feed (thePlatform / Comcast MPX).
// The feed sends `Access-Control-Allow-Origin: *`, so the browser can call it directly.

const FEED = 'https://feed.entertainment.tv.theplatform.eu/f/mdeprod/mdeprod-';
const LOCATION_ID =
  'http://data.entertainment.tv.theplatform.eu/entertainment/data/Location/245991976396';

// The feed rejects requests above 2000 "channel-hours" (channels x hours in the window).
const MAX_CHANNEL_HOURS = 2000;
const MAX_IDS_PER_REQUEST = 60;
const CHANNEL_PAGE = 100;

const CHANNEL_FIELDS = [
  'id',
  'title',
  'dt$displayChannelNumber',
  'dt$isRadio',
  'dt$isAdult',
  'stations.title',
  'stations.isHd',
  'stations.dt$genres',
  'stations.thumbnails'
].join(',');

const LISTING_FIELDS = [
  'id',
  'listings.startTime',
  'listings.endTime',
  'listings.dt$programInfo',
  'listings.program.id',
  'listings.program.title',
  'listings.program.secondaryTitle',
  'listings.program.description',
  'listings.program.programType',
  'listings.program.tags',
  'listings.program.year',
  'listings.program.tvSeasonNumber',
  'listings.program.tvSeasonEpisodeNumber',
  'listings.program.dt$countries',
  'listings.program.ratings'
].join(',');

// Demo mode: generated sample data instead of the feed (used inside Claude's artifact
// viewer, which blocks requests to other sites, or when the URL has ?demo).
const DEMO =
  globalThis.FLIMMER_DEMO === true || new URLSearchParams(globalThis.location ? location.search : '').has('demo');
// Loaded on first use as a plain script, which registers itself as Flimmer.demo.
// (Plain scripts instead of ES modules, so the app also runs when index.html is opened from disk.)
const SCRIPT_BASE = document.currentScript ? document.currentScript.src : location.href;
let demoJob = null;
const demo = () =>
  (demoJob ||= new Promise((resolve, reject) => {
    const file = typeof globalThis.FLIMMER_SNAPSHOT === 'string' ? 'snapshot.js' : 'demo.js';
    const s = document.createElement('script');
    s.src = new URL(file, SCRIPT_BASE).href;
    s.onload = () => (globalThis.Flimmer.demo ? resolve(globalThis.Flimmer.demo) : reject(new Error(`${file} did not load`)));
    s.onerror = () => {
      demoJob = null;
      reject(new Error(`${file} could not be loaded`));
    };
    document.head.append(s);
  }));

const lastNumber = uri => (String(uri || '').match(/(\d+)(?!.*\d)/) || [])[1] || null;

async function getJSON(url, signal) {
  let res;
  try {
    res = await fetch(url, { signal, mode: 'cors', credentials: 'omit' });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Keine Verbindung zum Programmdienst.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok || !data || data.isException) {
    throw new Error((data && data.description) || `HTTP ${res.status}`);
  }
  return data;
}

function channelPageUrl(start, count) {
  const u = new URL(FEED + 'channel-stations-main');
  u.searchParams.set('lang', 'short-de');
  u.searchParams.set('sort', 'dt$displayChannelNumber');
  u.searchParams.set('range', `${start}-${start + count - 1}`);
  u.searchParams.set('count', 'true');
  u.searchParams.set('fields', CHANNEL_FIELDS);
  return u;
}

async function fetchChannels(signal) {
  if (DEMO) return (await demo()).demoChannels();
  const first = await getJSON(channelPageUrl(1, CHANNEL_PAGE), signal);
  const entries = [...(first.entries || [])];
  const total = Number(first.totalResults) || entries.length;
  const starts = [];
  for (let s = 1 + CHANNEL_PAGE; s <= Math.min(total, 3000); s += CHANNEL_PAGE) starts.push(s);
  const pages = await Promise.all(starts.map(s => getJSON(channelPageUrl(s, CHANNEL_PAGE), signal)));
  pages.forEach(p => entries.push(...(p.entries || [])));
  return normalizeChannels(entries);
}

const GENERIC_GROUPS = new Set(['Free TV', 'HD-Sender', 'Pay TV', 'Abo | Pay TV', 'UHD-Sender']);

function normalizeChannels(entries) {
  const byName = new Map();
  for (const e of entries) {
    if (!e || e['dt$isRadio'] || e['dt$isAdult']) continue;
    const station = Object.values(e.stations || {})[0];
    const id = lastNumber(e.id);
    if (!station || !id) continue;

    const raw = station.title || String(e.title || '').replace(/\s*-\s*Main$/i, '');
    const name = raw.replace(/\s+(U?HD|SD)$/i, '').trim();
    if (!name) continue;

    const thumbs = station.thumbnails || {};
    const genres = station['dt$genres'] || [];
    const channel = {
      id,
      name,
      num: Number(e['dt$displayChannelNumber']) || 9999,
      hd: !!station.isHd,
      free: genres.includes('Free TV'),
      group: genres.find(g => !GENERIC_GROUPS.has(g)) || '',
      // colour logo for light backgrounds, the plain one (made for MagentaTV's dark UI) for dark mode
      logo: (thumbs.stationLogoColored || thumbs.stationLogo || {}).url || null,
      logoDark: (thumbs.stationLogo || thumbs.stationLogoColored || {}).url || null
    };

    // Telekom lists most channels twice (SD + HD). Keep one, prefer HD.
    const key = name.toLowerCase();
    const prev = byName.get(key);
    if (!prev || (channel.hd && !prev.hd) || (channel.hd === prev.hd && channel.num < prev.num)) {
      byName.set(key, channel);
    }
  }
  return [...byName.values()].sort((a, b) => a.num - b.num || a.name.localeCompare(b.name, 'de'));
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function pool(items, limit, worker) {
  const queue = [...items];
  const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await worker(queue.shift());
  });
  await Promise.all(runners);
}

function scheduleUrl(ids, from, to) {
  const u = new URL(FEED + 'all-channel-schedules');
  u.searchParams.set('byId', ids.join('|'));
  u.searchParams.set('byListingTime', `${new Date(from).toISOString()}~${new Date(to).toISOString()}`);
  u.searchParams.set('byLocationId', LOCATION_ID);
  u.searchParams.set('range', `1-${ids.length}`);
  u.searchParams.set('fields', LISTING_FIELDS);
  return u;
}

/** Returns Map<channelId, listing[]> for the window [from, to) in epoch ms. */
async function fetchSchedules(ids, from, to, signal) {
  if (DEMO) return (await demo()).demoSchedules(ids, from, to);
  const hours = Math.ceil((to - from) / 3_600_000) + 1; // the feed rounds to full hours
  const perRequest = Math.max(1, Math.min(MAX_IDS_PER_REQUEST, Math.floor(MAX_CHANNEL_HOURS / hours)));
  const result = new Map();

  await pool(chunk(ids, perRequest), 4, async part => {
    const data = await getJSON(scheduleUrl(part, from, to), signal);
    for (const entry of data.entries || []) {
      const id = lastNumber(entry.id);
      const listings = (entry.listings || []).map(parseListing).filter(Boolean);
      listings.sort((a, b) => a.start - b.start);
      result.set(id, listings);
    }
    part.forEach(id => result.has(id) || result.set(id, []));
  });

  return result;
}

function parseProgramInfo(value) {
  if (!value || typeof value !== 'string') return {};
  try {
    return JSON.parse(value.replaceAll("'", '"'));
  } catch {
    return {};
  }
}

function parseListing(l) {
  const p = (l && l.program) || {};
  if (!p.title || l.startTime == null || l.endTime == null) return null;

  const tags = Array.isArray(p.tags) ? p.tags : [];
  const category = (tags.find(t => t.scheme === 'category') || {}).title || '';
  const [code, ...rest] = category.split('-');
  const genres = [
    ...new Set(
      tags
        .filter(t => (t.scheme === 'genre-primary' || t.scheme === 'genre-secondary') && t.title)
        .map(t => t.title)
    )
  ];
  const info = parseProgramInfo(l['dt$programInfo']);
  const rating = (Array.isArray(p.ratings) ? p.ratings : []).find(r => r && r.rating && r.rating !== 'UNKNOWN');
  const sub = p.secondaryTitle && p.secondaryTitle !== p.title ? p.secondaryTitle : '';

  return {
    start: Number(l.startTime),
    end: Number(l.endTime),
    pid: lastNumber(p.id),
    title: p.title,
    sub,
    desc: p.description || '',
    type: p.programType || '',
    catCode: Number(code) || 0,
    cat: rest.join('-'),
    genres,
    year: p.year || null,
    country: String(p['dt$countries'] || '').toUpperCase(),
    season: p.tvSeasonNumber ?? info.tvSeasonNumber ?? null,
    episode: p.tvSeasonEpisodeNumber ?? info.tvSeasonEpisodeNumber ?? info.seriesEpisodeNumber ?? null,
    rating: rating ? rating.rating : null,
    tip: (tags.find(t => t.scheme === 'highlightCategory') || {}).title || null
  };
}

/* ---------- picture and people (fetched when a show is opened) ---------- */

// The schedule feed does not allow credits or thumbnails; the programme feed does.
const PROGRAM_FIELDS = 'id,thumbnails,credits.personName,credits.creditType';
// Landscape pictures without a title burnt in come first.
const IMAGE_KINDS = ['posterWideNoTitle', 'HighResLandscapeProductionStill', 'mainWide', 'HighResLandscape'];
const ROLES = { AD6: 'host', HOST: 'host', PRESENTER: 'host', ACTOR: 'cast', DIRECTOR: 'director' };
const extrasCache = new Map();

function parseExtras(entry) {
  const thumbs = Object.entries((entry && entry.thumbnails) || {});
  let image = null;
  for (const kind of IMAGE_KINDS) {
    const hit = thumbs.find(([k, t]) => k.split('-')[0] === kind && t && t.url);
    if (hit) {
      image = hit[1].url.replace(/^http:/, 'https:');
      break;
    }
  }
  const people = { host: [], cast: [], director: [] };
  for (const c of (entry && entry.credits) || []) {
    const role = ROLES[String(c.creditType || '').toUpperCase()];
    const name = String(c.personName || '').trim();
    if (role && name && !people[role].includes(name)) people[role].push(name);
  }
  return { image, people };
}

/** Picture and people for one listing, or null when there are none. */
async function fetchExtras(l, chId, signal) {
  if (DEMO) {
    const m = await demo();
    return m.demoExtras ? m.demoExtras(chId, l.start) : null;
  }
  const pid = l.pid;
  if (!pid) return null;
  if (!extrasCache.has(pid)) {
    const u = new URL(FEED + 'all-programs');
    u.searchParams.set('byId', pid);
    u.searchParams.set('range', '1-1');
    u.searchParams.set('fields', PROGRAM_FIELDS);
    const job = getJSON(u, signal)
      .then(data => parseExtras((data.entries || [])[0]))
      .catch(err => {
        extrasCache.delete(pid);
        throw err;
      });
    extrasCache.set(pid, job);
  }
  return extrasCache.get(pid);
}

const EXTRAS_BATCH = 100; // the programme feed answers up to 100 ids in one request

/** Pictures and people for many programmes at once: { pid: extras }. Batches that fail are left out. */
async function fetchExtrasMany(pids, signal) {
  const out = {};
  if (DEMO) return out;
  await pool(chunk(pids, EXTRAS_BATCH), 3, async part => {
    const u = new URL(FEED + 'all-programs');
    u.searchParams.set('byId', part.join('|'));
    u.searchParams.set('range', `1-${part.length}`);
    u.searchParams.set('fields', PROGRAM_FIELDS);
    let data;
    try {
      data = await getJSON(u, signal);
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      return; // try these again next time
    }
    const byId = new Map((data.entries || []).map(e => [lastNumber(e.id), e]));
    for (const pid of part) out[pid] = parseExtras(byId.get(pid));
  });
  primeExtras(out);
  return out;
}

/** Extras known already (fetched in a batch or kept on the device): fetchExtras answers them at once. */
function primeExtras(map) {
  for (const [pid, extras] of Object.entries(map)) if (!extrasCache.has(pid)) extrasCache.set(pid, Promise.resolve(extras));
}

/** A smaller copy from Telekom's image scaler; the original is the fallback. */
// JPEG for pictures: the scaler's WebP is near-lossless, 3-5x larger and several times slower to produce.
// 640x360 (about 38 KB): every picture of the day is preloaded, so they are kept small.
const scaledImage = (url, w = 640, h = 360, out = 'jpg') =>
  `https://ngiss.t-online.de/iss?client=ftp22&out=${out}&ar=keep&x=${w}&y=${h}&src=${encodeURIComponent(url)}`;

/** Channel logos also go through the scaler: the logo host itself refuses many connections, and the copies are tiny.
 *  WebP, because logos need transparency. */
const logoImage = url => (url ? scaledImage(url, 150, 90, 'webp') : null);

Object.assign((globalThis.Flimmer ||= {}), {
  api: { DEMO, lastNumber, fetchChannels, normalizeChannels, scheduleUrl, fetchSchedules, parseListing, parseExtras, fetchExtras, fetchExtrasMany, primeExtras, scaledImage, logoImage }
});
})();
