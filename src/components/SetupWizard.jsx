import React, { useEffect, useMemo, useState } from 'react';
import { FaMapMarkerAlt, FaSearch, FaCheck } from 'react-icons/fa';
import { loadObsCodes, searchObsCodes, nearbyObsCodes, samplingFromInstrument } from '../utils/obscodes';
import TwilightTimes from './TwilightTimes';
import './style/wizard.css';

const STEPS = ['Dove osservi', 'Il tuo cielo', 'Strumento', 'Cosa riesci a prendere', 'Riepilogo'];

export const TWILIGHT_OPTIONS = [
  { value: 'x', label: 'Nessun limite nelle effemeridi' },
  { value: 's', label: 'Dal tramonto all\'alba' },
  { value: 'c', label: 'Crepuscolo civile (Sole −6°)' },
  { value: 'n', label: 'Crepuscolo nautico (Sole −12°)' },
  { value: 'a', label: 'Crepuscolo astronomico (Sole −18°)' },
];

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? undefined : Number(v));
const fmt = (v, digits = 2) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(digits).replace('.', ','));

/**
 * Builds the wizard's starting values from the current app settings,
 * so reopening it shows what is configured now.
 */
export function wizardDraftFromSettings({ position, ephemParams, horizonHeight, cameraSampling, fovSize, maxOffsetArcsec, filter, instrument, firstRun }) {
  const usesCode = Number(ephemParams?.Parallax) === 1 && ephemParams?.obscode && String(ephemParams.obscode) !== '500';
  const sampling = cameraSampling;
  return {
    mode: usesCode ? 'obscode' : 'coords',
    obscode: usesCode ? String(ephemParams.obscode) : '',
    obsName: instrument?.obsName ?? '',
    latitude: position?.latitude ?? '',
    longitude: position?.longitude ?? '',
    altitude: position?.altitude ?? '',
    horizonHeight: horizonHeight > 0 ? horizonHeight : 20,
    // first run: suggest nautical; afterwards show what is configured
    sun: firstRun && (ephemParams?.sun ?? 'x') === 'x' ? 'n' : (ephemParams?.sun ?? 'n'),
    instrumentMode: instrument?.focal ? 'specs' : 'direct',
    focal: instrument?.focal ?? '',
    pixel: instrument?.pixel ?? '',
    sensorW: instrument?.sensorW ?? '',
    sensorH: instrument?.sensorH ?? '',
    sampling: sampling ?? '',
    fovWArcmin: fovSize?.width != null ? +(fovSize.width * 60).toFixed(1) : '',
    fovHArcmin: fovSize?.height != null ? +(fovSize.height * 60).toFixed(1) : '',
    maxOffsetArcsec: maxOffsetArcsec ?? 10,
    vMax: filter?.vMax ?? '',
    speedMax: filter?.speedMax ?? '',
    scoreMin: filter?.scoreMin ?? '',
    notSeenMax: filter?.notSeenMax ?? '',
    noteS: filter?.noteS ?? true,
    noteB: filter?.noteB ?? true,
    notePCCP: filter?.notePCCP ?? true,
    createAlert: false,
  };
}

/** Sampling (arcsec/px) and field (degrees) implied by the draft. */
export function deriveInstrument(d) {
  if (d.instrumentMode === 'specs') {
    const sampling = samplingFromInstrument(d.pixel, d.focal);
    const w = num(d.sensorW);
    const h = num(d.sensorH);
    return {
      sampling,
      fovW: sampling && w ? (w * sampling) / 3600 : undefined,
      fovH: sampling && h ? (h * sampling) / 3600 : undefined,
    };
  }
  return {
    sampling: num(d.sampling),
    fovW: num(d.fovWArcmin) != null ? num(d.fovWArcmin) / 60 : undefined,
    fovH: num(d.fovHArcmin) != null ? num(d.fovHArcmin) / 60 : undefined,
  };
}

