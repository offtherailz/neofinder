import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSetting, saveSetting } from '../persistence';
import { CONFIG_KEYS } from '../constants';
import { evaluateAlerts, makeRule, EVENT_LABELS, MAX_EVENTS } from './engine';

/** Rows get a NUOVO / IN ARRIVO badge for this long after the event. */
export const BADGE_FOR_MS = 30 * 60 * 1000;

let audioCtx = null;
// Browsers only allow sound after a user gesture: prepare the audio context on the first click.
if (typeof document !== 'undefined') {
  const unlock = () => {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch {
      // no Web Audio: alerts stay silent
    }
    document.removeEventListener('pointerdown', unlock);
  };
  document.addEventListener('pointerdown', unlock);
}

/** Two short rising tones. */
export function playChime() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  [880, 1320].forEach((freq, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + i * 0.18);
    gain.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t + i * 0.18);
    osc.stop(t + i * 0.18 + 0.17);
  });
}

function systemNotify(events, onClick) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const shown = events.slice(0, 3);
  for (const e of shown) {
    const details = [e.score != null && `score ${e.score}`, e.v != null && `V ${e.v}`].filter(Boolean).join(' · ');
    const n = new Notification(`${e.desig}: ${EVENT_LABELS[e.kind]}`, {
      body: `${e.ruleName}${details ? ` · ${details}` : ''}`,
      tag: `neofinder-${e.desig}`,
      icon: `${import.meta.env.BASE_URL}logo192.png`,
    });
    n.onclick = () => {
      window.focus();
      onClick?.(e);
      n.close();
    };
  }
  if (events.length > shown.length) {
    new Notification(`NEO Finder: altri ${events.length - shown.length} avvisi`, { tag: 'neofinder-more' });
  }
}

/**
 * Alert rules, their evaluation on every NEOCP download, and the event log.
 * ctx (position, horizonHeight, ephemerids) is read through a ref, so only a
 * new download triggers an evaluation.
 */
export default function useAlerts({ asteroids, position, horizonHeight, ephemerids, onEventClick }) {
  const [rules, setRules] = useState(() => getSetting(CONFIG_KEYS.ALERT_RULES) || []);
  const [events, setEvents] = useState(() => getSetting(CONFIG_KEYS.ALERT_EVENTS) || []);
  const [seenAt, setSeenAt] = useState(() => getSetting(CONFIG_KEYS.ALERT_SEEN_AT) || 0);
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [now, setNow] = useState(() => Date.now());

  const ctxRef = useRef({});
  ctxRef.current = { position, horizonHeight, ephemerids };
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const onClickRef = useRef(onEventClick);
  onClickRef.current = onEventClick;

  useEffect(() => saveSetting(CONFIG_KEYS.ALERT_RULES, rules), [rules]);
  useEffect(() => saveSetting(CONFIG_KEYS.ALERT_EVENTS, events), [events]);
  useEffect(() => saveSetting(CONFIG_KEYS.ALERT_SEEN_AT, seenAt), [seenAt]);

  // badges expire on their own
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const features = asteroids?.features;
    if (!Array.isArray(features) || features.length === 0) return;
    const { events: fresh, state } = evaluateAlerts({
      rules: rulesRef.current,
      features,
      state: getSetting(CONFIG_KEYS.ALERT_STATE),
      ctx: ctxRef.current,
      now: new Date(),
    });
    saveSetting(CONFIG_KEYS.ALERT_STATE, state);
    setNow(Date.now());
    if (fresh.length === 0) return;
    setEvents((prev) => [...fresh.slice().reverse(), ...prev].slice(0, MAX_EVENTS));
    const loud = fresh.filter((e) => e.kind !== 'removed');
    if (loud.some((e) => e.notify?.sound)) playChime();
    const toNotify = loud.filter((e) => e.notify?.system);
    if (toNotify.length) systemNotify(toNotify, (e) => onClickRef.current?.(e));
  }, [asteroids]);

  const unread = useMemo(() => events.filter((e) => e.at > seenAt && e.kind !== 'removed').length, [events, seenAt]);

  // "(3) Neo Finder" in the tab title while there are unread alerts
  useEffect(() => {
    const base = 'Neo Finder';
    document.title = unread > 0 ? `(${unread}) ${base}` : base;
  }, [unread]);

  /**
   * desig -> { kind: 'new' | 'soon', unseen } for table rows: shown while the
   * event is unseen (bell not opened yet), then for BADGE_FOR_MS more.
   */
  const badges = useMemo(() => {
    const out = {};
    for (const e of events) {
      if (out[e.desig] || e.kind === 'removed') continue;
      const unseen = e.at > seenAt;
      if (!unseen && now - Math.max(e.at, seenAt) > BADGE_FOR_MS) continue;
      out[e.desig] = { kind: e.kind === 'soon' ? 'soon' : 'new', unseen, label: EVENT_LABELS[e.kind], at: e.at };
    }
    return out;
  }, [events, now, seenAt]);

  const addRule = useCallback((fields) => {
    const rule = makeRule(fields);
    setRules((prev) => [...prev, rule]);
    return rule;
  }, []);
  const updateRule = useCallback((id, patch) => {
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);
  const removeRule = useCallback((id) => setRules((prev) => prev.filter((r) => r.id !== id)), []);
  const markSeen = useCallback(() => setSeenAt(Date.now()), []);
  const clearEvents = useCallback(() => setEvents([]), []);
  const requestPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      new Notification('NEO Finder', { body: 'Le notifiche sono attive.', tag: 'neofinder-test' });
    }
  }, []);
  const testAlert = useCallback(() => {
    playChime();
    systemNotify([{ desig: 'PROVA', kind: 'new', ruleName: 'Avviso di prova', score: 99, v: 19.5 }]);
  }, []);

  return {
    rules, addRule, updateRule, removeRule,
    events, unread, markSeen, clearEvents, badges,
    permission, requestPermission, testAlert,
  };
}
