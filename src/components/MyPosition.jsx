import React, { useEffect, useRef, useState } from 'react';
import { FaMapMarkerAlt, FaPlay, FaPause, FaQuestionCircle, FaCog, FaFilter, FaBook, FaMagic, FaGift, FaBell } from 'react-icons/fa';
import UTCDateTimePicker from './UTCDateTimePicker';
import './style/position.css';
import Modal from './common/Modal';
import ReferencesModal from './ReferencesModal';

import EphemMPCForm from './EphForm';
import Tabs from './common/Tabs';
import { getSetting } from '../persistence';
import { CONFIG_KEYS, DEFAULT_CAMERA_SAMPLING, DEFAULT_MAX_OFFSET_ARCSEC, DEFAULT_FOV_SIZE } from '../constants';
import { GiMoonOrbit } from 'react-icons/gi';

/** Convert decimal degrees to { deg, min, sec } (all non-negative) */
function degToDMS(degrees) {
  const d = Math.floor(degrees);
  const rem = (degrees - d) * 60;
  const m = Math.floor(rem);
  const s = parseFloat(((rem - m) * 60).toFixed(2));
  return { deg: d, min: m, sec: s };
}

/** Convert { deg, min, sec } to decimal degrees */
function dmsToDeg({ deg, min, sec }) {
  return (Number(deg) || 0) + (Number(min) || 0) / 60 + (Number(sec) || 0) / 3600;
}
const MyPosition = ({

  position,
  setPosition,
  setActiveHorizon,
  activeHorizon,
  horizonData,
  saveSettings,
  horizonHeight,
  setHorizonHeight,
  ephemParams,
  setEphemParam,
  time,
  setTime,
  autoUpdate,
  setAutoUpdate,
  refreshTime,
  setRefreshTime,
  showAsteroids = false,
  setShowAsteroids = () => {},
  cameraSampling,
  setCameraSampling = () => {},
  maxOffsetArcsec,
  setMaxOffsetArcsec = () => {},
  fovSize,
  setFovSize = () => {},
  onOpenWizard = () => {},
  onOpenNews,
  onOpenAlerts,
  alertsUnread = 0,
}) => {
  const [, setError] = useState(null);
        const [showReferencesModal, setShowReferencesModal] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [showEphemParamsForm, setShowEphemParamsForm] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuOpen]);
  const menuAction = (fn) => () => { setMenuOpen(false); fn(); };
  const observatoryLocked = Number(ephemParams?.Parallax) === 1;

  const savedCameraSampling = getSetting(CONFIG_KEYS.CAMERA_SAMPLING);
  const cameraSamplingValue = Number.isFinite(cameraSampling)
    ? cameraSampling
    : (Number.isFinite(savedCameraSampling) ? savedCameraSampling : DEFAULT_CAMERA_SAMPLING);
  const [cameraSamplingInput, setCameraSamplingInput] = useState(String(cameraSamplingValue));

  // FOV local DMS state
  const resolvedFov = (fovSize?.width != null && fovSize?.height != null) ? fovSize : DEFAULT_FOV_SIZE;
  const [fovWidthDMS, setFovWidthDMS] = useState(() => degToDMS(resolvedFov.width));
  const [fovHeightDMS, setFovHeightDMS] = useState(() => degToDMS(resolvedFov.height));

  // Sync local DMS when fovSize changes from outside
  useEffect(() => {
    if (fovSize?.width != null) setFovWidthDMS(degToDMS(fovSize.width));
    if (fovSize?.height != null) setFovHeightDMS(degToDMS(fovSize.height));
  }, [showEphemParamsForm, fovSize?.width, fovSize?.height]); // re-sync when modal opens

  const commitFovSize = () => {
    const w = dmsToDeg(fovWidthDMS);
    const h = dmsToDeg(fovHeightDMS);
    if (w > 0 && h > 0) {
      setFovSize({ width: w, height: h });
    }
  };

  useEffect(() => {
    setCameraSamplingInput(String(cameraSamplingValue));
  }, [cameraSamplingValue, showEphemParamsForm]);

  const commitCameraSampling = () => {
    const nextValue = parseFloat(cameraSamplingInput);
    if (Number.isFinite(nextValue) && nextValue > 0) {
      setCameraSampling(nextValue);
      setCameraSamplingInput(String(nextValue));
      return;
    }
    setCameraSampling(DEFAULT_CAMERA_SAMPLING);
    setCameraSamplingInput(String(DEFAULT_CAMERA_SAMPLING));
  };

  const getMyPosition = () => {
    if (!navigator.geolocation) {
      setError('Geolocation.');
      return;
    }

    setIsLoading(true);
    setError(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setPosition({ latitude, longitude });
        setIsLoading(false);
      },
      (err) => {
        setError(`Errore: ${err.message}`);
        setIsLoading(false);
      }
    );
  };

  // useEffect(() => {
  //   // Recupera la lista degli osservatori all'avvio
  //   fetchObservatories()
  //     .then(res => res.text())
  //     .then(html => setObservatories(parseObsCodes(html)))
  //     .catch(() => setObservatories([]));
  // }, []);
  // useEffect(() => {
  //   // Se selezionato un osservatorio, aggiorna coordinate e altitudine
  //   if (selectedObs) {
  //     const obs = observatories.find(o => o.code === selectedObs);
  //     if (obs) {
  //       setPosition({ latitude: obs.latitude, longitude: obs.longitude });
  //       setHorizonHeight(obs.altitude);
  //     }
  //   }
  // }, [selectedObs, observatories, setPosition, setHorizonHeight]);
  // div
  return (<>
    <div className="position-viewer">
      <div className="position-viewer-header">
        <button style={{
          // not like a button
          background: 'none',
          border: 'none',
          fontSize: '1rem',
          cursor: 'pointer',
        }}
        alt="Expand/Collapse position viewer"
        title={collapsed ? "Espandi pannello Posizione" : "Comprimi pannello Posizione"} onClick={() => setCollapsed(!collapsed)}>
          {collapsed ? '▼' : '▲'}
        </button>
        <h2>Posizione</h2>&nbsp;&nbsp;
        <div className="position-viewer-buttons">
          {onOpenAlerts && (
            <button
              className="bell-button"
              title={alertsUnread ? `Avvisi (beta): ${alertsUnread} da leggere` : 'Avvisi (beta)'}
              onClick={onOpenAlerts}
            >
              <FaBell />
              {alertsUnread > 0 && <span className="bell-count">{alertsUnread > 99 ? '99+' : alertsUnread}</span>}
            </button>
          )}
          <div className="help-menu" ref={menuRef}>
            <button
              title="Aiuto e configurazione"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className={menuOpen ? 'button-active' : ''}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <FaQuestionCircle />
            </button>
            {menuOpen && (
              <div className="help-menu-list" role="menu">
                <button role="menuitem" onClick={menuAction(onOpenWizard)}><FaMagic /> Configurazione guidata</button>
                <button role="menuitem" onClick={menuAction(() => setShowHelp(true))}><FaQuestionCircle /> Guida rapida</button>
                <button role="menuitem" onClick={menuAction(() => setShowReferencesModal(true))}><FaBook /> Risorse e riferimenti</button>
                {onOpenNews && <button role="menuitem" onClick={menuAction(onOpenNews)}><FaGift /> Novità</button>}
              </div>
            )}
          </div>
          <button className={showEphemParamsForm ? "button-active" : ""} title="Apri configurazioni posizione e camera"
        onClick={() => setShowEphemParamsForm(!showEphemParamsForm)}
        disabled={isLoading}>
          <FaCog />
        </button>
        <button title={isLoading ? "Recupero posizione corrente" : "Usa la posizione corrente"}
        onClick={getMyPosition}
        disabled={isLoading || observatoryLocked}>
          <FaMapMarkerAlt />
        </button>
        <button className={autoUpdate ? "button-active" : ""} title="Attiva o disattiva aggiornamento automatico"
        onClick={() => setAutoUpdate(!autoUpdate)}>
          {autoUpdate ? <FaPause /> : <FaPlay />}
        </button>
        </div>
      </div>
      {!collapsed && (<div className="position-viewer-content">
          <label>
            Lat :
            <input
              type="number"
              value={position?.latitude ?? ''}
              onChange={(e) => setPosition({ ...position, latitude: parseFloat(e.target.value) })}
              disabled={isLoading || observatoryLocked}
            />
          </label>
          <label>
            Lon :
            <input
              type="number"
              value={position?.longitude ?? ''}
              onChange={(e) => setPosition({ ...position, longitude: parseFloat(e.target.value) })}
              disabled={isLoading || observatoryLocked}
            />
          </label>
          <label>
            Hor (deg):
            <input
              type="number"
              value={horizonHeight ?? ''}
              onChange={(e) => setHorizonHeight(parseFloat(e.target.value))}
              disabled={isLoading}
            />
          </label>
          <label>
            Time (UTC):
            <UTCDateTimePicker
              className="time-picker"
              value={time}
              onChange={(newTime) => setTime(newTime)}
              disabled={isLoading}
            />
          </label>
          <label>
            Refresh:
            <select value={refreshTime} onChange={(e) => {
              setRefreshTime(e.target.value);
            }}>
              <option value={30000}>30s</option>
              <option value={60000}>1m</option>
              <option value={300000}>5m</option>
              <option value={600000}>10m</option>
            </select>


          </label>
        </div>)}
    </div>
    {
      <Modal open={showEphemParamsForm} onClose={() => {setShowEphemParamsForm(false)}}>
        <Tabs
          tabs={[
            {
              label: 'MPC Params',
              content: (
                <EphemMPCForm
                  params={ephemParams}
                  setParams={setEphemParam}
                  position={position}
                  setPosition={setPosition}
                />
              )
            },
            {
              label: 'Camera',
              content: (
                <div className="form-container">
                  <h1 className="form-title">Impostazioni Camera</h1>
                  <form className="form-grid">
                    <label className="form-label" title="Campionamento della camera in arcsec/pixel">
                      Cam (arcsec/px)
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={cameraSamplingInput}
                        onChange={(e) => setCameraSamplingInput(e.target.value)}
                        onBlur={commitCameraSampling}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitCameraSampling();
                          }
                        }}
                        className="form-input"
                      />
                    </label>
                  </form>
                  <div style={{ marginTop: '0.75rem' }}>
                    Formula per la massima esposizione: (sampling * 60) / motion, con motion in arcsec/min
                  </div>

                  <h2 className="form-title" style={{ marginTop: '1.25rem' }}>Campo Visivo</h2>
                  <div className="muted-note" style={{ marginBottom: '0.5rem' }}>
                    Il campo visivo della camera viene disegnato sulla mappa del cielo quando si visualizzano le effemeridi.
                  </div>
                  <form style={{ display: 'flex', flexWrap: 'wrap', gap: 12, width: '100%', boxSizing: 'border-box' }}>
                    <fieldset style={{ border: '1px solid #ccc', borderRadius: 4, padding: '0.5rem 0.75rem', flex: '1 1 160px', minWidth: 0, boxSizing: 'border-box' }}>
                      <legend style={{ fontSize: '0.85em' }}>Width</legend>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Degrees">
                          °
                          <input type="number" min="0" step="1" className="form-input"
                            value={fovWidthDMS.deg}
                            onChange={e => setFovWidthDMS(p => ({ ...p, deg: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Arcminutes">
                          ′
                          <input type="number" min="0" max="59" step="1" className="form-input"
                            value={fovWidthDMS.min}
                            onChange={e => setFovWidthDMS(p => ({ ...p, min: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Arcseconds">
                          ″
                          <input type="number" min="0" max="59.99" step="0.1" className="form-input"
                            value={fovWidthDMS.sec}
                            onChange={e => setFovWidthDMS(p => ({ ...p, sec: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                      </div>
                    </fieldset>
                    <fieldset style={{ border: '1px solid #ccc', borderRadius: 4, padding: '0.5rem 0.75rem', flex: '1 1 160px', minWidth: 0, boxSizing: 'border-box' }}>
                      <legend style={{ fontSize: '0.85em' }}>Height</legend>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Degrees">
                          °
                          <input type="number" min="0" step="1" className="form-input"
                            value={fovHeightDMS.deg}
                            onChange={e => setFovHeightDMS(p => ({ ...p, deg: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Arcminutes">
                          ′
                          <input type="number" min="0" max="59" step="1" className="form-input"
                            value={fovHeightDMS.min}
                            onChange={e => setFovHeightDMS(p => ({ ...p, min: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                        <label className="form-label" style={{ flex: 1, minWidth: 0 }} title="Arcseconds">
                          ″
                          <input type="number" min="0" max="59.99" step="0.1" className="form-input"
                            value={fovHeightDMS.sec}
                            onChange={e => setFovHeightDMS(p => ({ ...p, sec: e.target.value }))}
                            onBlur={commitFovSize}
                            onKeyDown={e => e.key === 'Enter' && commitFovSize()}
                          />
                        </label>
                      </div>
                    </fieldset>
                  </form>

                  <button style={{ marginTop: '0.75rem' }} onClick={() => {
                    setCameraSampling(DEFAULT_CAMERA_SAMPLING);
                    setCameraSamplingInput(String(DEFAULT_CAMERA_SAMPLING));
                    setMaxOffsetArcsec(DEFAULT_MAX_OFFSET_ARCSEC);
                    setFovSize(DEFAULT_FOV_SIZE);
                    setFovWidthDMS(degToDMS(DEFAULT_FOV_SIZE.width));
                    setFovHeightDMS(degToDMS(DEFAULT_FOV_SIZE.height));
                  }}>
                    Reset valori
                  </button>
                </div>
              )
            }
          ]}
        />
      </Modal>
    }
    {
      <Modal open={showHelp} onClose={() => { setShowHelp(false); }}>
        <div className="help-guide">
          <h2>Guida rapida</h2>

          <p className="help-wizard">
            Il modo più rapido per configurare posizione, cielo e strumento è la
            <button type="button" className="primary" onClick={() => { setShowHelp(false); onOpenWizard(); }}>
              <FaMagic /> Configurazione guidata
            </button>
            I passi qui sotto spiegano le stesse impostazioni a mano.
          </p>

          <section>
            <h3>Configurazione iniziale</h3>
            <ol>
              <li>
                Apri <span className="ui-ref"><FaCog /> Configurazioni</span> e, nella scheda <span className="ui-ref">MPC Params</span>,
                imposta il codice osservatorio MPC (<code>obscode</code>). In alternativa imposta Parallax
                su <em>custom coordinates</em> e inserisci le coordinate a mano.
              </li>
              <li>
                Nella scheda <span className="ui-ref">Camera</span> imposta i parametri richiesti: servono per il tempo massimo
                di esposizione e per il rettangolo mostrato sulle mappe delle effemeridi.
              </li>
              <li>
                Chiudi la finestra. Espandendo il pannello <span className="ui-ref">▼ Posizione</span> vedrai le coordinate
                inserite e potrai cambiare l'altezza dell'orizzonte.
              </li>
            </ol>
          </section>

          <section>
            <h3>Filtraggio e ordinamento</h3>
            <ol start={4}>
              <li>
                Filtra gli oggetti con il pulsante <span className="ui-ref"><FaFilter /> Filtri</span>.
                La tabella si ordina cliccando sulle intestazioni di colonna (per esempio <span className="ui-ref">Score</span>).
                I filtri sulla velocità media si applicano solo dopo aver caricato le effemeridi.
              </li>
            </ol>
          </section>

          <section>
            <h3>Effemeridi</h3>
            <ol start={5}>
              <li>
                Quando hai filtrato gli oggetti di interesse, premi <span className="ui-ref"><GiMoonOrbit /> Carica effemeridi</span> per
                scaricare le effemeridi di tutti gli oggetti in tabella.
              </li>
              <li>
                Clicca sul pulsante <span className="ui-ref"><GiMoonOrbit /></span> di una riga per aprire le effemeridi di quell'oggetto.
              </li>
              <li>
                Il tempo massimo di esposizione è già calcolato per ogni riga. Selezionando una riga delle effemeridi
                la mappa si centra sull'oggetto e mostra il campo visivo configurato.
              </li>
            </ol>
          </section>

          <p className="help-note">
            Tutte le impostazioni (posizione, camera, parametri, filtri) vengono salvate automaticamente
            e ripristinate alla visita successiva.
          </p>
        </div>

      </Modal>
    }

            <ReferencesModal open={showReferencesModal} onClose={() => setShowReferencesModal(false)} />
    </>

  );
};

export default MyPosition;