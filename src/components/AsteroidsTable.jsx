import React, { useMemo, useState } from 'react';
import { SelectColumn } from 'react-data-grid';
import DataGrid from './common/AutoHeightDataGrid';
import 'react-data-grid/lib/styles.css';
import './style/asteroid-table.css';
import { applyAsteroidsFilter } from '../utils/utils';
import { GiAsteroid, GiMoonOrbit } from 'react-icons/gi';
import { SlTarget } from "react-icons/sl";
import { FaListOl } from "react-icons/fa";
import { fetchEphemerides } from '../api/neocp';
import AsteroidFilter from './AstFilter';

const arrayAvg = (arr = []) => arr?.length  ? (arr.reduce((acc, v) => acc + v, 0) / arr.length).toFixed(3) : NaN;

const getScoreCellStyle = (score) => {
  const numericScore = Number(score);
  if (!Number.isFinite(numericScore)) {
    return {
      backgroundColor: '#e9ecef',
      color: '#495057',
      fontWeight: 600
    };
  }

  if (numericScore < 20) {
    return {
      backgroundColor: '#90ee90',
      color: '#0f5132',
      fontWeight: 700
    };
  }

  if (numericScore < 65) {
    return {
      backgroundColor: '#ffeb3b',
      color: '#5f370e',
      fontWeight: 700
    };
  }

  if (numericScore < 90) {
    return {
      backgroundColor: '#ff9800',
      color: '#4e2600',
      fontWeight: 700
    };
  }

  return {
    backgroundColor: '#f44336',
    color: '#ffffff',
    fontWeight: 700
  };
};

