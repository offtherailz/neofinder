/**
 * What's new, newest first. Shown once after an update.
 * Add an entry with a new id for every release worth announcing.
 */
const CHANGELOG = [
  {
    id: '2026-12-11b',
    date: '11 dicembre 2026, sera',
    items: [
      'Gli avvisi tengono conto di “Da quando il cielo è buio”: niente avvisi col cielo chiaro, e “in arrivo” anche quando sta per fare buio.',
      'Scelta di “Da quando il cielo è buio” con gli orari di stanotte per la tua posizione, nella configurazione guidata e nelle impostazioni avanzate.',
      'Impostazioni avanzate più chiare: intervallo e inizio delle effemeridi modificabili, i parametri fissi spiegati.',
      'Gli avvisi e il Piano della notte sono segnati come “beta”: sono nuovi, segnalateci cosa non va.',
      'Corretto: con un limite sul moto, i filtri su V, H e note venivano ignorati finché non si caricavano le effemeridi (gli oggetti poi “sparivano”).',
      'Le effemeridi scaricate restano in memoria: riaprendo l’app non vanno richieste di nuovo, e il pulsante chiede al MPC solo quelle che mancano.',
      'Nella tabella: spiegazione di ogni colonna passando sopra al titolo, ora dell’ultimo aggiornamento della lista, numero di oggetti esclusi per il moto.',
      'Le conferme (azzera filtri, elimina regola) ora sono dentro la pagina: funzionano anche se il browser blocca le finestre di dialogo.',
    ],
  },
  {
    id: '2026-12-11',
    date: '11 dicembre 2026',
    items: [
      'Nuovo tema scuro, più leggibile di notte al telescopio.',
      'Configurazione guidata: osservatorio (cerca per codice, nome o vicinanza), cielo, strumento e limiti in cinque passi.',
      'Su telefono: tabella, barre di ridimensionamento e pulsanti di zoom funzionano anche col dito.',
      'Guida, riferimenti e configurazione guidata riuniti nel menu “?”.',
      'Latitudine degli osservatori MPC più precisa (circa 0,2° di correzione).',
      'Avvisi (in prova, beta): regole salvate dai filtri, con suono e notifiche quando un oggetto entra in NEOCP, nei filtri o sta per sorgere.',
      'Avvisi anche sul telefono, con la pagina aperta su un altro dispositivo, tramite l’app gratuita ntfy.',
      'Piano della notte: ordine di osservazione con orari e pose, esportabile in CSV.',
      'Avviso quando esce una nuova versione, come questo.',
    ],
  },
];

export default CHANGELOG;
