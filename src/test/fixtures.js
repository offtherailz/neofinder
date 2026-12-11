/**
 * Deterministic NEOCP and MPC data for the integration tests.
 */
const pad = (n, w = 2) => String(n).padStart(w, '0');

export const SITE = { latitude: 44.126, longitude: 9.854, altitude: 0 };
// 20:00 UTC on 11 December 2026: dark in La Spezia (nautical night from 16:51)
export const NIGHT = new Date('2026-12-11T20:00:00Z');

export function neocpItem(desig, { score = 100, v = 18, ra = 6.0, dec = 40, nobs = 4, notSeen = 0.3, updated = 'Added Dec. 11.50 UT' } = {}) {
  return {
    Temp_Desig: desig, Score: score, Discovery_year: 2026, Discovery_month: 12, Discovery_day: 11.5,
    'R.A.': ra, 'Decl.': dec, V: v, Updated: updated, NObs: nobs, Arc: 0.05, H: 22, Not_Seen_dys: notSeen,
  };
}

/** MPC confirmeph2 HTML for the requested objects: hourly rows around `now`. */
export function ephemHtml(objects, motionByDesig, now = NIGHT) {
  const blocks = objects.filter((d) => motionByDesig[d] !== undefined).map((desig) => {
    const rows = [];
    for (let h = -1; h <= 24; h += 1) {
      const t = new Date(now.getTime() + h * 3600000);
      const date = `${t.getUTCFullYear()} ${pad(t.getUTCMonth() + 1)} ${pad(t.getUTCDate())} ${pad(t.getUTCHours())}`;
      const motion = motionByDesig[desig].toFixed(2).padStart(7);
      rows.push(`${date}     06 00 00.0 +40 00 00 150.0  19.0 ${motion}  090.0   <a href="http://x/uncertaintymap.cgi?Obj=${desig}">Map</a>/<a href="http://x/uncertaintymap.cgi?Obj=${desig}&Form=Y">Offsets</a>`);
    }
    return ` <p><b>${desig}</b>
<p>Get the <a href="http://x/showobsorbs.cgi?Obj=${desig}&obs=y">observations</a>.
 <pre>
Date       UT      R.A. (J2000) Decl.  Elong.  V        Motion      Uncertainty
            h                                        "/min   P.A.
${rows.join('\n')}
 </pre>`;
  });
  return `<html><body><h1>NEO Confirmation Page: Query Results</h1>${blocks.join('\n <p><hr><p>\n')}</body></html>`;
}

const OBSCODES = `<pre>
Code  Long.   cos      sin    Name
K78   9.853560.718987+0.692718iota Scorpii Observatory, La Spezia
126   9.790150.718943+0.692828Monte Viseggi L. Zannoni Observatory
</pre>`;

/**
 * A fetch stand-in. `state.neocp` is the list served now, `state.motion`
 * the motion per designation for the MPC ephemerides (missing = the MPC
 * returns nothing for that object). Every call is recorded.
 */
export function makeFetch(state) {
  state.calls = [];
  return async (url, options = {}) => {
    const u = String(url);
    state.calls.push({ url: u, body: options.body });
    const ok = (body, type = 'text/plain') => new Response(body, { status: 200, headers: { 'Content-Type': type } });
    if (u.includes('neocp.json')) return ok(JSON.stringify(state.neocp), 'application/json');
    if (u.includes('pccp.txt')) return ok('');
    if (u.includes('ObsCodes.html')) return ok(OBSCODES, 'text/html');
    if (u.includes('confirmeph2.cgi')) {
      const objs = [...new URLSearchParams(options.body).getAll('obj')];
      return ok(ephemHtml(objs, state.motion, state.now ?? NIGHT), 'text/html');
    }
    if (u.includes('ntfy')) return ok('{}', 'application/json');
    return new Response('not found', { status: 404 });
  };
}

export const ephemCalls = (state) => state.calls.filter((c) => c.url.includes('confirmeph2.cgi'));
export const requestedObjects = (state) => ephemCalls(state).flatMap((c) => new URLSearchParams(c.body).getAll('obj'));

export function existingUser(extra = {}) {
  const set = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  set('savedPosition', SITE);
  set('wizardDone', true);
  set('seenNews', '2026-12-11b');
  set('autoUpdate', false);
  for (const [k, v] of Object.entries(extra)) set(k, v);
}
