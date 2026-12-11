import { twilightTimes,
  planNight, nightWindow, sunAltitudeDeg, altitudeDeg, blockFor, baseValue, DEFAULT_PLANNER_OPTIONS,
} from './planner';

// La Spezia, 11-12 December 2026
const site = { latitude: 44.1, longitude: 9.85 };
const evening = new Date('2026-12-11T17:00:00Z');
const o = DEFAULT_PLANNER_OPTIONS;

/** RA that transits (is highest) at the given UTC time. */
function raTransitingAt(date) {
  const d = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  return (((280.46061837 + 360.98564736629 * d + site.longitude) % 360) + 360) % 360;
}

const target = (desig, transitUtc, extra = {}) => ({
  desig,
  ra: raTransitingAt(new Date(transitUtc)),
  dec: 30,
  v: 19,
  motion: 2, // arcsec/min
  score: 90,
  nobs: 4,
  notSeenDays: 0.3,
  ...extra,
});

describe('sky helpers', () => {
  it('finds a December night in La Spezia of about 13-14 hours of nautical darkness', () => {
    const night = nightWindow(site.latitude, site.longitude, evening, -12);
    const hours = (night.end - night.start) / 3600000;
    expect(hours).toBeGreaterThan(12);
    expect(hours).toBeLessThan(14.5);
    expect(sunAltitudeDeg(site.latitude, site.longitude, new Date('2026-12-11T23:00:00Z'))).toBeLessThan(-50);
    expect(sunAltitudeDeg(site.latitude, site.longitude, new Date('2026-12-11T11:00:00Z'))).toBeGreaterThan(15);
  });

  it('gives the whole coming night when asked in the morning', () => {
    const fromEvening = nightWindow(site.latitude, site.longitude, evening, -12);
    const fromMorning = nightWindow(site.latitude, site.longitude, new Date('2026-12-11T08:30:00Z'), -12);
    expect(fromMorning.start.getTime()).toBe(fromEvening.start.getTime());
    expect(fromMorning.end.getTime()).toBe(fromEvening.end.getTime());
  });

  it('puts a transiting object at 90 - |lat - dec| degrees', () => {
    const when = new Date('2026-12-11T22:00:00Z');
    expect(altitudeDeg(raTransitingAt(when), 30, site.latitude, site.longitude, when)).toBeCloseTo(90 - 14.1, 0);
  });
});

describe('exposure model', () => {
  it('needs more frames for fainter targets and shorter exposures for faster ones', () => {
    const slow = blockFor({}, { v: 19, motion: 2 }, o);
    const faint = blockFor({}, { v: 20.5, motion: 2 }, o);
    const fast = blockFor({}, { v: 19, motion: 30 }, o);
    expect(slow.ok && faint.ok && fast.ok).toBe(true);
    expect(faint.frames).toBeGreaterThan(slow.frames);
    expect(fast.exposureSec).toBe(20); // 10" / (30"/60 s)
    expect(slow.exposureSec).toBe(120); // capped by the camera maximum
  });

  it('rejects what cannot be done in one block, with the reason', () => {
    expect(blockFor({}, { v: 23.5, motion: 2 }, o)).toEqual({ ok: false, reason: 'troppo debole' });
    expect(blockFor({}, { v: 21.5, motion: 60 }, o).reason).toBe('troppo debole per il moto che ha');
  });

  it('values few observations, recent sightings and clean notes', () => {
    const base = { score: 90, nobs: 4, notSeenDays: 0.3 };
    expect(baseValue({ ...base, nobs: 3 }, o)).toBeGreaterThan(baseValue({ ...base, nobs: 8 }, o));
    expect(baseValue({ ...base, notSeenDays: 5 }, o)).toBeLessThan(baseValue(base, o));
    expect(baseValue({ ...base, note: 'B' }, o)).toBeLessThan(baseValue(base, o));
  });
});

