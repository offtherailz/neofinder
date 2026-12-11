import React, { useEffect, useState } from 'react';
import { FaBell, FaCrosshairs, FaTrash, FaPlus, FaFilter, FaTable, FaVolumeUp, FaPlay, FaMobileAlt, FaPaperPlane, FaRedo } from 'react-icons/fa';
import { newPhoneTopic, NTFY_DEFAULT_SERVER } from '../alerts/useAlerts';
import { GiMoonOrbit } from 'react-icons/gi';
import { describeRule, EVENT_LABELS } from '../alerts/engine';
import './style/alerts.css';

const LOOKAHEAD_OPTIONS = [0, 15, 30, 45, 60, 90, 120, 180];

const timeOf = (ms) => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const dayOf = (ms) => new Date(ms).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });

function EventsTab({ events, onCenter, onEphemerides, onClear }) {
  if (events.length === 0) {
    return (
      <p className="alerts-empty">
        Nessun avviso per ora. Gli avvisi compaiono qui quando, a un aggiornamento della lista NEOCP,
        un oggetto soddisfa una delle tue regole.
      </p>
    );
  }
  let lastDay = null;
  return (
    <>
      <ul className="alert-events">
        {events.map((e) => {
          const day = dayOf(e.at);
          const header = day !== lastDay ? <li className="alert-day" key={`d-${e.id}`}>{day}</li> : null;
          lastDay = day;
          return (
            <React.Fragment key={e.id}>
              {header}
              <li className={`alert-event kind-${e.kind}`}>
                <span className="alert-time">{timeOf(e.at)}</span>
                <span className="alert-main">
                  <span className="alert-line">
                    <code>{e.desig}</code>
                    <span className={`alert-kind kind-${e.kind}`}>{EVENT_LABELS[e.kind]}</span>
                  </span>
                  <span className="alert-meta">
                    {e.ruleName}
                    {e.score != null && ` · score ${e.score}`}
                    {e.v != null && ` · V ${e.v}`}
                  </span>
                </span>
                {e.kind !== 'removed' && (
                  <span className="alert-actions">
                    {e.ra != null && (
                      <button title="Centra la mappa" onClick={() => onCenter(e.ra, e.dec)}><FaCrosshairs /></button>
                    )}
                    <button title="Apri effemeridi" onClick={() => onEphemerides(e.desig)}><GiMoonOrbit /></button>
                  </span>
                )}
              </li>
            </React.Fragment>
          );
        })}
      </ul>
      <div className="alerts-footer">
        <button className="ghost" onClick={() => window.confirm('Cancellare lo storico degli avvisi?') && onClear()}>
          <FaTrash /> Svuota storico
        </button>
      </div>
    </>
  );
}

