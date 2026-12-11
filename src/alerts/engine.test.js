import { evaluateAlerts, makeRule, matchingAt, describeRule, RENOTIFY_AFTER_MS } from './engine';
import { zenithRADec } from '../utils/utils';

// La Spezia, a winter night
const ctx = { position: { latitude: 44.1, longitude: 9.85 }, horizonHeight: 20, ephemerids: {} };
const T0 = new Date('2026-12-11T22:00:00Z');
const minutes = (m) => new Date(T0.getTime() + m * 60000);

const feature = (desig, raDeg, dec, { score = 90, v = 19 } = {}) => ({
  type: 'Feature',
  properties: {
    Temp_Desig: desig,
    Score: score,
    V: v,
    score,
    magnitude: v,
    itemData: { Temp_Desig: desig, 'R.A.': raDeg / 15, 'Decl.': dec, Score: score, V: v },
  },
  geometry: { type: 'Point', coordinates: [raDeg, dec] },
});

const zenith = zenithRADec(ctx.position.latitude, ctx.position.longitude, T0);
const highRa = zenith.ra_deg;

// Find an RA, at Dec +20°, that is below 20° altitude now but above it 45 minutes later.
function risingRa(rule) {
  for (let off = 30; off < 180; off += 1) {
    const ra = (highRa + off) % 360; // east of the meridian: rising
    const f = [feature('PROBE', ra, 20)];
    if (!matchingAt(rule, f, ctx, T0).size && matchingAt(rule, f, ctx, minutes(45)).size) return ra;
  }
  throw new Error('no rising position found');
}

const rule = makeRule({ name: 'Bersagli', filter: { vMax: '20', scoreMin: '70' }, lookaheadMin: 45 });
const run = (features, state, now = T0, rules = [rule]) => evaluateAlerts({ rules, features, state, ctx, now });

describe('alert engine', () => {
  const up = feature('UP1', highRa, ctx.position.latitude);
  const faint = feature('FAINT', highRa, ctx.position.latitude, { v: 21.5 });
  const rising = feature('RISE1', risingRa(rule), 20);

  it('stays quiet on the very first run and only records a baseline', () => {
    const { events, state } = run([up], null);
    expect(events).toEqual([]);
    expect(state.known).toEqual(['UP1']);
    expect(state.rules[rule.id].matched).toEqual({ UP1: 'now' });
  });

  it('fires "new" for a new object that passes the filter and is up', () => {
    const { state } = run([up], null);
    const newUp = feature('NEW1', highRa, 40);
    const { events } = run([up, newUp, faint], state, minutes(1));
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['NEW1', 'new']]);
  });

  it('fires "in arrivo" for a new object that will rise within the lookahead', () => {
    const { state } = run([up], null);
    const { events } = run([up, rising], state, T0);
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['RISE1', 'soon']]);
  });

  it('fires "entra nei filtri" when a known object starts matching', () => {
    const dimThenBright = feature('VAR1', highRa, 40, { v: 20.8 });
    const { state } = run([up, dimThenBright], null);
    const brighter = feature('VAR1', highRa, 40, { v: 19.6 });
    const { events } = run([up, brighter], state, minutes(5));
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['VAR1', 'enters']]);
  });

  it('does not repeat an object that leaves and comes back within the quiet period', () => {
    let { state } = run([up], null);
    const obj = feature('FLAP', highRa, 40);
    ({ state } = run([up, obj], state, minutes(1)));
    ({ state } = run([up, feature('FLAP', highRa, 40, { score: 60 })], state, minutes(2)));
    const back = run([up, obj], state, minutes(3));
    expect(back.events).toEqual([]);
    const later = run([up, feature('FLAP', highRa, 40, { score: 60 })], back.state, minutes(4));
    const afterQuiet = run([up, obj], later.state, new Date(minutes(3).getTime() + RENOTIFY_AFTER_MS + 1000));
    expect(afterQuiet.events.map((e) => e.kind)).toEqual(['enters']);
  });

  it('reports a big score increase even inside the quiet period', () => {
    let { state } = run([up], null);
    ({ state } = run([up, feature('JUMP', highRa, 40, { score: 72 })], state, minutes(1)));
    const { events } = run([up, feature('JUMP', highRa, 40, { score: 95 })], state, minutes(2));
    // still matching, so no "enters"; nothing new to say unless it had left
    expect(events).toEqual([]);
    ({ state } = run([up, feature('JUMP', highRa, 40, { score: 50 })], state, minutes(3)));
    const jump = run([up, feature('JUMP', highRa, 40, { score: 95 })], state, minutes(4));
    expect(jump.events.map((e) => [e.desig, e.kind])).toEqual([['JUMP', 'scoreUp']]);
  });

  it('tells when an object it had announced leaves the NEOCP, without sound', () => {
    let { state } = run([up], null);
    ({ state } = run([up, feature('GONE', highRa, 40)], state, minutes(1)));
    const { events } = run([up], state, minutes(30));
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['GONE', 'removed']]);
    expect(events[0].notify).toEqual({ sound: false, system: false });
  });

  it('does not fire for everything already listed when a rule is created', () => {
    const { state } = run([up], null, T0, []);
    const fresh = makeRule({ name: 'Nuova', filter: {} });
    const { events } = run([up, faint], state, minutes(1), [fresh]);
    expect(events).toEqual([]);
  });

  it('ignores disabled rules', () => {
    const off = { ...rule, enabled: false };
    const { state } = run([up], null, T0, [off]);
    const { events } = run([up, feature('NEW2', highRa, 40)], state, minutes(1), [off]);
    expect(events).toEqual([]);
  });

  it('watches the whole sky when the rule has no horizon zone', () => {
    const anywhere = makeRule({ name: 'Ovunque', filter: { horizon: false } });
    const { state } = run([up], null, T0, [anywhere]);
    const below = feature('LOW', (highRa + 180) % 360, -30);
    const { events } = run([up, below], state, minutes(1), [anywhere]);
    expect(events.map((e) => e.desig)).toEqual(['LOW']);
  });

  it('describes a rule in words', () => {
    expect(describeRule(rule, 25)).toBe('V ≤ 20 · score ≥ 70 · sopra 25° col buio, o entro 45 min');
  });
});

