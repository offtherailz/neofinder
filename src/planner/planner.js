/**
 * Observing-night planner: a priority dispatch scheduler.
 * See docs/PIANIFICAZIONE.md for the reasoning behind every factor.
 *
 * Pure functions: no React, no fetch, no storage.
 */

const DEG = Math.PI / 180;

/**
 * "Da quando il cielo è buio" (MPC ephemeris "sun" parameter) -> Sun altitude
 * below which the sky counts as dark, for alerts and the night plan.
 * "x" (no limit) only makes sense for ephemerides: use nautical twilight.
 */
export const SUN_LIMIT = { x: -12, s: -0.833, c: -6, n: -12, a: -18 };
export const sunLimitFor = (sun) => SUN_LIMIT[sun] ?? -12;
const MIN = 60000;

export const DEFAULT_PLANNER_OPTIONS = {
  stepMin: 10,              // time grid, same as MPC ephemerides
  minAltitude: 20,          // degrees
  sunAltitude: -12,         // night starts when the Sun is below this (nautical)
  limitingMag: 20,          // V reached with refExposureSec of total integration
  refExposureSec: 300,
  maxSingleExposureSec: 120,
  maxOffsetArcsec: 10,      // allowed motion during one exposure
  minFrames: 3,
  readoutSec: 3,
  overheadSec: 60,          // settle, plate solve, focus check
  slewDegPerSec: 3,
  maxBlockMin: 25,
  revisitGapMin: 45,
  visitValue: [1, 0.6, 0.2],
  noteFactor: { B: 0.4, S: 0.7, PCCP: 1 },
};

// ── astronomy helpers (low precision, enough for planning) ──────────────

const julianDay = (date) => date.getTime() / 86400000 + 2440587.5;

function localSiderealDeg(date, lonDeg) {
  const d = julianDay(date) - 2451545.0;
  return (((280.46061837 + 360.98564736629 * d + lonDeg) % 360) + 360) % 360;
}

/** Altitude in degrees of an equatorial position. */
export function altitudeDeg(raDeg, decDeg, latDeg, lonDeg, date) {
  const ha = (localSiderealDeg(date, lonDeg) - raDeg) * DEG;
  const lat = latDeg * DEG;
  const dec = decDeg * DEG;
  const sinAlt = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;
}

/** Sun RA/Dec in degrees, about 0.01° precision (Astronomical Almanac formula). */
export function sunRaDec(date) {
  const n = julianDay(date) - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / DEG;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda)) / DEG;
  return { ra: (ra + 360) % 360, dec };
}

export function sunAltitudeDeg(latDeg, lonDeg, date) {
  const { ra, dec } = sunRaDec(date);
  return altitudeDeg(ra, dec, latDeg, lonDeg, date);
}

/** Angular distance in degrees. */
export function separationDeg(ra1, dec1, ra2, dec2) {
  const a = Math.sin(((dec2 - dec1) * DEG) / 2) ** 2
    + Math.cos(dec1 * DEG) * Math.cos(dec2 * DEG) * Math.sin(((ra2 - ra1) * DEG) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(a)))) / DEG;
}

/**
 * The dark interval around `date`: from when the Sun goes below sunAltitude
 * to when it comes back. Scanned at 5-minute steps within ±18 hours of the
 * first dark moment, then each edge is refined by bisection to a few seconds.
 * Returns null when the Sun never gets that low (e.g. summer at high latitude).
 */
export function nightWindow(latDeg, lonDeg, date, sunAltitude = -12) {
  const step = 5 * MIN;
  const dark = (t) => sunAltitudeDeg(latDeg, lonDeg, new Date(t)) < sunAltitude;
  let t = date.getTime();
  if (!dark(t)) {
    // daytime: look for the coming night
    const limit = t + 18 * 3600000;
    while (t < limit && !dark(t)) t += step;
    if (!dark(t)) return null;
  }
  // bounds relative to the dark moment found, not to `date`: asked in the
  // morning, the coming night must not be cut short
  const found = t;
  let start = t;
  while (start - step > found - 18 * 3600000 && dark(start - step)) start -= step;
  let end = t;
  while (end + step < found + 18 * 3600000 && dark(end + step)) end += step;

  // the edge lies between a light and a dark sample: bisect it
  const refine = (lightT, darkT) => {
    let a = lightT;
    let b = darkT;
    while (Math.abs(b - a) > 5000) {
      const m = (a + b) / 2;
      if (dark(m)) b = m; else a = m;
    }
    return b;
  };
  return {
    start: new Date(Math.round(refine(start - step, start))),
    end: new Date(Math.round(refine(end + step, end))),
  };
}