describe('planNight', () => {
  const run = (targets, extra = {}) => planNight({ targets, site, start: evening, ...extra });

  it('produces non-overlapping blocks inside the night, each above the minimum altitude', () => {
    const { blocks, night } = run([
      target('A', '2026-12-11T20:00:00Z'),
      target('B', '2026-12-11T23:00:00Z'),
      target('C', '2026-12-12T02:00:00Z'),
    ]);
    expect(blocks.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < blocks.length; i += 1) {
      expect(blocks[i].start >= night.start && blocks[i].end <= night.end).toBe(true);
      expect(blocks[i].altitude).toBeGreaterThanOrEqual(o.minAltitude);
      if (i > 0) expect(blocks[i].start.getTime()).toBeGreaterThanOrEqual(blocks[i - 1].end.getTime());
    }
  });

  it('observes first the object that is about to set', () => {
    // SETTING transited long ago and goes below 20° soon after dark;
    // HIGH transits later and stays up all evening, with a slightly better score.
    const { blocks } = run([
      target('HIGH', '2026-12-11T21:00:00Z', { score: 95 }),
      target('SETTING', '2026-12-11T12:30:00Z', { dec: 60 }),
    ]);
    expect(blocks[0].desig).toBe('SETTING');
  });

  it('comes back for a second visit after the gap, to extend the arc', () => {
    const { blocks } = run([target('ONLY', '2026-12-11T22:00:00Z')]);
    const visits = blocks.filter((b) => b.desig === 'ONLY');
    expect(visits.length).toBeGreaterThanOrEqual(2);
    expect((visits[1].start - visits[0].end) / 60000).toBeGreaterThanOrEqual(o.revisitGapMin);
  });

  it('waits for an object that rises later instead of giving up', () => {
    // at Dec 0° it climbs above 20° about 4 hours before transit, around 23:25 UTC
    const { blocks } = run([target('LATE', '2026-12-12T03:30:00Z', { dec: 0 })]);
    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks[0].start.getTime()).toBeGreaterThan(new Date('2026-12-11T23:00:00Z').getTime());
  });

  it('lists what it leaves out and why', () => {
    const { excluded } = run([
      target('SOUTH', '2026-12-11T22:00:00Z', { dec: -60 }),
      target('FAINT', '2026-12-11T22:00:00Z', { v: 24 }),
    ]);
    expect(excluded).toEqual(expect.arrayContaining([
      { desig: 'SOUTH', reason: 'mai sopra l\'altezza minima stanotte' },
      { desig: 'FAINT', reason: 'troppo debole' },
    ]));
  });

  it('replans from now, counting what has already been observed', () => {
    const t = target('ONLY', '2026-12-11T22:00:00Z');
    const now = new Date('2026-12-11T21:00:00Z');
    const { blocks } = planNight({ targets: [t], site, start: now, done: [{ desig: 'ONLY', end: new Date('2026-12-11T20:50:00Z') }] });
    expect(blocks[0].visit).toBe(2);
    expect(blocks[0].start.getTime()).toBeGreaterThanOrEqual(new Date('2026-12-11T21:35:00Z').getTime());
  });
});

describe('CSV export', () => {
  it('writes one row per block with sexagesimal and decimal coordinates', async () => {
    const { planToCsv } = await import('../components/PlanPanel');
    const csv = planToCsv([{
      start: new Date('2026-12-11T20:00:00Z'), end: new Date('2026-12-11T20:10:00Z'), desig: 'P12abc', visit: 1,
      ra: 150.5, dec: -5.25, motion: 3.1, v: 19.4, altitude: 41, frames: 4, exposureSec: 120,
    }]);
    const [header, row] = csv.trim().split('\n');
    expect(header.split(',')).toContain('ra_hms');
    expect(row).toBe('2026-12-11T20:00:00.000Z,2026-12-11T20:10:00.000Z,P12abc,1,10 02 00.0,-05 15 00,150.50000,-5.25000,3.1,19.4,41,4,120');
  });
});

describe('twilight times against the NOAA solar calculator', () => {
  // Reference values computed with an independent implementation of the
  // NOAA solar position equations (December 2026 session notes).

  const hm = (d) => d.toISOString().slice(11, 16);
  const check = (lat, lon, iso, expected) => {
    const tw = twilightTimes(lat, lon, new Date(iso));
    for (const [key, [dusk, dawn]] of Object.entries(expected)) {
      if (dusk === null) {
        expect(tw[key]).toBeNull();
        continue;
      }
      const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
      const diff = (a, b) => Math.min(Math.abs(toMin(a) - toMin(b)), 1440 - Math.abs(toMin(a) - toMin(b)));
      expect(diff(hm(tw[key].start), dusk)).toBeLessThanOrEqual(1);
      expect(diff(hm(tw[key].end), dawn)).toBeLessThanOrEqual(1);
    }
  };

  it('La Spezia, 11 December (UTC)', () => {
    check(44.1, 9.82, '2026-12-11T12:00:00Z', { s: ['15:42', '06:46'], c: ['16:15', '06:13'], n: ['16:51', '05:36'], a: ['17:26', '05:01'] });
  });
  it('La Spezia, 21 June (UTC)', () => {
    check(44.1, 9.82, '2026-06-21T12:00:00Z', { s: ['19:07', '03:37'], c: ['19:44', '03:01'], n: ['20:32', '02:13'], a: ['21:33', '01:11'] });
  });
  it('Santiago de Chile, southern summer (UTC, night crosses midnight)', () => {
    check(-33.45, -70.67, '2026-12-11T16:00:00Z', { s: ['23:46', '09:26'], n: ['00:50', '08:22'], a: ['01:28', '07:43'] });
  });
  it('Oslo in June has no nautical or astronomical night', () => {
    check(59.91, 10.75, '2026-06-21T12:00:00Z', { c: ['22:27', '00:10'], n: [null, null], a: [null, null] });
  });
});
