/**
 * Ephemerides kept in the browser between visits.
 *
 * The NEOCP list gives position, V, score, NObs, arc and days not seen;
 * only the ephemerides give the motion (speed and direction) and the track.
 * An entry is reused while the object has not been updated by the MPC
 * (same NEOCP "Updated" text), the MPC parameters are the same, it was
 * fetched less than MAX_AGE_MS ago, and it still covers the coming hours.
 * No request is ever made from here: fetching stays on the button and on
 * the per-row click.
 */
import { getSetting, saveSetting } from './persistence';

const KEY = 'ephemCache';
export const MAX_AGE_MS = 12 * 3600 * 1000;

/**
 * What the MPC actually uses to compute the ephemerides. Coordinates count
 * only with custom coordinates (Parallax 2): with an observatory code the
 * MPC ignores them, and the app copies the position into them on start-up,
 * which must not look like a change. Compared at 4 decimals (about 10 m).
 */
export const ephemParamsKey = (p = {}) => {
  const parallax = Number(p.Parallax);
  const r4 = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : Number(v).toFixed(4));
  const where = parallax === 1 ? [String(p.obscode ?? '').toUpperCase()]
    : parallax === 2 ? [r4(p.lat), r4(p.long), r4(p.alt)]
      : [];
  return JSON.stringify([parallax, ...where, p.int, p.start, p.sun, p.oalt]);
};

const updatedOf = (feature) => feature?.properties?.Updated ?? feature?.properties?.updated ?? '';

/** desig -> cached ephemerides still valid for the current list and parameters. */
export function restoreEphemerides(features, paramsKey, now = Date.now()) {
  const cache = getSetting(KEY) || {};
  const out = {};
  for (const f of features || []) {
    const desig = f?.properties?.Temp_Desig;
    const entry = cache[desig];
    if (!entry || entry.paramsKey !== paramsKey || entry.updated !== updatedOf(f)) continue;
    if (now - entry.fetchedAt > MAX_AGE_MS) continue;
    const rows = entry.data?.ephem || [];
    const lastRow = rows[rows.length - 1];
    if (rows.length && lastRow?.date && new Date(lastRow.date).getTime() < now) continue;
    out[desig] = entry.data;
  }
  return out;
}

/**
 * Save freshly fetched entries; drop those of objects no longer in the NEOCP.
 * `fresh` is { desig: data } as returned by fetchEphemerides.
 */
export function storeEphemerides(fresh, features, paramsKey, now = Date.now()) {
  const byDesig = new Map((features || []).map((f) => [f?.properties?.Temp_Desig, f]));
  const cache = getSetting(KEY) || {};
  for (const desig of Object.keys(cache)) if (!byDesig.has(desig)) delete cache[desig];
  for (const [desig, data] of Object.entries(fresh || {})) {
    if (!byDesig.has(desig) || !data) continue;
    cache[desig] = { paramsKey, updated: updatedOf(byDesig.get(desig)), fetchedAt: now, data };
  }
  try {
    saveSetting(KEY, cache);
  } catch {
    // storage full: the cache is only an optimisation
    saveSetting(KEY, {});
  }
}

/** Designations whose in-memory ephemerides are out of date after a NEOCP refresh. */
export function staleDesignations(features, paramsKey) {
  const cache = getSetting(KEY) || {};
  const stale = [];
  for (const f of features || []) {
    const desig = f?.properties?.Temp_Desig;
    const entry = cache[desig];
    if (entry && (entry.paramsKey !== paramsKey || entry.updated !== updatedOf(f))) stale.push(desig);
  }
  return stale;
}