describe('dark sky', () => {
  // nautical dusk in La Spezia on 11 December 2026 is about 16:55 UTC
  const darkCtx = { ...ctx, sunLimit: -12 };
  const raTransiting = (iso) => {
    const d = new Date(iso).getTime() / 86400000 + 2440587.5 - 2451545.0;
    return (((280.46061837 + 360.98564736629 * d + ctx.position.longitude) % 360) + 360) % 360;
  };
  // high in the sky all afternoon and evening
  const evening = feature('EVE1', raTransiting('2026-12-11T18:00:00Z'), 44);
  const base = feature('BASE', raTransiting('2026-12-11T18:00:00Z'), 40, { score: 10 });
  const at = (iso) => new Date(iso);
  const quiet = makeRule({ name: 'Solo adesso', filter: { scoreMin: '70' }, lookaheadMin: 0 });
  const ahead = makeRule({ name: 'Con anticipo', filter: { scoreMin: '70' }, lookaheadMin: 45 });
  const go = (rules, features, state, iso) => evaluateAlerts({ rules, features, state, ctx: darkCtx, now: at(iso) });

  it('does not alert in daylight, even for an object above the horizon', () => {
    const { state } = go([quiet], [base], null, '2026-12-11T13:00:00Z');
    const { events, state: s2 } = go([quiet], [base, evening], state, '2026-12-11T14:00:00Z');
    expect(events).toEqual([]);
    expect(s2.rules[quiet.id].matched).toEqual({});
  });

  it('alerts when the sky gets dark', () => {
    let { state } = go([quiet], [base], null, '2026-12-11T13:00:00Z');
    ({ state } = go([quiet], [base, evening], state, '2026-12-11T14:00:00Z'));
    const { events } = go([quiet], [base, evening], state, '2026-12-11T17:10:00Z');
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['EVE1', 'enters']]);
  });

  it('says "in arrivo" shortly before dusk when the rule looks ahead', () => {
    let { state } = go([ahead], [base], null, '2026-12-11T13:00:00Z');
    ({ state } = go([ahead], [base, evening], state, '2026-12-11T14:00:00Z'));
    const { events } = go([ahead], [base, evening], state, '2026-12-11T16:30:00Z');
    expect(events.map((e) => [e.desig, e.kind])).toEqual([['EVE1', 'soon']]);
  });

  it('a whole-sky rule also waits for the dark', () => {
    const anywhere = makeRule({ name: 'Ovunque', filter: { horizon: false, scoreMin: '70' }, lookaheadMin: 0 });
    let { state } = go([anywhere], [base], null, '2026-12-11T13:00:00Z');
    const day = go([anywhere], [base, evening], state, '2026-12-11T14:00:00Z');
    expect(day.events).toEqual([]);
    ({ state } = day);
    const dusk = go([anywhere], [base, evening], state, '2026-12-11T17:10:00Z');
    expect(dusk.events.map((e) => [e.desig, e.kind])).toEqual([['EVE1', 'enters']]);
  });
});