/** Sunset, civil, nautical and astronomical darkness for the coming night. */
export const TWILIGHTS = [
  { key: 's', label: 'Tramonto', altitude: -0.833 },
  { key: 'c', label: 'Crepuscolo civile', altitude: -6 },
  { key: 'n', label: 'Crepuscolo nautico', altitude: -12 },
  { key: 'a', label: 'Crepuscolo astronomico', altitude: -18 },
];

export function twilightTimes(latDeg, lonDeg, date = new Date()) {
  const out = {};
  for (const tw of TWILIGHTS) out[tw.key] = nightWindow(latDeg, lonDeg, date, tw.altitude);
  return out;
}

// ── per-object model ─────────────────────────────────────────────────────

/**
 * Position, motion and V at a time. A target may carry an `ephem` array of
 * { t (ms), ra, dec, motion ("/min), v }; otherwise its NEOCP position is
 * used as fixed.
 */
export function stateAt(target, tMs) {
  const eph = target.ephem;
  if (Array.isArray(eph) && eph.length) {
    let best = eph[0];
    for (const e of eph) if (Math.abs(e.t - tMs) < Math.abs(best.t - tMs)) best = e;
    return { ra: best.ra, dec: best.dec, motion: best.motion ?? target.motion, v: best.v ?? target.v };
  }
  return { ra: target.ra, dec: target.dec, motion: target.motion, v: target.v };
}

/** How long one visit takes, or why it is not possible. */
export function blockFor(target, state, o) {
  const v = Number(state.v);
  if (!Number.isFinite(v)) return { ok: false, reason: 'magnitudine sconosciuta' };
  if (v > o.limitingMag + 2.5) return { ok: false, reason: 'troppo debole' };
  const motionArcsecPerSec = Number.isFinite(state.motion) && state.motion > 0 ? state.motion / 60 : 0;
  const single = Math.min(
    o.maxSingleExposureSec,
    motionArcsecPerSec > 0 ? o.maxOffsetArcsec / motionArcsecPerSec : o.maxSingleExposureSec
  );
  if (single < 2) return { ok: false, reason: 'troppo veloce per le pose' };
  const needed = o.refExposureSec * 10 ** (0.8 * (v - o.limitingMag));
  const frames = Math.max(o.minFrames, Math.ceil(needed / single));
  const seconds = o.overheadSec + frames * (single + o.readoutSec);
  if (seconds > o.maxBlockMin * 60) {
    return { ok: false, reason: motionArcsecPerSec > 0 ? 'troppo debole per il moto che ha' : 'troppo debole' };
  }
  return { ok: true, frames, exposureSec: Math.round(single), seconds: Math.round(seconds) };
}

/** Value that does not depend on time (see docs). */
export function baseValue(target, o) {
  const score = Number(target.score);
  if (!Number.isFinite(score)) return 0;
  const nobs = Number(target.nobs);
  const nobsFactor = Number.isFinite(nobs) ? Math.max(1, 1 + (0.5 * (6 - nobs)) / 5) : 1;
  const d = Number(target.notSeenDays);
  let ageFactor = 1;
  if (Number.isFinite(d)) ageFactor = d <= 2 ? 1 + 0.25 * d : Math.max(0.3, 1.5 - 0.4 * (d - 2));
  const noteFactor = o.noteFactor[target.note] ?? 1;
  return (score / 100) * nobsFactor * ageFactor * noteFactor;
}

// ── planner ─────────────────────────────────────────────────────────────

/**
 * @param {object} args
 * @param {Array}  args.targets   [{ desig, ra, dec, v, motion, score, nobs, notSeenDays, note, ephem? }]
 * @param {object} args.site      { latitude, longitude }
 * @param {Date}   args.start     plan from here (defaults to now or the start of the night)
 * @param {Date}   args.end       optional; defaults to the end of the night
 * @param {object} args.options   overrides of DEFAULT_PLANNER_OPTIONS
 * @param {Array}  args.done      blocks already observed tonight: [{ desig, end }]
 * @returns {{ blocks, excluded, night }}
 */
