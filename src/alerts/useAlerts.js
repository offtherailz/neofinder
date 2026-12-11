import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSetting, saveSetting } from '../persistence';
import { CONFIG_KEYS } from '../constants';
import { evaluateAlerts, makeRule, EVENT_LABELS, MAX_EVENTS } from './engine';
import { sunLimitFor } from '../planner/planner';

/** Rows get a NUOVO / IN ARRIVO badge for this long after the event. */
export const BADGE_FOR_MS = 30 * 60 * 1000;
/** How long the "uscito dalla NEOCP" notice stays in the history. */
export const REMOVED_KEPT_MS = 24 * 3600 * 1000;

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

export const NTFY_DEFAULT_SERVER = 'https://ntfy.sh';

/** Hard-to-guess channel name: ntfy topics are public to whoever knows the name. */
export function newPhoneTopic() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `neofinder-${[...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12)}`;
}

const eventLine = (e) => {
  const details = [e.score != null && `score ${e.score}`, e.v != null && `V ${e.v}`].filter(Boolean).join(' · ');
  return `${e.desig}: ${EVENT_LABELS[e.kind]}${details ? ` (${details})` : ''}`;
};

/**
 * Publish to an ntfy topic (https://ntfy.sh or a self-hosted server).
 * The phone runs the ntfy app subscribed to the same topic. More than three
 * events become one summary message.
 */
export async function phoneNotify(phone, events) {
  if (!phone?.enabled || !phone.topic || events.length === 0) return false;
  const server = (phone.server || NTFY_DEFAULT_SERVER).replace(/\/+$/, '');
  const many = events.length > 3;
  const message = many
    ? events.slice(0, 8).map(eventLine).join('\n') + (events.length > 8 ? `\n… e altri ${events.length - 8}` : '')
    : events.map((e) => `${eventLine(e)} · ${e.ruleName}`).join('\n');
  const title = many ? `NEO Finder: ${events.length} avvisi` : events.length === 1 ? `NEO Finder: ${events[0].desig}` : 'NEO Finder: nuovi avvisi';
  const res = await fetch(server, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic: phone.topic,
      title,
      message,
      tags: ['telescope'],
      priority: events.some((e) => e.kind === 'new') ? 4 : 3,
      click: `${window.location.origin}${import.meta.env.BASE_URL}`,
    }),
  });
  return res.ok;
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
export default function useAlerts({ asteroids, position, horizonHeight, ephemerids, sun, onEventClick }) {
  const [rules, setRules] = useState(() => getSetting(CONFIG_KEYS.ALERT_RULES) || []);
  const [events, setEvents] = useState(() => getSetting(CONFIG_KEYS.ALERT_EVENTS) || []);
  const [seenAt, setSeenAt] = useState(() => getSetting(CONFIG_KEYS.ALERT_SEEN_AT) || 0);
  const [phone, setPhone] = useState(() => getSetting(CONFIG_KEYS.ALERT_PHONE) || { enabled: false, server: NTFY_DEFAULT_SERVER, topic: '' });
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  useEffect(() => saveSetting(CONFIG_KEYS.ALERT_PHONE, phone), [phone]);
  const [permission, setPermission] = useState(() => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission));
  const [now, setNow] = useState(() => Date.now());

  const ctxRef = useRef({});
  ctxRef.current = { position, horizonHeight, ephemerids, sunLimit: sunLimitFor(sun) };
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
    // Objects no longer in the NEOCP: their alerts are of no use any more.
    // Keep only the "uscito dalla NEOCP" notice, for a day.
    const inList = new Set(features.map((f) => f.properties?.Temp_Desig));
    const nowMs = Date.now();
    const keep = (e) => inList.has(e.desig) || (e.kind === 'removed' && nowMs - e.at < REMOVED_KEPT_MS);
    setEvents((prev) => [...fresh.slice().reverse(), ...prev].filter(keep).slice(0, MAX_EVENTS));
    if (fresh.length === 0) return;
    const loud = fresh.filter((e) => e.kind !== 'removed');
    if (loud.some((e) => e.notify?.sound)) playChime();
    const toNotify = loud.filter((e) => e.notify?.system);
    if (toNotify.length) systemNotify(toNotify, (e) => onClickRef.current?.(e));
    // rules saved before the phone option existed have notify.phone undefined: treat as on
    const toPhone = loud.filter((e) => e.notify?.phone !== false);
    if (toPhone.length) phoneNotify(phoneRef.current, toPhone).catch(() => {});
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
  const testPhone = useCallback(async () => {
    try {
      return await phoneNotify({ ...phoneRef.current, enabled: true }, [
        { desig: 'PROVA', kind: 'new', ruleName: 'Avviso di prova', score: 99, v: 19.5 },
      ]);
    } catch {
      return false;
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
    phone, setPhone, testPhone,
  };
}