export default function SetupWizard({ open, initialDraft, onApply, onClose }) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState(initialDraft);
  const [obsList, setObsList] = useState(null);
  const [obsError, setObsError] = useState(null);
  const [query, setQuery] = useState('');
  const [gpsMessage, setGpsMessage] = useState(null);

  useEffect(() => {
    if (open) {
      setStep(0);
      setD(initialDraft);
      setQuery('');
      setGpsMessage(null);
    }
    // only when the wizard is (re)opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || obsList) return;
    loadObsCodes().then(setObsList).catch((e) => setObsError(e.message));
  }, [open, obsList]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(() => searchObsCodes(obsList, query), [obsList, query]);
  const nearby = useMemo(
    () => (d.mode === 'obscode' && d.obscode ? nearbyObsCodes(obsList, d.latitude, d.longitude, 25, d.obscode).slice(0, 8) : []),
    [obsList, d.mode, d.obscode, d.latitude, d.longitude]
  );
  const instr = deriveInstrument(d);
  const set = (field) => (e) => setD((prev) => ({ ...prev, [field]: e.target.value }));

  if (!open) return null;

  const pickObservatory = (o) => {
    setD((prev) => ({ ...prev, obscode: o.code, obsName: o.name, latitude: o.latitude, longitude: o.longitude }));
    setQuery('');
  };

  const useGps = () => {
    if (!navigator.geolocation || !window.isSecureContext) {
      setGpsMessage('La posizione del dispositivo è disponibile solo in HTTPS. Inserisci le coordinate a mano.');
      return;
    }
    setGpsMessage('Recupero posizione…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setD((prev) => ({
          ...prev,
          latitude: +pos.coords.latitude.toFixed(5),
          longitude: +pos.coords.longitude.toFixed(5),
          altitude: pos.coords.altitude != null ? Math.round(pos.coords.altitude) : prev.altitude,
        }));
        setGpsMessage(null);
      },
      (err) => setGpsMessage(`Posizione non disponibile: ${err.message}`),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  const locationOk = d.mode === 'obscode'
    ? /^[A-Z0-9]{3}$/i.test(String(d.obscode))
    : num(d.latitude) != null && num(d.longitude) != null
      && Math.abs(num(d.latitude)) <= 90 && Math.abs(num(d.longitude)) <= 180;
  const canNext = step !== 0 || locationOk;
  const isLast = step === STEPS.length - 1;

  const finish = () => onApply({ ...d, derived: instr });

  return (
    <div className="my-modal wizard-backdrop">
      <div className="modal-panel wizard" role="dialog" aria-modal="true" aria-labelledby="wizard-title">
        <button className="modal-close" onClick={onClose} title="Chiudi" aria-label="Chiudi">×</button>
        <h2 id="wizard-title">Configurazione guidata</h2>

        <ol className="wizard-steps">
          {STEPS.map((label, i) => (
            <li key={label} className={i === step ? 'current' : i < step ? 'done' : ''}>
              <button type="button" onClick={() => (i <= step || locationOk) && setStep(i)} disabled={i > step && !locationOk}>
                <span className="dot">{i < step ? <FaCheck /> : i + 1}</span>
                <span className="label">{label}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="wizard-body">
          {step === 0 && (
            <>
              <p className="wizard-lead">Serve per calcolare cosa è sopra il tuo orizzonte e per chiedere al MPC le effemeridi giuste.</p>
              <div className="segmented">
                <button type="button" className={d.mode === 'obscode' ? 'active' : ''} onClick={() => setD({ ...d, mode: 'obscode' })}>
                  Ho un codice osservatorio MPC
                </button>
                <button type="button" className={d.mode === 'coords' ? 'active' : ''} onClick={() => setD({ ...d, mode: 'coords' })}>
                  Uso le mie coordinate
                </button>
              </div>

              {d.mode === 'obscode' ? (
                <>
                  <label className="wizard-field">
                    Cerca per codice o per nome
                    <span className="search-input">
                      <FaSearch />
                      <input
                        autoFocus
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder="es. K78, La Spezia, Viseggi"
                      />
                    </span>
                  </label>
                  {obsError && <p className="wizard-error">Elenco osservatori non disponibile ({obsError}). Puoi scrivere il codice qui sotto.</p>}
                  {!obsList && !obsError && query && <p className="wizard-hint">Carico l'elenco del MPC…</p>}
                  {results.length > 0 && (
                    <ul className="obs-results">
                      {results.map((o) => (
                        <li key={o.code}>
                          <button type="button" onClick={() => pickObservatory(o)}>
                            <code>{o.code}</code>
                            <span>{o.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="wizard-row">
                    <label className="wizard-field narrow">
                      Codice
                      <input value={d.obscode} maxLength={3} onChange={(e) => setD({ ...d, obscode: e.target.value.toUpperCase(), obsName: '' })} />
                    </label>
                    {d.obsName && (
                      <p className="wizard-picked">
                        <FaCheck /> {d.obsName}
                        {num(d.latitude) != null && <> · {fmt(d.latitude, 3)}°, {fmt(d.longitude, 3)}°</>}
                      </p>
                    )}
                  </div>
                  {nearby.length > 0 && !query && (
                    <div className="obs-nearby">
                      <span className="wizard-hint">Altri osservatori entro 25 km:</span>
                      <ul className="obs-results">
                        {nearby.map((o) => (
                          <li key={o.code}>
                            <button type="button" onClick={() => pickObservatory(o)}>
                              <code>{o.code}</code>
                              <span>{o.name}</span>
                              <span className="obs-km">{fmt(o.km, 1)} km</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="wizard-row">
                    <label className="wizard-field">
                      Latitudine (°, nord positivo)
                      <input type="number" step="any" value={d.latitude} onChange={set('latitude')} placeholder="es. 44.10" />
                    </label>
                    <label className="wizard-field">
                      Longitudine (°, est positivo)
                      <input type="number" step="any" value={d.longitude} onChange={set('longitude')} placeholder="es. 9.82" />
                    </label>
                    <label className="wizard-field narrow">
                      Quota (m)
                      <input type="number" step="1" value={d.altitude} onChange={set('altitude')} placeholder="facoltativa" />
                    </label>
                  </div>
                  <button type="button" onClick={useGps}><FaMapMarkerAlt /> Usa la posizione del dispositivo</button>
                  {gpsMessage && <p className="wizard-hint">{gpsMessage}</p>}
                </>
              )}
            </>
          )}

          {step === 1 && (
            <>
              <p className="wizard-lead">Da quale altezza in su vedi il cielo, e da quando inizia la tua notte utile.</p>
              <label className="wizard-field">
                Altezza minima sull'orizzonte: <strong>{d.horizonHeight}°</strong>
                <input type="range" min="0" max="60" step="1" value={d.horizonHeight} onChange={set('horizonHeight')} />
                <span className="wizard-hint">Sotto questa altezza gli oggetti non vengono considerati osservabili. Tipico: 15–25°.</span>
              </label>
              <label className="wizard-field">
                Da quando il cielo è buio
                <select value={d.sun} onChange={set('sun')}>
                  {TWILIGHT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <span className="wizard-hint">Vale per le effemeridi (il MPC omette gli orari col cielo ancora chiaro), per gli avvisi (niente avvisi col cielo chiaro) e per inizio e fine della notte nel Piano. Nautico va bene per oggetti luminosi, astronomico per i deboli. Con “nessun limite” avvisi e Piano usano il nautico.</span>
              </label>
              <TwilightTimes latitude={d.latitude} longitude={d.longitude} selected={d.sun} />
            </>
          )}

          {step === 2 && (
            <>
              <p className="wizard-lead">Serve per il tempo massimo di esposizione e per il rettangolo del campo sulle mappe.</p>
              <div className="segmented">
                <button type="button" className={d.instrumentMode === 'specs' ? 'active' : ''} onClick={() => setD({ ...d, instrumentMode: 'specs' })}>
                  Dalla scheda tecnica
                </button>
                <button type="button" className={d.instrumentMode === 'direct' ? 'active' : ''} onClick={() => setD({ ...d, instrumentMode: 'direct' })}>
                  Conosco campionamento e campo
                </button>
              </div>
              {d.instrumentMode === 'specs' ? (
                <div className="wizard-grid">
                  <label className="wizard-field">Focale effettiva (mm)<input type="number" step="any" value={d.focal} onChange={set('focal')} placeholder="es. 1000" /></label>
                  <label className="wizard-field">Dimensione pixel (µm)<input type="number" step="any" value={d.pixel} onChange={set('pixel')} placeholder="es. 3.76" /></label>
                  <label className="wizard-field">Pixel in larghezza<input type="number" step="1" value={d.sensorW} onChange={set('sensorW')} placeholder="es. 6248" /></label>
                  <label className="wizard-field">Pixel in altezza<input type="number" step="1" value={d.sensorH} onChange={set('sensorH')} placeholder="es. 4176" /></label>
                </div>
              ) : (
                <div className="wizard-grid">
                  <label className="wizard-field">Campionamento (″/pixel)<input type="number" step="any" value={d.sampling} onChange={set('sampling')} placeholder="es. 1.05" /></label>
                  <label className="wizard-field">Campo, larghezza (′)<input type="number" step="any" value={d.fovWArcmin} onChange={set('fovWArcmin')} placeholder="es. 42" /></label>
                  <label className="wizard-field">Campo, altezza (′)<input type="number" step="any" value={d.fovHArcmin} onChange={set('fovHArcmin')} placeholder="es. 35" /></label>
                </div>
              )}
              <label className="wizard-field">
                Spostamento massimo durante una posa (″)
                <input type="number" step="0.5" min="0.5" value={d.maxOffsetArcsec} onChange={set('maxOffsetArcsec')} />
                <span className="wizard-hint">Da qui si calcola il tempo massimo di esposizione per ogni riga delle effemeridi.</span>
              </label>
              <div className="wizard-result">
                <span>Campionamento <strong>{fmt(instr.sampling)}″/px</strong></span>
                <span>Campo <strong>{instr.fovW ? fmt(instr.fovW * 60, 1) : '—'}′ × {instr.fovH ? fmt(instr.fovH * 60, 1) : '—'}′</strong></span>
                <span>Spostamento <strong>{instr.sampling && num(d.maxOffsetArcsec) ? fmt(num(d.maxOffsetArcsec) / instr.sampling, 1) : '—'} px</strong></span>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="wizard-lead">Diventano il filtro della tabella: vedi solo quello che il tuo strumento può davvero prendere. Un campo vuoto non filtra niente.</p>
              <div className="wizard-grid">
                <label className="wizard-field">
                  Magnitudine limite (V massima)
                  <input type="number" step="0.1" value={d.vMax} onChange={set('vMax')} placeholder="nessun limite" />
                  <span className="wizard-hint">L'oggetto più debole che riesci a rilevare, per esempio 20.</span>
                </label>
                <label className="wizard-field">
                  Moto massimo (″/min)
                  <input type="number" step="any" value={d.speedMax} onChange={set('speedMax')} placeholder="nessun limite" />
                  <span className="wizard-hint">Per esempio 15. Si applica dopo aver caricato le effemeridi.</span>
                </label>
                <label className="wizard-field">
                  Score minimo
                  <input type="number" step="1" min="0" max="100" value={d.scoreMin} onChange={set('scoreMin')} placeholder="nessun limite" />
                  <span className="wizard-hint">Probabilità che sia un NEO, da 0 a 100: per esempio 65.</span>
                </label>
                <label className="wizard-field">
                  Non osservato da al massimo (giorni)
                  <input type="number" step="0.1" min="0" value={d.notSeenMax} onChange={set('notSeenMax')} placeholder="nessun limite" />
                  <span className="wizard-hint">Per esempio 2. Più tempo passa dall'ultima osservazione, più cresce l'incertezza sulla posizione.</span>
                </label>
              </div>
              <fieldset className="wizard-notes">
                <legend>Oggetti con note del MPC</legend>
                <label>
                  <input type="checkbox" checked={d.noteS} onChange={() => setD({ ...d, noteS: !d.noteS })} />
                  <span><strong>S</strong> · forse in orbita geocentrica, potrebbe essere rimosso presto</span>
                </label>
                <label>
                  <input type="checkbox" checked={d.noteB} onChange={() => setD({ ...d, noteB: !d.noteB })} />
                  <span><strong>B</strong> · tracklet dubbio o orbita non riuscita: l'effemeride può essere sbagliata</span>
                </label>
                <label>
                  <input type="checkbox" checked={d.notePCCP} onChange={() => setD({ ...d, notePCCP: !d.notePCCP })} />
                  <span><strong>PCCP</strong> · possibile cometa</span>
                </label>
                <span className="wizard-hint">Togli la spunta per nasconderli dalla tabella.</span>
              </fieldset>
            </>
          )}

          {step === 4 && (
            <dl className="wizard-summary">
              <dt>Posizione</dt>
              <dd>
                {d.mode === 'obscode'
                  ? <>Osservatorio <code>{d.obscode}</code>{d.obsName && ` · ${d.obsName}`}</>
                  : <>{fmt(num(d.latitude), 4)}°, {fmt(num(d.longitude), 4)}°{num(d.altitude) != null && ` · ${d.altitude} m`}</>}
                <button type="button" className="link-btn" onClick={() => setStep(0)}>modifica</button>
              </dd>
              <dt>Cielo</dt>
              <dd>
                Sopra {d.horizonHeight}° · {TWILIGHT_OPTIONS.find((o) => o.value === d.sun)?.label}
                <button type="button" className="link-btn" onClick={() => setStep(1)}>modifica</button>
              </dd>
              <dt>Strumento</dt>
              <dd>
                {fmt(instr.sampling)}″/px · campo {instr.fovW ? fmt(instr.fovW * 60, 1) : '—'}′ × {instr.fovH ? fmt(instr.fovH * 60, 1) : '—'}′ · spostamento max {fmt(num(d.maxOffsetArcsec), 1)}″
                <button type="button" className="link-btn" onClick={() => setStep(2)}>modifica</button>
              </dd>
              <dt>Avvisi</dt>
              <dd>
                <label className="wizard-check">
                  <input type="checkbox" checked={d.createAlert} onChange={() => setD({ ...d, createAlert: !d.createAlert })} />
                  Avvisami quando compare qualcosa che posso prendere, o sta per sorgere
                </label>
              </dd>
              <dt>Filtro</dt>
              <dd>
                {[
                  num(d.vMax) != null && `V ≤ ${d.vMax}`,
                  num(d.speedMax) != null && `moto ≤ ${d.speedMax}″/min`,
                  num(d.scoreMin) != null && `score ≥ ${d.scoreMin}`,
                  num(d.notSeenMax) != null && `visto negli ultimi ${d.notSeenMax} g`,
                  !d.noteS && 'senza S',
                  !d.noteB && 'senza B',
                  !d.notePCCP && 'senza PCCP',
                  `sopra ${d.horizonHeight}°`,
                ].filter(Boolean).join(' · ')}
                <button type="button" className="link-btn" onClick={() => setStep(3)}>modifica</button>
              </dd>
            </dl>
          )}
        </div>

        <div className="wizard-footer">
          {step > 0 ? <button type="button" onClick={() => setStep(step - 1)}>Indietro</button> : <span />}
          <div className="wizard-footer-right">
            {isLast
              ? <button type="button" className="primary" onClick={finish}><FaCheck /> Salva configurazione</button>
              : <button type="button" className="primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Avanti</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
