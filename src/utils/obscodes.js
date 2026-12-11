/**
 * MPC observatory codes list (ObsCodes.html), parsed for search.
 *
 * Each line is fixed width:
 *   0-3   code
 *   4-13  longitude, degrees east
 *   13-21 rho cos(phi')
 *   21-30 rho sin(phi')
 *   30-   name
 * Space-based and roving codes have empty coordinates and are skipped.
 */
export const OBS_CODES_URL = 'https://minorplanetcenter.net/iau/lists/ObsCodes.html';

let cachedList = null;
let pendingRequest = null;

const normalizeLongitude = (lonEast) => ((lonEast + 180) % 360 + 360) % 360 - 180;

// WGS84 first eccentricity squared
const E2 = 0.00669438;

/**
 * Geodetic latitude (the one on maps and GPS) from the MPC parallax
 * constants. atan2(rho sin, rho cos) alone gives the geocentric latitude,
 * which is about 0.19° lower at mid latitudes.
 */
export function geodeticLatitude(rhoCos, rhoSin) {
  const geocentric = Math.atan2(rhoSin, rhoCos);
  return (Math.atan(Math.tan(geocentric) / (1 - E2)) * 180) / Math.PI;
}

export function parseObsCodesText(text = '') {
  return text
    .split(/\r?\n/)
    .filter((line) => /^[A-Z0-9]{3} /i.test(line) && !line.startsWith('Code'))
    .map((line) => {
      const code = line.slice(0, 3).toUpperCase();
      const lonEast = Number(line.slice(4, 13).trim());
      const rhoCos = Number(line.slice(13, 21).trim());
      const rhoSin = Number(line.slice(21, 30).trim());
      const name = line.slice(30).trim();
      if (!line.slice(4, 30).trim() || ![lonEast, rhoCos, rhoSin].every(Number.isFinite)) {
        return null;
      }
      return {
        code,
        name,
        latitude: geodeticLatitude(rhoCos, rhoSin),
        longitude: normalizeLongitude(lonEast),
      };
    })
    .filter(Boolean);
}

export async function loadObsCodes() {
  if (cachedList) return cachedList;
  if (!pendingRequest) {
    pendingRequest = fetch(OBS_CODES_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`ObsCodes: HTTP ${res.status}`);
        return res.text();
      })
      .then((text) => {
        cachedList = parseObsCodesText(text);
        return cachedList;
      })
      .finally(() => {
        pendingRequest = null;
      });
  }
  return pendingRequest;
}

/**
 * Loose form for name matching: lower case, no accents or punctuation,
 * and doubled letters collapsed, so "Zanoni" finds "Zannoni".
 */
export function looseName(text = '') {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/([a-z])\1+/g, '$1')
    .trim();
}

/** Match by code prefix first, then by name: every word of the query must appear. */
export function searchObsCodes(list, query, limit = 30) {
  const q = query.trim().toLowerCase();
  if (!q || !list) return [];
  const words = looseName(q).split(' ').filter(Boolean);
  const byCode = list.filter((o) => o.code.toLowerCase().startsWith(q));
  const byName = list.filter((o) => {
    if (byCode.includes(o)) return false;
    const name = looseName(o.name);
    return words.length > 0 && words.every((w) => name.includes(w));
  });
  return [...byCode, ...byName].slice(0, limit);
}

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2
    + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Observatories within radiusKm of a point, nearest first. */
export function nearbyObsCodes(list, latitude, longitude, radiusKm = 25, excludeCode) {
  if (!list || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) return [];
  return list
    .filter((o) => o.code !== excludeCode)
    .map((o) => ({ ...o, km: distanceKm(Number(latitude), Number(longitude), o.latitude, o.longitude) }))
    .filter((o) => o.km <= radiusKm)
    .sort((a, b) => a.km - b.km);
}

/** Camera sampling in arcsec/pixel from pixel size (µm) and focal length (mm). */
export function samplingFromInstrument(pixelUm, focalMm) {
  const p = Number(pixelUm);
  const f = Number(focalMm);
  if (!(p > 0) || !(f > 0)) return undefined;
  return (206.265 * p) / f;
}
