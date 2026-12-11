


/**
 * MPCForm component
 *
 * Form to create a `params` object with the parameters required by the MPC WebCS service.
 *
 * @typedef {Object} MPCParams
 * @property {('a'|'j')} W - Object selection mode: 'a' = all objects, 'j' = selected objects only.
 * @property {number} mb - Lower limit for V magnitude.
 * @property {number} mf - Upper limit for V magnitude.
 * @property {number} dl - Minimum declination (degrees).
 * @property {number} du - Maximum declination (degrees).
 * @property {number} nl - Minimum NEO desirability score (%).
 * @property {number} nu - Maximum NEO desirability score (%).
 * @property {string} sort - Sorting parameter (MPC documentation not explicit).
 * @property {0|1|2} Parallax - Parallax type: 0 = geocentric, 1 = observatory code, 2 = custom coordinates.
 * @property {string} obscode - Observatory code (if Parallax = 1).
 * @property {string} long - Longitude in degrees (if Parallax = 2).
 * @property {string} lat - Latitude in degrees (if Parallax = 2).
 * @property {number} alt - Altitude in meters (if Parallax = 2).
 * @property {0|1|2|3} int - Ephemeris interval: 0 = 1h, 1 = 30min, 2 = 10min, 3 = 1min.
 * @property {number} start - Start offset in hours from now.
 * @property {('h'|'a'|'d')} raty - RA/Dec output format: 'h' = truncated sexagesimal, 'a' = full sexagesimal, 'd' = decimal.
 * @property {('s'|'m'|'h'|'d')} mot - Motion units: 's' = "/sec, 'm' = "/min, 'h' = "/hr, 'd' = °/day.
 * @property {('p'|'r'|'s')} dmot - Motion display mode: 'p' = total + direction, 'r' = RA/Dec separate, 's' = sky motions separate.
 * @property {('f'|'b')} out - Output type: 'f' = full, 'b' = brief.
 * @property {('x'|'s'|'c'|'n'|'a')} sun - Sun horizon suppression: 'x' = never, 's' = set/rise, 'c' = civil twilight, 'n' = nautical twilight, 'a' = astronomical twilight.
 * @property {number} oalt - Minimum altitude (degrees) for output suppression.
 */
import { DEFAULT_EPHEM_PARAMS } from '../constants';
import TwilightPicker from './TwilightTimes';
import './style/eph-form.css';
export default function EphemMPCForm({ params, setParams, position, setPosition }) {

  const handleChange = (e) => {
    const { name, value } = e.target;
    const parsed = isNaN(value) ? value : value === "" ? "" : Number(value);
    setParams((prev) => ({ ...prev, [name]: parsed }));
    // Custom coordinates typed here become the app position, so the map,
    // horizon, alerts and plan use them too (and they survive a reload).
    if (Number(params.Parallax) === 2 && ['lat', 'long', 'alt'].includes(name) && setPosition) {
      const next = { ...params, [name]: parsed };
      const lat = Number(next.lat);
      const lon = Number(next.long);
      if (next.lat !== '' && next.long !== '' && Number.isFinite(lat) && Number.isFinite(lon)
        && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        setPosition({ latitude: lat, longitude: lon, altitude: Number(next.alt) || 0 });
      }
    }
  };

  const coordsOff = Number(params.Parallax) !== 2;
  return (
    <div className="form-container">
      <form className="form-grid" onSubmit={(e) => e.preventDefault()}>
        <label className="form-label" title="Da dove si calcolano le effemeridi">
          Posizione (Parallax)
          <select name="Parallax" value={params.Parallax} onChange={handleChange} className="form-select">
            <option value={0}>Geocentrica</option>
            <option value={1}>Codice osservatorio MPC</option>
            <option value={2}>Coordinate personalizzate</option>
          </select>
        </label>
        <label className="form-label" title="Codice osservatorio MPC (se Posizione = codice)">
          Codice osservatorio (obscode)
          <input type="text" name="obscode" value={params.obscode} onChange={handleChange} className="form-input" disabled={Number(params.Parallax) !== 1} />
        </label>
        <label className="form-label" title="Longitudine in gradi, est positivo (se Posizione = coordinate)">
          Longitudine (long)
          <input type="text" name="long" value={params.long} onChange={handleChange} className="form-input" disabled={coordsOff} />
        </label>
        <label className="form-label" title="Latitudine in gradi, nord positivo (se Posizione = coordinate)">
          Latitudine (lat)
          <input type="text" name="lat" value={params.lat} onChange={handleChange} className="form-input" disabled={coordsOff} />
        </label>
        <label className="form-label" title="Quota in metri (se Posizione = coordinate)">
          Quota m (alt)
          <input type="number" name="alt" value={params.alt} onChange={handleChange} className="form-input" disabled={coordsOff} />
        </label>
        <label className="form-label" title="Passo tra una riga di effemeride e la successiva. Con 1 minuto il MPC copre poco tempo: utile solo durante l'osservazione.">
          Intervallo (int)
          <select name="int" value={params.int} onChange={handleChange} className="form-select">
            <option value={0}>1 ora</option>
            <option value={1}>30 minuti</option>
            <option value={2}>10 minuti</option>
            <option value={3}>1 minuto</option>
          </select>
        </label>
        <label className="form-label" title="Le effemeridi partono tra questo numero di ore da adesso">
          Inizio tra ore (start)
          <input type="number" name="start" min="0" value={params.start} onChange={handleChange} className="form-input" />
        </label>
        <label className="form-label" title="Il MPC omette le righe con l'oggetto più basso di così">
          Altezza minima ° (oalt)
          <input type="number" name="oalt" value={params.oalt} onChange={handleChange} className="form-input" />
        </label>
      </form>
      <TwilightPicker
        value={params.sun}
        onChange={(sun) => setParams((prev) => ({ ...prev, sun }))}
        latitude={position?.latitude}
        longitude={position?.longitude}
      />

      <details className="form-locked">
        <summary>Parametri fissi</summary>
        <p className="muted-note">Questi valori sono fissati dall'app e non si possono cambiare:</p>
        <dl>
          <dt>Formato coordinate e moto <code>raty={params.raty} mot={params.mot} dmot={params.dmot} out={params.out}</code></dt>
          <dd>La lettura delle effemeridi e il calcolo del tempo massimo di esposizione dipendono da questi formati.</dd>
          <dt>Limiti V, declinazione, score <code>mb={params.mb} mf={params.mf} dl={params.dl} du={params.du} nl={params.nl} nu={params.nu}</code></dt>
          <dd>Lo fanno già i filtri della tabella: attivarli qui nasconderebbe righe senza un motivo visibile.</dd>
          <dt>Selezione e ordinamento <code>W={params.W} sort={params.sort}</code></dt>
          <dd>L'app chiede al MPC solo gli oggetti selezionati, nel suo ordine.</dd>
        </dl>
      </details>
      <details className="form-locked">
        <summary>Parametri inviati al MPC</summary>
        <pre className="form-pre">{JSON.stringify(params, null, 2)}</pre>
      </details>
      <button type="button" onClick={() => setParams(DEFAULT_EPHEM_PARAMS)}>Ripristina i valori predefiniti</button>
    </div>
  );
}