export function planNight({ targets, site, start = new Date(), end, options = {}, done = [] }) {
  const o = { ...DEFAULT_PLANNER_OPTIONS, ...options };
  const night = nightWindow(site.latitude, site.longitude, start, o.sunAltitude);
  if (!night) return { blocks: [], excluded: targets.map((t) => ({ desig: t.desig, reason: 'nessuna notte buia' })), night: null };
  const t0 = Math.max(start.getTime(), night.start.getTime());
  const t1 = Math.min(end ? end.getTime() : Infinity, night.end.getTime());
  const step = o.stepMin * MIN;

  const observable = (target, t) => {
    const s = stateAt(target, t);
    return altitudeDeg(s.ra, s.dec, site.latitude, site.longitude, new Date(t)) >= o.minAltitude
      && sunAltitudeDeg(site.latitude, site.longitude, new Date(t)) < o.sunAltitude;
  };

  // Steps 1-2: windows on the grid and feasibility
  const info = new Map();
  const excluded = [];
  for (const target of targets) {
    const slots = [];
    for (let t = t0; t < t1; t += step) slots.push(observable(target, t));
    if (!slots.some(Boolean)) {
      excluded.push({ desig: target.desig, reason: 'mai sopra l\'altezza minima stanotte' });
      continue;
    }
    const firstUp = t0 + slots.indexOf(true) * step;
    const probe = blockFor(target, stateAt(target, firstUp), o);
    if (!probe.ok) {
      excluded.push({ desig: target.desig, reason: probe.reason });
      continue;
    }
    const visits = done.filter((b) => b.desig === target.desig);
    info.set(target.desig, {
      target,
      slots,
      value: baseValue(target, o),
      visits: visits.length,
      nextAllowed: visits.length ? Math.max(...visits.map((b) => new Date(b.end).getTime())) + o.revisitGapMin * MIN : -Infinity,
    });
  }

  const slotIndex = (t) => Math.floor((t - t0) / step);
  const upAt = (entry, t) => {
    const i = slotIndex(t);
    return i >= 0 && i < entry.slots.length && entry.slots[i];
  };
  /** End of the observable run that contains t. */
  const windowEnd = (entry, t) => {
    let i = slotIndex(t);
    while (i < entry.slots.length && entry.slots[i]) i += 1;
    return Math.min(t0 + i * step, t1);
  };

  // Steps 3-4: dispatch
  const blocks = [];
  let t = t0;
  let pointing = null;
  let guard = 0;
  while (t < t1 && guard++ < 1000) {
    let best = null;
    for (const entry of info.values()) {
      const visitValue = o.visitValue[entry.visits] ?? 0;
      if (visitValue <= 0 || t < entry.nextAllowed || !upAt(entry, t)) continue;
      const s = stateAt(entry.target, t);
      const block = blockFor(entry.target, s, o);
      if (!block.ok) continue;
      const slewSec = pointing ? separationDeg(pointing.ra, pointing.dec, s.ra, s.dec) / o.slewDegPerSec : 0;
      const finish = t + (slewSec + block.seconds) * 1000;
      const winEnd = windowEnd(entry, t);
      if (finish > winEnd) continue;
      const alt = altitudeDeg(s.ra, s.dec, site.latitude, site.longitude, new Date(t));
      const remainingMin = (winEnd - t) / MIN;
      const urgency = 1 + 1.5 * Math.max(0, 1 - remainingMin / 180);
      const merit = entry.value * visitValue * Math.sin(alt * DEG) * urgency / (1 + block.seconds / 60 / 30);
      if (!best || merit > best.merit) best = { entry, s, block, slewSec, finish, merit, alt };
    }

    if (!best) {
      // nothing can start now: jump to the next slot where something is up
      const next = t0 + (slotIndex(t) + 1) * step;
      t = Math.max(next, t + MIN);
      continue;
    }

    const { entry, s, block, slewSec, finish, merit, alt } = best;
    blocks.push({
      desig: entry.target.desig,
      start: new Date(t),
      end: new Date(finish),
      visit: entry.visits + 1,
      ra: s.ra,
      dec: s.dec,
      motion: s.motion,
      v: s.v,
      altitude: Math.round(alt),
      frames: block.frames,
      exposureSec: block.exposureSec,
      slewSec: Math.round(slewSec),
      merit: +merit.toFixed(3),
    });
    entry.visits += 1;
    entry.nextAllowed = finish + o.revisitGapMin * MIN;
    pointing = s;
    t = finish;
  }

  for (const entry of info.values()) {
    if (!blocks.some((b) => b.desig === entry.target.desig) && entry.visits === 0) {
      excluded.push({ desig: entry.target.desig, reason: 'non c\'è stato tempo o finestra troppo breve' });
    }
  }
  return { blocks, excluded, night };
}

/** NEOCP features (as used by the table) to planner targets. */
export function targetsFromFeatures(features, ephemerids = {}) {
  return (features || []).map((f) => {
    const p = f.properties || {};
    const eph = ephemerids[p.Temp_Desig]?.ephem;
    return {
      desig: p.Temp_Desig,
      ra: f.geometry?.coordinates?.[0],
      dec: f.geometry?.coordinates?.[1],
      v: p.V,
      score: p.Score,
      nobs: p.NObs,
      notSeenDays: p.Not_Seen_dys,
      note: p.Note,
      motion: Array.isArray(eph) && eph.length ? eph[0].motion : undefined,
    };
  });
}
