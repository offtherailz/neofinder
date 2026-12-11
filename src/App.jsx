import React, { useState, useEffect, useMemo, useRef } from 'react';
import './App.css';
import AladinMainMap from './components/AladinMainMap';
import MyPosition from './components/MyPosition';
import { applyAsteroidsFilter, getVirtualHorizonByAltitude } from './utils/utils';
import NeocpAsteroidsTable from './components/AsteroidsTable';
import { fetchAsteroids, fetchEphemerides } from './api/neocp';
import { ephemParamsKey, restoreEphemerides, storeEphemerides } from './ephemCache';
import { getSetting, saveSetting } from './persistence';
import { CONFIG_KEYS, DEFAULT_CAMERA_SAMPLING, DEFAULT_EPHEM_PARAMS, DEFAULT_MAX_OFFSET_ARCSEC, DEFAULT_FOV_SIZE } from './constants';
import Sidebar from './components/common/SideBar';
import EphemTable from './components/EphemTable';
import SetupWizard, { wizardDraftFromSettings } from './components/SetupWizard';
import { geodeticLatitude } from './utils/obscodes';
import useUpdateCheck from './hooks/useUpdateCheck';
import CHANGELOG from './changelog';
import Modal from './components/common/Modal';
import { FaSyncAlt, FaGift, FaBell, FaListOl } from 'react-icons/fa';
import useAlerts from './alerts/useAlerts';
import AlertsPanel from './components/AlertsPanel';
import PlanPanel from './components/PlanPanel';
import logo from './logo192.png';

const HORIZON_RESOLUTION = 360; // points
const DEFAULT_TIME_UPDATE_INTERVAL = 60000;
const OBS_CODES_LEGACY_URL = "https://minorplanetcenter.net/iau/lists/ObsCodes.html";

const parseLegacyObsLine = (text, code) => {
  const line = text
    .split(/\r?\n/)
    .find((row) => row.slice(0, 3).toUpperCase() === code);
  if (!line) {
    return null;
  }

  const longitude = line.slice(4, 13).trim();
  const rhocosphi = line.slice(13, 21).trim();
  const rhosinphi = line.slice(21, 30).trim();
  const name = line.slice(30).trim();

  if (!Number.isFinite(Number(longitude)) || !Number.isFinite(Number(rhocosphi)) || !Number.isFinite(Number(rhosinphi))) {
    return null;
  }

  return {
    obscode: code,
    longitude,
    rhocosphi,
    rhosinphi,
    name,
  };
};