function RuleCard({ rule, horizonHeight, onChange, onRemove, onShowInTable, onReplaceFilter }) {
  const setTrigger = (key) => onChange({ triggers: { ...rule.triggers, [key]: !rule.triggers[key] } });
  const setNotify = (key) => onChange({ notify: { ...rule.notify, [key]: !rule.notify[key] } });
  return (
    <li className={`alert-rule ${rule.enabled ? '' : 'disabled'}`}>
      <div className="alert-rule-head">
        <label className="switch" title={rule.enabled ? 'Regola attiva' : 'Regola spenta'}>
          <input type="checkbox" checked={rule.enabled} onChange={() => onChange({ enabled: !rule.enabled })} />
          <span />
        </label>
        <input
          className="alert-rule-name"
          value={rule.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label="Nome della regola"
        />
        <button className="ghost" title="Elimina regola" onClick={() => window.confirm(`Eliminare la regola "${rule.name}"?`) && onRemove()}>
          <FaTrash />
        </button>
      </div>
      <p className="alert-rule-summary">{describeRule(rule, horizonHeight)}</p>
      <div className="alert-rule-grid">
        <label>
          Guarda avanti
          <select
            value={rule.lookaheadMin}
            onChange={(e) => onChange({ lookaheadMin: Number(e.target.value) })}
            disabled={!rule.filter?.horizon}
          >
            {LOOKAHEAD_OPTIONS.map((m) => <option key={m} value={m}>{m === 0 ? 'no, solo adesso' : `${m} min`}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>Avvisa per</legend>
          <label><input type="checkbox" checked={rule.triggers.newObject} onChange={() => setTrigger('newObject')} /> nuovi in NEOCP</label>
          <label><input type="checkbox" checked={rule.triggers.entersFilter} onChange={() => setTrigger('entersFilter')} /> già noti che entrano nei filtri</label>
          <label><input type="checkbox" checked={rule.triggers.comingSoon} onChange={() => setTrigger('comingSoon')} disabled={!rule.lookaheadMin} /> in arrivo sopra l'orizzonte</label>
          <label><input type="checkbox" checked={rule.triggers.removed} onChange={() => setTrigger('removed')} /> usciti dalla NEOCP (senza suono)</label>
        </fieldset>
        <fieldset>
          <legend>Come</legend>
          <label><input type="checkbox" checked={rule.notify.sound} onChange={() => setNotify('sound')} /> suono</label>
          <label><input type="checkbox" checked={rule.notify.system} onChange={() => setNotify('system')} /> notifica di sistema</label>
          <label><input type="checkbox" checked={rule.notify.phone !== false} onChange={() => onChange({ notify: { ...rule.notify, phone: rule.notify.phone === false } })} /> telefono (se attivo)</label>
        </fieldset>
      </div>
      <div className="alert-rule-actions">
        <button onClick={onShowInTable} title="Carica i filtri della regola nella tabella, per vederli o modificarli">
          <FaTable /> Mostra in tabella
        </button>
        <button onClick={onReplaceFilter} title="Sostituisci i filtri della regola con quelli attuali della tabella">
          <FaFilter /> Aggiorna dai filtri
        </button>
      </div>
    </li>
  );
}

function PhoneSection({ phone, setPhone, testPhone }) {
  const [status, setStatus] = useState(null);
  const enable = () => setPhone({ ...phone, enabled: !phone.enabled, topic: phone.topic || newPhoneTopic() });
  const test = async () => {
    setStatus('invio…');
    setStatus((await testPhone()) ? 'Inviata: controlla il telefono.' : 'Invio non riuscito: controlla la connessione e il nome del canale.');
  };
  return (
    <section className="alerts-phone">
      <div className="alerts-phone-head">
        <label className="switch" title={phone.enabled ? 'Attivo' : 'Spento'}>
          <input type="checkbox" checked={phone.enabled} onChange={enable} />
          <span />
        </label>
        <strong><FaMobileAlt /> Sul telefono</strong>
      </div>
      <p className="alerts-hint">
        Con questa pagina aperta (per esempio sul PC), gli avvisi arrivano anche sul telefono tramite l'app
        gratuita <a href="https://ntfy.sh/" target="_blank" rel="noopener noreferrer">ntfy</a> (Android e iPhone).
      </p>
      {phone.enabled && (
        <>
          <ol className="alerts-phone-steps">
            <li>Installa l'app <strong>ntfy</strong> sul telefono.</li>
            <li>Nell'app tocca <strong>+</strong> e iscriviti al canale qui sotto.</li>
            <li>Premi <strong>Invia prova</strong>.</li>
          </ol>
          <div className="alerts-phone-topic">
            <code>{phone.topic}</code>
            <button className="ghost" title="Copia il nome del canale" onClick={() => navigator.clipboard?.writeText(phone.topic)}>Copia</button>
            <button
              className="ghost"
              title="Nuovo nome: il telefono dovrà iscriversi di nuovo"
              onClick={() => window.confirm('Generare un nuovo canale? Il telefono dovrà iscriversi di nuovo.') && setPhone({ ...phone, topic: newPhoneTopic() })}
            >
              <FaRedo />
            </button>
            <button onClick={test}><FaPaperPlane /> Invia prova</button>
          </div>
          {status && <p className="alerts-hint">{status}</p>}
          <details className="alerts-phone-adv">
            <summary>Avanzate</summary>
            <label>
              Server ntfy
              <input value={phone.server || NTFY_DEFAULT_SERVER} onChange={(e) => setPhone({ ...phone, server: e.target.value })} />
            </label>
            <p className="alerts-hint">
              Il canale è privato solo finché il nome resta segreto: i messaggi contengono sigla, score, V e nome della regola.
              Puoi usare un server ntfy tuo al posto di ntfy.sh.
            </p>
          </details>
        </>
      )}
    </section>
  );
}

function RulesTab({ alerts, horizonHeight, autoUpdate, setAutoUpdate, tableFilter, setTableFilter }) {
  const { rules, addRule, updateRule, removeRule, permission, requestPermission, testAlert } = alerts;
  return (
    <>
      {!autoUpdate && (
        <div className="alerts-warning">
          Gli avvisi controllano la lista a ogni aggiornamento automatico, che ora è in pausa.
          <button onClick={() => setAutoUpdate(true)}><FaPlay /> Riattiva</button>
        </div>
      )}
      <div className="alerts-status">
        {permission === 'granted' && <span className="ok">Notifiche di sistema attive.</span>}
        {permission === 'default' && (
          <>
            <span>Le notifiche di sistema arrivano anche se la scheda è in secondo piano.</span>
            <button className="primary" onClick={requestPermission}><FaBell /> Attiva notifiche</button>
          </>
        )}
        {permission === 'denied' && <span className="warn">Notifiche bloccate nelle impostazioni del browser per questo sito: resta il suono.</span>}
        {permission === 'unsupported' && <span className="warn">Questo browser non supporta le notifiche: resta il suono.</span>}
        <button onClick={testAlert} title="Fa suonare un avviso di prova"><FaVolumeUp /> Prova</button>
      </div>
      <PhoneSection phone={alerts.phone} setPhone={alerts.setPhone} testPhone={alerts.testPhone} />
      <p className="alerts-hint">
        Gli avvisi funzionano finché la pagina è aperta, anche in un'altra scheda. Una regola nuova parte
        dal prossimo aggiornamento e non segnala gli oggetti già in lista.
      </p>

      {rules.length === 0 && <p className="alerts-empty">Nessuna regola. Creane una dai filtri della tabella.</p>}
      <ul className="alert-rules">
        {rules.map((rule) => (
          <RuleCard
            key={rule.id}
            rule={rule}
            horizonHeight={horizonHeight}
            onChange={(patch) => updateRule(rule.id, patch)}
            onRemove={() => removeRule(rule.id)}
            onShowInTable={() => setTableFilter({ ...rule.filter })}
            onReplaceFilter={() => updateRule(rule.id, { filter: { ...tableFilter } })}
          />
        ))}
      </ul>
      <button
        className="primary alerts-add"
        onClick={() => addRule({ name: `Regola ${rules.length + 1}`, filter: { ...tableFilter } })}
      >
        <FaPlus /> Nuova regola dai filtri attuali
      </button>
    </>
  );
}

export default function AlertsPanel({ alerts, open, horizonHeight, autoUpdate, setAutoUpdate, tableFilter, setTableFilter, onCenter, onEphemerides }) {
  const [tab, setTab] = useState(alerts.rules.length ? 'events' : 'rules');
  const { markSeen } = alerts;
  useEffect(() => {
    if (open) markSeen();
  }, [open, alerts.events.length, markSeen]);

  return (
    <div className="alerts-panel">
      <div className="tabs">
        <button className={tab === 'events' ? 'active' : ''} onClick={() => setTab('events')}>
          Eventi {alerts.events.length > 0 && <span className="count">{alerts.events.length}</span>}
        </button>
        <button className={tab === 'rules' ? 'active' : ''} onClick={() => setTab('rules')}>
          Regole {alerts.rules.length > 0 && <span className="count">{alerts.rules.length}</span>}
        </button>
      </div>
      <div className="alerts-body">
        {tab === 'events'
          ? <EventsTab events={alerts.events} onCenter={onCenter} onEphemerides={onEphemerides} onClear={alerts.clearEvents} />
          : <RulesTab alerts={alerts} horizonHeight={horizonHeight} autoUpdate={autoUpdate} setAutoUpdate={setAutoUpdate} tableFilter={tableFilter} setTableFilter={setTableFilter} />}
      </div>
    </div>
  );
}