export function NeocpAsteroidsTable({
    ephemParams,
    setEphemParams,
    filteredAsteroids,
    asteroids,
    selectedAsteroids = [],
    setSelectedAsteroids,
    refreshAsteroids,
    setRefreshAsteroids = () => {},
    filter = {},
    loadingAsteroids,
    ephemerids = {},
    openEphemerides = () => {},
    setEphemerids = () => {},
    openPanel,
    setFilter = () => {},
    onCenterMap = null,
    badges = {},
    onCreateAlert,
    onOpenPlan,
}) {
  const [sortColumns, setSortColumns] = useState([]);
  const [loading, setLoading] = useState();
  const [progress, setProgress] = useState(0);
  const features = filteredAsteroids?.features || [];

  const buttonsColumn = useMemo(() => ({
    key: 'actions',
    name: 'Actions',
    renderCell: ({ row }) => (<>
      {onCenterMap && (
        <button
          title="Centra la mappa su questo oggetto"
          onClick={() => onCenterMap(row._ra, row._dec)}
          disabled={row._ra == null}
        >
          <SlTarget />
        </button>
      )}
      <button className={ephemerids?.[row.Temp_Desig ] ? "button-active" : ""} title="Apri le effemeridi di questo oggetto" disabled={!!(loading || loadingAsteroids)} onClick={(evt, data) => {
          fetchEphemerides({ ...ephemParams, obj: row.Temp_Desig })
            .then(newEphemerides => {
              setEphemerids((ee) => ({
                ...ee,
                ...newEphemerides
              }));
              openEphemerides(row.Temp_Desig);

            }).catch(e => {
              console.log(e);
            })
        }}>
        <GiMoonOrbit title="Apri effemeridi" />
      </button>
    </>),
    width: 100,
  }), [ephemParams, ephemerids, setEphemerids, loading, loadingAsteroids, openEphemerides, onCenterMap]);

  const columns = [
    SelectColumn,
    buttonsColumn,
    {
      key: 'Temp_Desig',
      name: 'Temp_Desig',
      sortable: true,
      resizable: true,
      renderCell: ({ row }) => {
        const badge = badges[row.Temp_Desig];
        return (
          <span className="desig-cell">
            {badge && (
              <span
                className={`row-dot ${badge.kind}${badge.unseen ? ' pulse' : ''}`}
                title={`Avviso delle ${new Date(badge.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}: ${badge.label}`}
                aria-label={`Avviso: ${badge.label}`}
                role="img"
              />
            )}
            {row.Temp_Desig}
          </span>
        );
      },
    }, {
      key: 'Score',
      width: 80,
      name: 'Score',
      renderCell: ({ row }) => {
        const score = row?.Score;
        return (
          <div
            style={{
              ...getScoreCellStyle(score),
              borderRadius: 4,
              textAlign: 'center',
              padding: '2px 0',
              width: '100%',
              lineHeight: 1.2
            }}
          >
            {score ?? '-'}
          </div>
        );
      },
      sortable: true,
      resizable: true
    },{
      key: 'R.A.',
      name: 'R.A.',
      sortable: true,
      resizable: true
    },{
      key: 'Decl.',
      name: 'Decl.',
      sortable: true,
      resizable: true
    }, {
      key: 'speed',
      name: 'avg. speed',
      sortable: true,
      resizable: true
    },{
      key: 'NObs',
      name: 'NObs',
      width: 80,
      sortable: true,
      resizable: true
    },{
      key: 'Not_Seen_dys',
      name: 'Not seen(days)',

      sortable: true,
      resizable: true
    },{
      key: 'V',
      name: 'V',
      width: 80,

      sortable: true,
      resizable: true
    },{
      key: 'H',
      name: 'H',
      width: 80,

      sortable: true,
      resizable: true
    },{
      key: 'Note',
      name: 'Note',
      width: 80,

      sortable: true,
      resizable: true
    },{
      key: 'Updated',
      name: 'Updated',
      sortable: true,
      resizable: true
    }
  ]

  function getSpeed(dd = []) {
    const avgSpeed = arrayAvg(dd.map(ep => ep?.motion).filter(ep => !!ep));
    if(isNaN(avgSpeed)) return "n/a";
    return avgSpeed;
  }
  function getDiscoveryDate(data = {}) {
      const year = data.Discovery_year;
      const month = data.Discovery_month - 1; // month in JS: 0 = gennaio
      const day = Math.floor(data.Discovery_day);
      const fraction = data.Discovery_day - day;

      // calcolo ore/minuti/secondi dalla parte decimale
      const hours = Math.floor(fraction * 24); // TODO: UTC
      // const minutes = Math.floor((fraction * 24 - hours) * 60);
      // const seconds = Math.floor((((fraction * 24 - hours) * 60) - minutes) * 60);
      return `${year}-${month}-${day} (~${hours}:00)`
  }
  const rows = applyAsteroidsFilter(features ?? [], filter, { ephemerids })
        .map(f => ({ ...f.properties, _ra: f.geometry?.coordinates?.[0], _dec: f.geometry?.coordinates?.[1] }))
        .map(p => ({
          ...p,
          speed: getSpeed(ephemerids?.[p.Temp_Desig]?.ephem),
          discovery: getDiscoveryDate(p)
        }));


  // Sorting logic
  function getSortedRows(rows, sortColumns) {
    if (sortColumns.length === 0) return rows;
    const [{ columnKey, direction }] = sortColumns;

    return [...rows].sort((a, b) => {
      if (a[columnKey] == null) return 1;
      if (b[columnKey] == null) return -1;
      if (typeof a[columnKey] === 'number' && typeof b[columnKey] === 'number') {
        return direction === 'ASC' ? a[columnKey] - b[columnKey] : b[columnKey] - a[columnKey];
      }
      return direction === 'ASC'
        ? String(a[columnKey]).localeCompare(String(b[columnKey]))
        : String(b[columnKey]).localeCompare(String(a[columnKey]));
    });
  }
  function rowKeyGetter(row) {
    return row.name;
  }

  const fetchAllEphemerides = (obj) => {
    setLoading("ephemerides");
    // if obj are too many, we should batch them to avoid overloading the server
    const batchSize = 1;
    const batches = [];
    for (let i = 0; i < obj.length; i += batchSize) {
      batches.push(obj.slice(i, i + batchSize));
    }
    // one at a time to avoid overloading the server

    const processBatches = async () => {
      // set counter to track progress
      setProgress(batches.length);
      for (const batch of batches) {
        try {
          const result = await fetchEphemerides({ ...ephemParams, obj: batch });
          setEphemerids((ee) => ({
            ...ee,
            ...result
          }));
        } catch (e) {
          console.log(e);
        } finally {
            setProgress((p) => p - 1);
        }
      }
      setLoading(false);
      setProgress(0);
    };
    processBatches();

  };
  return (<div id="NeocpAsteroidsTable" style={{ display: 'flex', flexDirection: 'column' }}>
     <div>
      <div className="controls">
        <div>
          <button title="aggiorna la lista degli asteroidi" disabled={!!(loading || loadingAsteroids)} onClick={() => setRefreshAsteroids(!refreshAsteroids)}><GiAsteroid /> Aggiorna asteroidi</button>
          <button title="Carica le effemeridi di tutti i risultati in tabella" disabled={!!(loading || loadingAsteroids)} onClick={() => fetchAllEphemerides(features.map(f => f.properties.Temp_Desig))}><GiMoonOrbit />Carica effemeridi</button>
          {onOpenPlan && (
            <button title="Ordine di osservazione per stanotte, dagli oggetti filtrati" onClick={onOpenPlan}>
              <FaListOl /> Piano
            </button>
          )}
          <AsteroidFilter
            filter={filter}
            setFilter={setFilter}
            onCreateAlert={onCreateAlert}
            />
        </div>
        <div className="table-status-area">
        {loading || loadingAsteroids
          ?(<>
            {loadingAsteroids ? 'Caricamento asteroidi...' : null}
            {loading ? `Caricamento ${loading}... ${progress} rimanenti` : null}
            </>)
          : (<div className="table-status">
            {filteredAsteroids?.features && asteroids?.features?.length > 0 && (
              <span className="chip" title="Oggetti che passano i filtri / oggetti in NEOCP">
                <strong>{filteredAsteroids.features.length}</strong> / {asteroids.features.length} {asteroids.features.length === 1 ? 'oggetto' : 'oggetti'}
              </span>
            )}
            {selectedAsteroids.length > 0 && (
              <span className="chip selected">
                <strong>{selectedAsteroids.length}</strong> {selectedAsteroids.length === 1 ? 'selezionato' : 'selezionati'}
              </span>
            )}
            </div>)
        }
    </div>
        </div>
    </div>
    <div style={{flex: 1, minHeight: 0}}>
      <DataGrid
        className="rdg-dark"
        rowKeyGetter={rowKeyGetter}
        columns={columns}
        rows={getSortedRows(rows, sortColumns)}
        sortColumns={sortColumns}
        onSortColumnsChange={setSortColumns}
        selectedRows={selectedAsteroids}
        onSelectedRowsChange={setSelectedAsteroids}
      />
      </div>
    </div>)
}

export default NeocpAsteroidsTable;