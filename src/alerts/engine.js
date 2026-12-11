/**
 * Alert engine: pure functions, no React and no storage, so it can be tested.
 *
 * A rule is a saved copy of a table filter plus when and how to notify:
 *
 *   {
 *     id, name, enabled,
 *     filter,                 // same shape as the table filter (vMax, scoreMin, horizon, ...)
 *     lookaheadMin,           // 0 = only "above the horizon now"; N = also "rises within N minutes"
 *     triggers: { newObject, entersFilter, comingSoon, removed },
 *     notify: { sound, system },
 *   }
 *
 * Each time the NEOCP list is downloaded, evaluateAlerts() compares it with
 * the previous download and with what each rule had already matched, and
 * returns the events to show plus the new state to save.
 */
import { applyAsteroidsFilter } from '../utils/utils';
import { sunAltitudeDeg } from '../planner/planner';

/** Same object, again, within this time: no second notification. */
export const RENOTIFY_AFTER_MS = 60 * 60 * 1000;
/** A score jump this large counts as news even inside the quiet period. */
export const SCORE_JUMP = 15;
export const MAX_EVENTS = 200;

export const EVENT_LABELS = {
  new: 'nuovo in NEOCP',
  enters: 'entra nei filtri',
  soon: 'in arrivo',
  scoreUp: 'score in aumento',
  removed: 'uscito dalla NEOCP',
};

export const DEFAULT_TRIGGERS = { newObject: true, entersFilter: true, comingSoon: true, removed: true };
export const DEFAULT_NOTIFY = { sound: true, system: true, phone: true };

export function makeRule({ name, filter, lookaheadMin = 45, triggers, notify } = {}) {
  return {
    id: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name || 'Nuova regola',
    enabled: true,
    // "horizon" is the zone: without it the rule watches the whole sky
    filter: { ...(filter || {}), horizon: filter?.horizon ?? true },
    lookaheadMin,
    triggers: { ...DEFAULT_TRIGGERS, ...(triggers || {}) },
    notify: { ...DEFAULT_NOTIFY, ...(notify || {}) },
  };
}

const desigOf = (f) => f?.properties?.Temp_Desig;

/**
 * Designations that pass the rule filter at a given time.
 * ctx: { position: {latitude, longitude}, horizonHeight, ephemerids, sunLimit }
 *
 * Every rule only matches while the sky is dark at the observer's site
 * (Sun below ctx.sunLimit): an alert in daylight is of no use. The horizon
 * zone adds "above the minimum altitude"; without it the rule watches the
 * whole sky.
 */
export function matchingAt(rule, features, ctx, time) {
  const filter = { ...rule.filter };
  const hasSite = ctx.position?.latitude != null && ctx.position?.longitude != null;
  const canUseHorizon = filter.horizon && hasSite;
  if (hasSite && Number.isFinite(ctx.sunLimit)
    && sunAltitudeDeg(ctx.position.latitude, ctx.position.longitude, time) >= ctx.sunLimit) {
    return new Set();
  }
  if (filter.horizon && !canUseHorizon) delete filter.horizon;
  const result = applyAsteroidsFilter(features, filter, {
    horizonData: canUseHorizon ? true : undefined, // the filter only checks it is set
    position: ctx.position,
    time,
    horizonHeight: ctx.horizonHeight ?? 0,
    ephemerids: ctx.ephemerids,
  });
  return new Set((result || []).map(desigOf).filter(Boolean));
}

/**
 * @param {object} args
 * @param {Array} args.rules
 * @param {Array} args.features            current NEOCP features
 * @param {object} args.state              saved state from the previous run, or null on the very first run
 *        { known: string[], rules: { [ruleId]: { matched: { [desig]: 'now'|'soon' }, notified: { [desig]: { at, score } } } } }
 * @param {object} args.ctx                position, horizonHeight, ephemerids
 * @param {Date}   args.now
 * @returns {{ events: Array, state: object }}
 */
