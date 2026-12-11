import React, { useMemo, useState } from 'react';
import { FaCrosshairs, FaFileDownload, FaSyncAlt } from 'react-icons/fa';
import { GiMoonOrbit } from 'react-icons/gi';
import { planNight, targetsFromFeatures } from '../planner/planner';
import './style/plan.css';

// MPC "sun" parameter -> Sun altitude that starts the night. "x" (no limit)
// only makes sense for ephemerides: for planning use nautical twilight.
const SUN_LIMIT = { x: -12, s: -0.833, c: -6, n: -12, a: -18 };

const hm = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
/** Round first, then split, so 59.99 s never prints as "60.0". */
const raHms = (deg) => {
  const tenths = Math.round(((((deg % 360) + 360) % 360) / 15) * 36000) % (24 * 36000);
  const hh = Math.floor(tenths / 36000);
  const mm = Math.floor((tenths % 36000) / 600);
  const ss = (tenths % 600) / 10;
  return `${String(hh).padStart(2, '0')} ${String(mm).padStart(2, '0')} ${ss.toFixed(1).padStart(4, '0')}`;
};
const decDms = (deg) => {
  const sign = deg < 0 ? '-' : '+';
  const secs = Math.round(Math.abs(deg) * 3600);
  const d = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const sec = secs % 60;
  return `${sign}${String(d).padStart(2, '0')} ${String(m).padStart(2, '0')} ${String(sec).padStart(2, '0')}`;
};

export function planToCsv(blocks) {
  const header = 'start_utc,end_utc,designation,visit,ra_hms,dec_dms,ra_deg,dec_deg,motion_arcsec_min,v,altitude_deg,frames,exposure_s';
  const rows = blocks.map((b) => [
    b.start.toISOString(), b.end.toISOString(), b.desig, b.visit, raHms(b.ra), decDms(b.dec),
    b.ra.toFixed(5), b.dec.toFixed(5), b.motion ?? '', b.v ?? '', b.altitude, b.frames, b.exposureSec,
  ].join(','));
  return [header, ...rows].join('\n') + '\n';
}

export default function PlanPanel({ features, ephemerids, position, horizonHeight, ephemParams, maxOffsetArcsec, filter, onCenter, onEphemerides }) {
  const [limitingMag, setLimitingMag] = useState(() => Number(filter?.vMax) || 20);
  const [refreshKey, setRefreshKey] = useState(0);

  const plan = useMemo(() => {
    if (!position || !features?.length) return null;
    return planNight({
      targets: targetsFromFeatures(features, ephemerids),
      site: position,
      start: new Date(),
      options: {
        minAltitude: Number(horizonHeight) || 20,
        sunAltitude: SUN_LIMIT[ephemParams?.sun] ?? -12,
        maxOffsetArcsec: Number(maxOffsetArcsec) || 10,
        limitingMag: Number(limitingMag) || 20,
      },
    });
    // refreshKey: replan on demand, e.g. after some time has passed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features, ephemerids, position, horizonHeight, ephemParams?.sun, maxOffsetArcsec, limitingMag, refreshKey]);

  if (!position) return <p className="plan-empty">Imposta prima la posizione (configurazione guidata).</p>;
  if (!plan) return <p className="plan-empty">Nessun oggetto da pianificare con i filtri attuali.</p>;

  const download = () => {
    const blob = new Blob([planToCsv(plan.blocks)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `piano-neofinder-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const reasons = {};
  for (const e of plan.excluded) (reasons[e.reason] = reasons[e.reason] || []).push(e.desig);
  const unique = new Set(plan.blocks.map((b) => b.desig)).size;

  return (
    <div className="plan-panel">
      <div className="plan-controls">
        <label>
          Magnitudine limite (in 5 min)
          <input type="number" step="0.1" value={limitingMag} onChange={(e) => setLimitingMag(e.target.value)} />
        </label>
        <button onClick={() => setRefreshKey((k) => k + 1)} title="Ripianifica da adesso"><FaSyncAlt /> Ripianifica</button>
        <button className="primary" onClick={download} disabled={!plan.blocks.length}><FaFileDownload /> CSV</button>
      </div>
      <p className="plan-summary">
        {plan.night
          ? <>Notte utile {hm(plan.night.start)}–{hm(plan.night.end)} · {plan.blocks.length} blocchi su {unique} oggetti · oggetti dai filtri attuali della tabella</>
          : 'Nessuna notte buia nelle prossime ore.'}
      </p>
      <p className="plan-hint">
        Prima gli oggetti che tramontano presto; seconde visite dopo almeno 45 minuti per allungare l'arco.
        Senza effemeridi caricate il moto è sconosciuto e le pose usano il massimo della camera:
        carica le effemeridi per pose e posizioni più precise. Dettagli in docs/PIANIFICAZIONE.md.
      </p>
      <ol className="plan-blocks">
        {plan.blocks.map((b) => (
          <li key={`${b.desig}-${b.visit}-${b.start.getTime()}`}>
            <span className="plan-time">{hm(b.start)}<small>{hm(b.end)}</small></span>
            <span className="plan-main">
              <span><code>{b.desig}</code>{b.visit > 1 && <span className="plan-visit">{b.visit}ª visita</span>}</span>
              <span className="plan-meta">alt {b.altitude}° · V {b.v ?? '—'} · {b.frames} × {b.exposureSec}s</span>
            </span>
            <span className="plan-actions">
              <button title="Centra la mappa" onClick={() => onCenter(b.ra, b.dec)}><FaCrosshairs /></button>
              <button title="Apri effemeridi" onClick={() => onEphemerides(b.desig)}><GiMoonOrbit /></button>
            </span>
          </li>
        ))}
      </ol>
      {Object.keys(reasons).length > 0 && (
        <details className="plan-excluded">
          <summary>Esclusi: {plan.excluded.length}</summary>
          {Object.entries(reasons).map(([reason, list]) => (
            <p key={reason}><strong>{reason}</strong>: {list.join(', ')}</p>
          ))}
        </details>
      )}
    </div>
  );
}
