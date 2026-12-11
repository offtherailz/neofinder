import React, { useMemo } from 'react';
import { twilightTimes, TWILIGHTS } from '../planner/planner';

const hm = (d) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

/**
 * Tonight's dark-sky intervals for each twilight, in the device's local time,
 * with the selected one highlighted. "x" (no limit) highlights nautical,
 * which is what alerts and the plan use in that case.
 */
export default function TwilightTimes({ latitude, longitude, selected }) {
  const lat = Number(latitude);
  const lon = Number(longitude);
  const valid = latitude !== '' && longitude !== '' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90;
  const times = useMemo(() => (valid ? twilightTimes(lat, lon, new Date()) : null), [valid, lat, lon]);
  if (!times) return null;
  const effective = selected === 'x' ? 'n' : selected;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="twilight-times">
      <span className="twilight-caption">Stanotte qui, Sole sotto la soglia (ora del dispositivo, {zone}):</span>
      <table>
        <tbody>
          {TWILIGHTS.map((tw) => {
            const w = times[tw.key];
            return (
              <tr key={tw.key} className={tw.key === effective ? 'selected' : ''}>
                <th scope="row">{tw.label}</th>
                <td>{w ? `dalle ${hm(w.start)} alle ${hm(w.end)}` : 'il Sole non scende così in basso'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
