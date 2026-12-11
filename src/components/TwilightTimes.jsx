import React, { useId, useMemo } from 'react';
import { twilightTimes, TWILIGHTS } from '../planner/planner';

const hm = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

const OPTIONS = [
  ...TWILIGHTS.map((tw) => ({ value: tw.key, label: tw.key === 's' ? 'Dal tramonto' : tw.label, altitude: tw.altitude })),
  { value: 'x', label: 'Nessun limite', note: 'effemeridi anche col cielo chiaro; avvisi e Piano usano il nautico' },
];

const altitudeText = (a) => (a > -1 ? 'Sole sotto l’orizzonte' : `Sole a ${String(a).replace('-', '−')}°`);

/**
 * Choose "Da quando il cielo è buio" from a list that also shows, for each
 * choice, tonight's dark interval at this position in the device's time.
 */
export default function TwilightPicker({ value, onChange, latitude, longitude }) {
  const name = useId();
  const lat = Number(latitude);
  const lon = Number(longitude);
  const valid = latitude !== '' && latitude != null && longitude !== '' && longitude != null
    && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90;
  const times = useMemo(() => (valid ? twilightTimes(lat, lon, new Date()) : null), [valid, lat, lon]);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <fieldset className="twilight-picker">
      <legend>Da quando il cielo è buio</legend>
      {OPTIONS.map((o) => {
        const w = times?.[o.value];
        let when = '';
        if (o.value === 'x') when = o.note;
        else if (!times) when = altitudeText(o.altitude);
        else when = w ? `${hm(w.start)} → ${hm(w.end)}` : 'il Sole non scende così in basso';
        return (
          <label key={o.value} className={value === o.value ? 'selected' : ''}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="tp-label">
              {o.label}
              {o.value !== 'x' && <small>{altitudeText(o.altitude)}</small>}
            </span>
            <span className="tp-when">{when}</span>
          </label>
        );
      })}
      <span className="tp-caption">
        {times ? `Orari di stanotte per questa posizione, ora del dispositivo (${zone}).` : 'Gli orari compaiono quando la posizione è impostata.'}
        {' '}Vale per effemeridi, avvisi e Piano.
      </span>
    </fieldset>
  );
}