export function evaluateAlerts({ rules, features, state, ctx, now = new Date() }) {
  const nowMs = now.getTime();
  const byDesig = new Map(features.map((f) => [desigOf(f), f]));
  const firstRun = !state || !Array.isArray(state.known);
  const known = new Set(firstRun ? [] : state.known);
  const events = [];
  const nextRules = {};

  for (const rule of rules) {
    const prev = state?.rules?.[rule.id];
    // A rule seen for the first time only records what matches now:
    // otherwise creating a rule would fire for everything already in the list.
    const baseline = firstRun || !prev;
    const prevMatched = prev?.matched || {};
    const notified = { ...(prev?.notified || {}) };

    if (!rule.enabled) {
      nextRules[rule.id] = { matched: {}, notified };
      continue;
    }

    const nowSet = matchingAt(rule, features, ctx, now);
    // looking ahead makes sense for rising objects and for the coming dusk
    const soonSet = rule.lookaheadMin > 0
      ? matchingAt(rule, features, ctx, new Date(nowMs + rule.lookaheadMin * 60000))
      : new Set();
    const matched = {};
    for (const d of soonSet) if (!nowSet.has(d)) matched[d] = 'soon';
    for (const d of nowSet) matched[d] = 'now';

    if (!baseline) {
      const emit = (kind, desig) => {
        const p = byDesig.get(desig)?.properties || {};
        const last = notified[desig];
        const score = p.Score ?? p.score;
        const quiet = last && nowMs - last.at < RENOTIFY_AFTER_MS;
        const jumped = last && Number.isFinite(score) && Number.isFinite(last.score) && score - last.score >= SCORE_JUMP;
        if (quiet && !jumped) return;
        events.push({
          id: `${nowMs}-${rule.id}-${desig}-${kind}`,
          at: nowMs,
          ruleId: rule.id,
          ruleName: rule.name,
          desig,
          kind: quiet && jumped ? 'scoreUp' : kind,
          score,
          v: p.V ?? p.magnitude,
          ra: byDesig.get(desig)?.geometry?.coordinates?.[0],
          dec: byDesig.get(desig)?.geometry?.coordinates?.[1],
          notify: rule.notify,
        });
        notified[desig] = { at: nowMs, score };
      };

      for (const [desig, where] of Object.entries(matched)) {
        const before = prevMatched[desig];
        const isNew = !known.has(desig);
        if (isNew) {
          if (rule.triggers.newObject) emit(where === 'soon' ? 'soon' : 'new', desig);
        } else if (where === 'now' && before !== 'now') {
          if (rule.triggers.entersFilter) emit('enters', desig);
        } else if (where === 'soon' && !before) {
          if (rule.triggers.comingSoon) emit('soon', desig);
        }
      }

      // Objects this rule had told you about that are no longer in the NEOCP:
      // confirmed, identified or dropped. Worth knowing, so nobody points at them.
      if (rule.triggers.removed) {
        for (const desig of Object.keys(notified)) {
          if (known.has(desig) && !byDesig.has(desig) && notified[desig].removedAt == null) {
            events.push({
              id: `${nowMs}-${rule.id}-${desig}-removed`,
              at: nowMs,
              ruleId: rule.id,
              ruleName: rule.name,
              desig,
              kind: 'removed',
              notify: { sound: false, system: false },
            });
            notified[desig] = { ...notified[desig], removedAt: nowMs };
          }
        }
      }
    }

    // forget objects gone for over a day, so the state does not grow forever
    for (const [desig, info] of Object.entries(notified)) {
      if (!byDesig.has(desig) && nowMs - info.at > 24 * 3600 * 1000) delete notified[desig];
    }
    nextRules[rule.id] = { matched, notified };
  }

  return {
    events,
    state: { known: [...byDesig.keys()].filter(Boolean), rules: nextRules, updatedAt: nowMs },
  };
}

/** Short human summary of a rule, e.g. "V ≤ 20 · score ≥ 70 · sopra 25° o entro 45 min". */
export function describeRule(rule, horizonHeight) {
  const f = rule.filter || {};
  const parts = [];
  if (f.vMax) parts.push(`V ≤ ${f.vMax}`);
  if (f.vMin) parts.push(`V ≥ ${f.vMin}`);
  if (f.scoreMin) parts.push(`score ≥ ${f.scoreMin}`);
  if (f.scoreMax) parts.push(`score ≤ ${f.scoreMax}`);
  if (f.nobsMax) parts.push(`NObs ≤ ${f.nobsMax}`);
  if (f.notSeenMax) parts.push(`visto entro ${f.notSeenMax} g`);
  if (f.speedMax) parts.push(`moto ≤ ${f.speedMax}″/min`);
  if (f.declMin) parts.push(`Dec ≥ ${f.declMin}°`);
  if (f.declMax) parts.push(`Dec ≤ ${f.declMax}°`);
  if (f.noteS === false) parts.push('senza S');
  if (f.noteB === false) parts.push('senza B');
  if (f.notePCCP === false) parts.push('senza PCCP');
  if (f.horizon) {
    parts.push(rule.lookaheadMin > 0
      ? `sopra ${horizonHeight ?? 0}° col buio, o entro ${rule.lookaheadMin} min`
      : `sopra ${horizonHeight ?? 0}° col buio`);
  } else {
    parts.push(rule.lookaheadMin > 0 ? `tutto il cielo, col buio o entro ${rule.lookaheadMin} min` : 'tutto il cielo, col buio');
  }
  return parts.join(' · ');
}