function App() {
  // position and time
  const [position, setPosition] = useState(() => {
    return getSetting(CONFIG_KEYS.SAVED_POSITION) || null;
  });
  const [autoUpdate, setAutoUpdate] = useState(() => {
    return getSetting(CONFIG_KEYS.AUTO_UPDATE) ?? true;
  });
  const [time, setTime] = useState(new Date());
  const [refreshTime, setRefreshTime] = useState(() => {
    return getSetting(CONFIG_KEYS.REFRESH_TIME) ?? DEFAULT_TIME_UPDATE_INTERVAL;
  });

  // horizon activation an height
  const [activeHorizon, setActiveHorizon] = useState(() => {
    return getSetting(CONFIG_KEYS.ACTIVE_HORIZON) ?? true;
  });
  const [horizonData, setHorizonData] = useState();
  const [horizonHeight, setHorizonHeight] = useState(() => {
    const savedHeight = getSetting(CONFIG_KEYS.HORIZON_HEIGHT);
    return savedHeight !== null ? savedHeight : 0; // default to 0 degrees
  }); // in degrees

  // asteroids
  const [asteroids, setAsteroids] = useState();
  const [neocpUpdatedAt, setNeocpUpdatedAt] = useState(null);
  const [loadingAsteroids, setLoadingAsteroids] = useState(false);
  const [showAsteroids, setShowAsteroids] = useState(() => {
    return getSetting(CONFIG_KEYS.SHOW_ASTEROIDS) ?? true
    });
  const [refreshAsteroids, setRefreshAsteroids] = useState(false);
  const [selectedAsteroids, setSelectedAsteroids] = useState(new Set());
  const [ephemerids, setEphemerids] = useState({});
  const [ephemParams, setEphemParam] = useState(() => {
    return getSetting(CONFIG_KEYS.EPHEM_PARAMS) ?? DEFAULT_EPHEM_PARAMS; // TODO: set form data
  });
  const positionSyncingEphemParams = useRef(false);
  const observatoriesByCodeRef = useRef(new Map());
  const legacyObsTextRef = useRef(null);
  const legacyObsRequestRef = useRef(null);
  // When position changes, update ephemParams to use observer's real coordinates (Parallax=2)
  useEffect(() => {
    if (position?.latitude != null && position?.longitude != null) {
      positionSyncingEphemParams.current = true;
      // 5 decimals is about 1 m: enough, and readable in the settings.
      // Keep what the person typed when it already matches (no jumping input).
      const near = (typed, value) => typed !== '' && typed != null && Math.abs(Number(typed) - value) < 5e-6;
      setEphemParam(prev => ({
        ...prev,
        lat: near(prev.lat, position.latitude) ? prev.lat : +Number(position.latitude).toFixed(5),
        long: near(prev.long, position.longitude) ? prev.long : +Number(position.longitude).toFixed(5),
        alt: position.altitude ?? 0,
      }));
    }
  }, [position]);
  const [cameraSampling, setCameraSampling] = useState(() => {
    return getSetting(CONFIG_KEYS.CAMERA_SAMPLING) ?? DEFAULT_CAMERA_SAMPLING;
  });
  const [maxOffsetArcsec, setMaxOffsetArcsec] = useState(() => {
    return getSetting(CONFIG_KEYS.MAX_OFFSET_ARCSEC) ?? DEFAULT_MAX_OFFSET_ARCSEC;
  });
  const [fovSize, setFovSize] = useState(() => {
    return getSetting(CONFIG_KEYS.FOV_SIZE) ?? DEFAULT_FOV_SIZE;
  });
  useEffect(() => {
    saveSetting(CONFIG_KEYS.FOV_SIZE, fovSize);
  }, [fovSize]);
  useEffect(() => {
    if (position) {
      saveSetting(CONFIG_KEYS.SAVED_POSITION, position);
    }
  }, [position]);
  useEffect(() => {
    if (horizonHeight !== null && horizonHeight !== undefined && !Number.isNaN(horizonHeight)) {
      saveSetting(CONFIG_KEYS.HORIZON_HEIGHT, horizonHeight);
    }
  }, [horizonHeight]);
  useEffect(() => {
    saveSetting(CONFIG_KEYS.ACTIVE_HORIZON, activeHorizon);
  }, [activeHorizon]);
  useEffect(() => {
    if (positionSyncingEphemParams.current) {
      positionSyncingEphemParams.current = false;
      return;
    }
    saveSetting(CONFIG_KEYS.EPHEM_PARAMS, ephemParams);
  }, [ephemParams]);
  useEffect(() => {
    if (Number(ephemParams?.Parallax) !== 1) {
      return;
    }

    const code = String(ephemParams?.obscode ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{3}$/.test(code)) {
      return;
    }

    let isCancelled = false;
    const normalizeLongitude = (lonEast) => {
      return ((lonEast + 180) % 360 + 360) % 360 - 180;
    };
    const applyObservatory = (obs) => {
      if (isCancelled || !obs) {
        return;
      }
      const longitudeEast = Number(obs.longitude);
      const rhoCosPhi = Number(obs.rhocosphi);
      const rhoSinPhi = Number(obs.rhosinphi);
      if (!Number.isFinite(longitudeEast) || !Number.isFinite(rhoCosPhi) || !Number.isFinite(rhoSinPhi)) {
        return;
      }
      const latitude = geodeticLatitude(rhoCosPhi, rhoSinPhi);
      const longitude = normalizeLongitude(longitudeEast);
      setPosition((prev) => {
        const prevAltitude = prev?.altitude ?? 0;
        if (prev?.latitude === latitude && prev?.longitude === longitude) {
          return prev;
        }
        return {
          latitude,
          longitude,
          altitude: prevAltitude,
        };
      });
    };

    const getLegacyObsText = async () => {
      if (legacyObsTextRef.current) {
        return legacyObsTextRef.current;
      }
      if (!legacyObsRequestRef.current) {
        legacyObsRequestRef.current = fetch(OBS_CODES_LEGACY_URL)
          .then((res) => {
            if (!res.ok) {
              throw new Error(`Unable to fetch legacy obs list: ${res.status}`);
            }
            return res.text();
          })
          .then((text) => {
            legacyObsTextRef.current = text;
            return text;
          })
          .finally(() => {
            legacyObsRequestRef.current = null;
          });
      }
      return legacyObsRequestRef.current;
    };

    const loadObservatory = async () => {
      try {
        if (observatoriesByCodeRef.current.has(code)) {
          applyObservatory(observatoriesByCodeRef.current.get(code));
          return;
        }

        const legacyText = await getLegacyObsText();
        const obs = parseLegacyObsLine(legacyText, code);

        if (obs?.obscode) {
          observatoriesByCodeRef.current.set(String(obs.obscode).toUpperCase(), obs);
        }
        applyObservatory(obs);
      } catch (err) {
        console.warn('Unable to resolve observatory code', err);
      }
    };

    loadObservatory();
    return () => {
      isCancelled = true;
    };
  }, [ephemParams?.Parallax, ephemParams?.obscode]);
  const [filter, setFilter] = useState(() => {
    return getSetting(CONFIG_KEYS.FILTER) || {};
  });
  useEffect(() => {
    saveSetting(CONFIG_KEYS.FILTER, filter);
  }, [filter]);
  useEffect(() => {
    const interval = setInterval(() => {
      if (autoUpdate) {
        setTime(new Date());
        setRefreshAsteroids(!refreshAsteroids);
      }
    }, refreshTime);
    return () => clearInterval(interval);
  }, [autoUpdate, refreshTime, refreshAsteroids]);



  // load asteroids
  useEffect(() => {
    setLoadingAsteroids(true);
    fetchAsteroids().then(data => {
      setAsteroids(data);
      if (data?.features) setNeocpUpdatedAt(new Date());
    }).finally(() => {
      setLoadingAsteroids(false);
    });
  }, [refreshAsteroids]);

  // set horizon data for position and time
  useEffect(() => {
    if (position) {
      const data = getVirtualHorizonByAltitude(position.latitude, position.longitude, time, horizonHeight, HORIZON_RESOLUTION);
      setHorizonData(data);
    }
  }, [time, activeHorizon, position, horizonHeight]);

  const filterData = useMemo(() => {
    return {
      horizonData,
      position,
      time,
      activeHorizon,
      horizonHeight,
      ephemerids,
    };
  }, [horizonData, position, time, activeHorizon, horizonHeight, ephemerids]);
  const filteredAsteroids = useMemo(() => {
    if (!asteroids || !filter) return asteroids;
    return applyAsteroidsFilter(asteroids, filter, filterData);
  }, [asteroids, filter, filterData]);
  // Speed limits can only apply once the motion is known (ephemerides loaded):
  // count what they hide, so objects disappearing from the table make sense.
  const hiddenByMotion = useMemo(() => {
    if (!asteroids?.features || (!filter?.speedMin && !filter?.speedMax)) return 0;
    const withoutSpeed = applyAsteroidsFilter(asteroids, { ...filter, speedMin: '', speedMax: '' }, filterData);
    return Math.max(0, (withoutSpeed?.features?.length ?? 0) - (filteredAsteroids?.features?.length ?? 0));
  }, [asteroids, filter, filterData, filteredAsteroids]);
  const [showEphemName, setShowEphemName] = useState();

  // Ephemerides kept in the browser (src/ephemCache.js). No request is made
  // here except to refresh the one open in the side panel after a parameter
  // change; fetching otherwise stays on the button and the per-row click.
  const ephemKey = ephemParamsKey(ephemParams);
  const storedEphem = useRef(new WeakSet());
  const lastEphemKey = useRef(ephemKey);
  const showEphemNameRef = useRef(showEphemName);
  showEphemNameRef.current = showEphemName;

  // New NEOCP list: drop only objects the MPC has updated since, add what the
  // browser remembers. Everything else stays, including what was just fetched.
  const previousUpdated = useRef(new Map());
  useEffect(() => {
    const features = asteroids?.features;
    if (!features) return;
    const updatedNow = new Map(features.map((f) => [f.properties?.Temp_Desig, f.properties?.Updated]));
    const changed = new Set();
    for (const [desig, updated] of previousUpdated.current) {
      if (updatedNow.has(desig) && updatedNow.get(desig) !== updated) changed.add(desig);
    }
    previousUpdated.current = updatedNow;
    const restored = restoreEphemerides(features, ephemKey);
    Object.values(restored).forEach((data) => storedEphem.current.add(data));
    setEphemerids((prev) => {
      const next = { ...restored };
      for (const [desig, data] of Object.entries(prev)) {
        if (updatedNow.has(desig) && !changed.has(desig)) next[desig] = data;
      }
      return next;
    });
    // ephemKey is handled by the effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asteroids]);

  // New MPC parameters: everything loaded was computed with the old ones.
  // Wait a moment (typing in a field must not send a request per key), then
  // keep only what the browser remembers for the new parameters and reload
  // the object open in the side panel.
  useEffect(() => {
    if (lastEphemKey.current === ephemKey) return undefined;
    const timer = setTimeout(() => {
      lastEphemKey.current = ephemKey;
      const restored = restoreEphemerides(asteroids?.features, ephemKey);
      Object.values(restored).forEach((data) => storedEphem.current.add(data));
      setEphemerids(restored);
      const open = showEphemNameRef.current;
      if (open) {
        fetchEphemerides({ ...ephemParams, obj: open })
          .then((result) => setEphemerids((prev) => ({ ...prev, ...result })))
          .catch((e) => console.warn('Ephemerides reload failed', e));
      }
    }, 800);
    return () => clearTimeout(timer);
    // ephemParams and asteroids are read when the timer fires
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ephemKey]);

  // save freshly fetched entries once things calm down (one write, not one
  // per object), and right away if the page is being hidden or closed
  const saveFreshEphem = useRef(() => {});
  saveFreshEphem.current = () => {
    const fresh = {};
    for (const [desig, data] of Object.entries(ephemerids)) {
      if (data && !storedEphem.current.has(data)) {
        fresh[desig] = data;
        storedEphem.current.add(data);
      }
    }
    if (Object.keys(fresh).length) storeEphemerides(fresh, asteroids?.features, ephemKey);
  };
  useEffect(() => {
    const timer = setTimeout(() => saveFreshEphem.current(), 1500);
    return () => clearTimeout(timer);
  }, [ephemerids]);
  useEffect(() => {
    const now = () => saveFreshEphem.current();
    const onHide = () => document.visibilityState === 'hidden' && now();
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);
  const mapRef = useRef(null);
  const centerMap = (ra, dec) => mapRef.current?.gotoRaDec(ra, dec);

  // Alerts: rules are evaluated on every NEOCP download.
  const [showAlerts, setShowAlerts] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const alerts = useAlerts({
    asteroids,
    position,
    horizonHeight,
    ephemerids,
    sun: ephemParams?.sun,
    onEventClick: (e) => {
      if (e.ra != null) centerMap(e.ra, e.dec);
      setShowAlerts(true);
    },
  });
  const createAlertFromFilter = (sourceFilter, name) => {
    alerts.addRule({ name: name || `Regola ${alerts.rules.length + 1}`, filter: { ...sourceFilter } });
    setShowAlerts(true);
  };
  const mainRef = useRef(null);
  const [tableHeight, setTableHeight] = useState(() =>
    Math.round(Math.min(300, Math.max(160, window.innerHeight * 0.42)))
  );
  const dragStartY = useRef(0);
  const dragStartHeight = useRef(0);

  // Keep at least MIN_MAP px of map and MIN_TABLE px of table visible.
  const MIN_TABLE = 120;
  const MIN_MAP = 80;
  const clampTableHeight = (h) => {
    const mainHeight = mainRef.current?.clientHeight ?? window.innerHeight;
    return Math.round(Math.max(MIN_TABLE, Math.min(h, mainHeight - MIN_MAP)));
  };

  // Pointer events cover mouse, touch and pen with the same code.
  const onDragHandlePointerDown = (e) => {
    dragStartY.current = e.clientY;
    dragStartHeight.current = tableHeight;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onDragHandlePointerMove = (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setTableHeight(clampTableHeight(dragStartHeight.current + dragStartY.current - e.clientY));
  };
  const onDragHandlePointerUp = (e) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Re-clamp when the window changes size or the phone rotates.
  useEffect(() => {
    const onResize = () => setTableHeight((h) => clampTableHeight(h));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const saveSettings = () => {
    if (position) {
      saveSetting(CONFIG_KEYS.SAVED_POSITION, position);
    }
    saveSetting(CONFIG_KEYS.ACTIVE_HORIZON, activeHorizon);
    if (horizonHeight !== null) {
      saveSetting(CONFIG_KEYS.HORIZON_HEIGHT, horizonHeight);
    }
    saveSetting(CONFIG_KEYS.AUTO_UPDATE, autoUpdate);
    saveSetting(CONFIG_KEYS.REFRESH_TIME, refreshTime);
    saveSetting(CONFIG_KEYS.SHOW_ASTEROIDS, showAsteroids);
    saveSetting(CONFIG_KEYS.FILTER, filter);
    saveSetting(CONFIG_KEYS.EPHEM_PARAMS, ephemParams);
    saveSetting(CONFIG_KEYS.CAMERA_SAMPLING, cameraSampling);
    saveSetting(CONFIG_KEYS.MAX_OFFSET_ARCSEC, maxOffsetArcsec);
    saveSetting(CONFIG_KEYS.FOV_SIZE, fovSize);
    console.log("Settings saved");

  };
  // First visit: nothing configured yet, so open the setup wizard.
  // People who already use the app keep their settings and are not interrupted.
  const [showWizard, setShowWizard] = useState(() =>
    !getSetting(CONFIG_KEYS.WIZARD_DONE) && !getSetting(CONFIG_KEYS.SAVED_POSITION)
  );
  const wizardDraft = useMemo(() => wizardDraftFromSettings({
    position, ephemParams, horizonHeight, cameraSampling, fovSize, maxOffsetArcsec, filter,
    instrument: getSetting(CONFIG_KEYS.INSTRUMENT),
    firstRun: !getSetting(CONFIG_KEYS.WIZARD_DONE),
  // recomputed each time the wizard opens
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [showWizard]);

  // New version published while the page is open: offer a reload, never force it.
  const updateAvailable = useUpdateCheck();
  const [updateDismissed, setUpdateDismissed] = useState(false);

  // "What's new" opens once after an update. First-time visitors get the
  // wizard instead, so for them the current news is just marked as seen.
  // People who used a version without news (saved position, no seenNews)
  // are not first-time visitors: they get the news.
  const latestNewsId = CHANGELOG[0]?.id;
  const [showNews, setShowNews] = useState(() => {
    const seen = getSetting(CONFIG_KEYS.SEEN_NEWS);
    if (!seen) {
      if (getSetting(CONFIG_KEYS.SAVED_POSITION)) return true;
      saveSetting(CONFIG_KEYS.SEEN_NEWS, latestNewsId);
      return false;
    }
    return seen !== latestNewsId;
  });
  const closeNews = () => {
    saveSetting(CONFIG_KEYS.SEEN_NEWS, latestNewsId);
    setShowNews(false);
  };

  const applyWizard = (d) => {
    const n = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? undefined : Number(v));
    const horizon = n(d.horizonHeight) ?? 0;
    const nextParams = {
      ...ephemParams,
      sun: d.sun,
      oalt: horizon,
      mot: 'm', // the wizard's motion limit is in arcsec/min
    };
    if (d.mode === 'obscode') {
      nextParams.Parallax = 1;
      nextParams.obscode = String(d.obscode).toUpperCase();
      if (n(d.latitude) != null && n(d.longitude) != null) {
        setPosition((prev) => ({ latitude: n(d.latitude), longitude: n(d.longitude), altitude: prev?.altitude ?? 0 }));
      }
    } else {
      const pos = { latitude: n(d.latitude), longitude: n(d.longitude), altitude: n(d.altitude) ?? 0 };
      nextParams.Parallax = 2;
      nextParams.lat = pos.latitude;
      nextParams.long = pos.longitude;
      nextParams.alt = pos.altitude;
      setPosition(pos);
    }
    setEphemParam(nextParams);
    // the position effect may skip saving ephemParams, so save explicitly
    saveSetting(CONFIG_KEYS.EPHEM_PARAMS, nextParams);

    setHorizonHeight(horizon);
    setActiveHorizon(true);

    const { sampling, fovW, fovH } = d.derived;
    // camera values are otherwise saved only by the settings "Salva" button
    if (sampling) {
      const nextSampling = +sampling.toFixed(4);
      setCameraSampling(nextSampling);
      saveSetting(CONFIG_KEYS.CAMERA_SAMPLING, nextSampling);
    }
    if (n(d.maxOffsetArcsec) > 0) {
      setMaxOffsetArcsec(n(d.maxOffsetArcsec));
      saveSetting(CONFIG_KEYS.MAX_OFFSET_ARCSEC, n(d.maxOffsetArcsec));
    }
    if (fovW && fovH) setFovSize({ width: fovW, height: fovH });

    setFilter((prev) => {
      const next = { ...prev, horizon: true };
      for (const key of ['vMax', 'speedMax', 'scoreMin', 'notSeenMax']) {
        if (n(d[key]) != null) next[key] = String(n(d[key]));
        else delete next[key];
      }
      for (const key of ['noteS', 'noteB', 'notePCCP']) {
        next[key] = !!d[key];
      }
      return next;
    });

    saveSetting(CONFIG_KEYS.INSTRUMENT, {
      obsName: d.obsName,
      focal: d.instrumentMode === 'specs' ? d.focal : '',
      pixel: d.pixel,
      sensorW: d.sensorW,
      sensorH: d.sensorH,
    });
    if (d.createAlert) {
      const ruleFilter = { horizon: true };
      for (const key of ['vMax', 'speedMax', 'scoreMin', 'notSeenMax']) {
        if (n(d[key]) != null) ruleFilter[key] = String(n(d[key]));
      }
      for (const key of ['noteS', 'noteB', 'notePCCP']) ruleFilter[key] = !!d[key];
      alerts.addRule({ name: 'Quello che posso prendere', filter: ruleFilter });
    }
    saveSetting(CONFIG_KEYS.HORIZON_HEIGHT, horizon);
    saveSetting(CONFIG_KEYS.WIZARD_DONE, true);
    setShowWizard(false);
  };

  return (
    <div className="App">
      <header className="App-header">
         <img
            src={logo}
            className="App-logo"
            alt="logo"
          />
        <h1><span className="neo">NEO</span> Finder</h1>




      </header>
      <div className="position-controls">
          <MyPosition
          position={position}
          setPosition={setPosition}
          setActiveHorizon={setActiveHorizon}
          activeHorizon={activeHorizon}
          horizonData={horizonData}
          saveSettings={saveSettings}
          horizonHeight={horizonHeight}
          setHorizonHeight={setHorizonHeight}
          time={time}
          setTime={setTime}
          autoUpdate={autoUpdate}
          setAutoUpdate={setAutoUpdate}
          refreshTime={refreshTime}
          setRefreshTime={setRefreshTime}
          showAsteroids={showAsteroids}
          setShowAsteroids={setShowAsteroids}
          ephemParams={ephemParams}
          setEphemParam={setEphemParam}
          cameraSampling={cameraSampling}
          setCameraSampling={setCameraSampling}
          maxOffsetArcsec={maxOffsetArcsec}
          setMaxOffsetArcsec={setMaxOffsetArcsec}
          fovSize={fovSize}
          setFovSize={setFovSize}
          onOpenWizard={() => setShowWizard(true)}
          onOpenNews={() => setShowNews(true)}
          onOpenAlerts={() => setShowAlerts(true)}
          alertsUnread={alerts.unread}
        /></div>
      <main ref={mainRef}>
        <div className="app-map-wrapper" style={{ flex: 1, minHeight: 0 }}>
          <AladinMainMap
            ref={mapRef}
            filteredAsteroids={filteredAsteroids}
            selectedAsteroids={selectedAsteroids}
            ephemerids={ephemerids}
            position={position}
            time={time}
            horizonData={horizonData}
            activeHorizon={activeHorizon}
            setActiveHorizon={setActiveHorizon}
          />
        </div>
        <div
          className="resize-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Trascina per ridimensionare mappa e tabella"
          onPointerDown={onDragHandlePointerDown}
          onPointerMove={onDragHandlePointerMove}
          onPointerUp={onDragHandlePointerUp}
          onPointerCancel={onDragHandlePointerUp}
        >
          <div className="resize-handle-bar" />
        </div>
        <div className="app-table-wrapper" style={{ height: tableHeight, flex: 'none' }}>
        <NeocpAsteroidsTable
        openEphemerides={name =>
          setShowEphemName(name)

        }
          ephemerids={ephemerids}
          setEphemerids={setEphemerids}
          ephemParams={ephemParams}
          setEphemParam={setEphemParam}
          filterData={filterData}
          asteroids={asteroids}
          filteredAsteroids={filteredAsteroids}
          refreshAsteroids={refreshAsteroids}
          loadingAsteroids={loadingAsteroids}
          setRefreshAsteroids={setRefreshAsteroids}
          selectedAsteroids={selectedAsteroids}
          setSelectedAsteroids={setSelectedAsteroids}
          filter={filter}
          setFilter={setFilter}
          onCenterMap={centerMap}
          badges={alerts.badges}
          hiddenByMotion={hiddenByMotion}
          neocpUpdatedAt={neocpUpdatedAt}
          autoUpdate={autoUpdate}
          onOpenPlan={() => setShowPlan(true)}
          onCreateAlert={() => createAlertFromFilter(filter)}
        />
        </div>
      </main>
      <footer>
        <span className="footer-full">
          <i>This research has made use of data and/or services provided by the International Astronomical Union's <a href="https://www.minorplanetcenter.net/">Minor Planet Center.</a></i>
          <i> Sviluppato da <a href="https://github.com/offtherailz">@offtherailz</a> come socio e in collaborazione con gli <a href="https://www.astrofilispezzini.org/">Astrofili Spezzini (AAS)</a></i>
        </span>
        <span className="footer-short">
          Dati <a href="https://www.minorplanetcenter.net/">IAU Minor Planet Center</a> · <a href="https://github.com/offtherailz">@offtherailz</a> · <a href="https://www.astrofilispezzini.org/">AAS</a>
        </span>
      </footer>
      {updateAvailable && !updateDismissed && (
        <div className="update-banner" role="status">
          <span>È disponibile una nuova versione di NEO Finder.</span>
          <button className="primary" onClick={() => window.location.reload()}><FaSyncAlt /> Aggiorna</button>
          <button className="ghost" onClick={() => setUpdateDismissed(true)}>Più tardi</button>
        </div>
      )}
      <Modal open={showNews} onClose={closeNews}>
        <div className="help-guide news">
          <h2><FaGift /> Novità</h2>
          {CHANGELOG.map((entry) => (
            <section key={entry.id}>
              <h3>{entry.date}</h3>
              <ul>
                {entry.items.map((item) => <li key={item}>{item}</li>)}
              </ul>
            </section>
          ))}
        </div>
      </Modal>
      <SetupWizard
        open={showWizard}
        initialDraft={wizardDraft}
        onApply={applyWizard}
        onClose={() => {
          saveSetting(CONFIG_KEYS.WIZARD_DONE, true);
          setShowWizard(false);
        }}
      />
      <Sidebar
        title={<span className="sidebar-title-icon"><FaListOl /> Piano della notte <span className="beta-tag" title="Funzione nuova: segnalaci cosa non va">beta</span></span>}
        isOpen={showPlan}
        setIsOpen={setShowPlan}
        position="right"
        width={560}
      >
        {showPlan && (
          <PlanPanel
            features={filteredAsteroids?.features}
            ephemerids={ephemerids}
            position={position}
            horizonHeight={horizonHeight}
            ephemParams={ephemParams}
            maxOffsetArcsec={maxOffsetArcsec}
            filter={filter}
            onCenter={centerMap}
            onEphemerides={(desig) => { setShowPlan(false); setShowEphemName(desig); }}
          />
        )}
      </Sidebar>
      <Sidebar
        title={<span className="sidebar-title-icon"><FaBell /> Avvisi <span className="beta-tag" title="Funzione nuova: segnalaci cosa non va">beta</span></span>}
        isOpen={showAlerts}
        setIsOpen={setShowAlerts}
        position="right"
        width={560}
      >
        <AlertsPanel
          alerts={alerts}
          open={showAlerts}
          horizonHeight={horizonHeight}
          autoUpdate={autoUpdate}
          setAutoUpdate={setAutoUpdate}
          tableFilter={filter}
          setTableFilter={setFilter}
          onCenter={centerMap}
          onEphemerides={(desig) => { setShowAlerts(false); setShowEphemName(desig); }}
        />
      </Sidebar>
      <Sidebar
        title={`Effemeridi di ${showEphemName}`}
        isOpen={showEphemName}
        setIsOpen={setShowEphemName}
        position="right"
        width={900}
        >

          <EphemTable
            height="100%"
            ephemerids={ephemerids?.[showEphemName]}
            cameraSampling={cameraSampling}
            maxOffsetArcsec={maxOffsetArcsec}
            fovSize={fovSize}
            />
        </Sidebar>
    </div>
  );
}

export default App;
