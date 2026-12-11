# Pianificazione delle sessioni di osservazione

Obiettivo: dato il sito, lo strumento e i candidati NEOCP, proporre **l'ordine in cui
osservarli stanotte**, con orari, numero di pose e durata, e rifare il piano quando la
NEOCP cambia (gli avvisi sono il segnale). Il piano poi si esporta, o si manda al
programma che controlla il telescopio.

Il codice del nucleo è in `src/planner/planner.js` (funzioni pure, senza React), i test
in `src/planner/planner.test.js`.

## Perché un dispatch e non un ottimo globale

Gli scheduler professionali (per esempio le reti robotiche) risolvono un problema di
programmazione intera su centinaia di richieste. Per una notte amatoriale con 5–40
candidati che cambiano ogni ora conviene un **dispatch con priorità**: ogni volta che il
telescopio si libera si sceglie il bersaglio migliore *adesso*. È semplice da spiegare,
si ricalcola in millisecondi a ogni aggiornamento della NEOCP, e una scelta "golosa"
pesata bene sull'urgenza è molto vicina all'ottimo quando le finestre sono lunghe
rispetto ai blocchi (qui: ore contro minuti).

## Ingressi

- **Sito**: latitudine, longitudine, altezza minima, (in futuro) profilo degli ostacoli.
- **Notte**: dall'inizio alla fine del crepuscolo scelto nel wizard; calcolata dalla
  posizione del Sole se non è data.
- **Strumento**: campionamento, campo, spostamento massimo per posa (″), magnitudine
  limite raggiunta con una posa di riferimento, tempi morti (puntamento, assestamento,
  plate solving, lettura del sensore).
- **Candidati**: per ogni oggetto score, V, NObs, giorni dall'ultima osservazione, nota
  (S, B, PCCP) e posizione nel tempo. Se le effemeridi MPC sono caricate si usano quelle
  (posizione, moto, V ogni 10 minuti); altrimenti la posizione NEOCP è considerata fissa,
  approssimazione accettabile su qualche ora per la maggior parte degli oggetti.

## Passo 1: finestre di osservabilità

Griglia a passi di 10 minuti (lo stesso passo delle effemeridi MPC). Un oggetto è
osservabile in uno slot se:

- è sopra l'altezza minima (e in futuro fuori dagli ostacoli);
- il Sole è sotto il crepuscolo scelto;
- (in futuro) è abbastanza lontano dalla Luna, in funzione della fase.

Le finestre sono gli intervalli continui di slot osservabili.

## Passo 2: quanto tempo serve per ogni oggetto (blocco)

- **Posa singola massima** = spostamento massimo / moto (″/s), limitata anche da un
  tetto dello strumento (es. 120 s).
- **Integrazione necessaria** per arrivare alla magnitudine V, con il modello di cielo
  limitato dal fondo: guadagnare Δm magnitudini richiede 10^(0,8·Δm) volte il tempo.
  Se lo strumento arriva a `Vlim` in `t_ref` secondi:
  `t_serve = t_ref · 10^(0,8·(V − Vlim))`.
- **Pose** = max(pose minime, ⌈t_serve / posa singola⌉). Tre pose minimo per vedere il moto.
- **Blocco** = tempi morti + pose × (posa + lettura).
- Se il blocco supera la durata massima (es. 25 min) l'oggetto è **non fattibile**, con
  il motivo ("troppo debole per il moto che ha", "troppo veloce").

Questo modello è volutamente semplice. Tutti i suoi parametri si possono tarare sui
risultati reali.

## Passo 3: valore e merito

Valore dell'oggetto (non dipende dall'ora):

```
valore = score/100
       × fattore NObs      (poche osservazioni → più utile: 1 + 0,5·(6 − NObs)/5, minimo 1)
       × fattore età       (non visto da d giorni: cresce fino a 2 giorni, poi cala perché
                            l'incertezza supera il campo)
       × fattore nota      (B 0,4 · S 0,7 · PCCP 1 · nessuna 1)
       × fattore visita    (1ª visita 1 · 2ª visita 0,6 dopo almeno 45 min · 3ª 0,2)
```

La seconda visita conta perché allunga l'arco, che è quello che conferma l'orbita;
deve però essere separata nel tempo dalla prima.

Merito di iniziare un oggetto **all'istante t**:

```
merito(o, t) = valore(o)
             × qualità(t)   = sin(altezza), cioè 1/massa d'aria
             × urgenza(t)   = 1 + 1,5 · max(0, 1 − tempo rimasto nella finestra / 180 min)
             ÷ (1 + durata del blocco / 30 min)     (preferisce i blocchi brevi a pari valore)
```

L'urgenza fa passare davanti chi tramonta presto: è la regola "minimo margine prima" che
evita di perdere un oggetto mentre se ne osserva uno che resterà visibile tutta la notte.

## Passo 4: dispatch

```
t ← inizio notte, posizione ← nessuna
finché t < fine notte:
    candidati ← oggetti il cui blocco intero sta nella loro finestra a partire da t
               (contando anche il tempo di puntamento dalla posizione attuale)
    se nessuno: t ← inizio della prossima finestra di qualcuno; continua
    scegli o con merito massimo
    aggiungi il blocco [t, t + puntamento + blocco] al piano
    aggiorna le visite di o (la prossima non prima di t + 45 min)
    t ← fine del blocco, posizione ← quella di o
```

Il risultato elenca anche gli oggetti esclusi e il perché (mai sopra l'orizzonte,
troppo deboli, troppo veloci, finestra troppo breve).

## Passo 5: ripianificare

Il piano è valido finché la NEOCP non cambia. A ogni aggiornamento (lo stesso momento in
cui girano gli avvisi):

- i blocchi già fatti o in corso restano;
- il resto si ricalcola da "adesso";
- se cambia qualcosa di importante (entra un oggetto, ne esce uno, cambia l'ordine dei
  prossimi 30 minuti) l'avviso lo dice: "Piano aggiornato: P12abc inserito alle 23:40".

## Dal piano al telescopio

Il piano è già nella forma che serve ai programmi di controllo: per ogni blocco nome,
ora di inizio, RA/Dec all'inizio, moto (per l'inseguimento sull'oggetto), numero e
durata delle pose. Tre uscite, in ordine di sforzo:

1. **File**: CSV del piano, elementi orbitali in formato MPC per i planetari
   (Cartes du Ciel, Stellarium, TheSkyX), e una sequenza per lo scheduler usato dal gruppo
   (N.I.N.A., Ekos, ACP: da decidere con gli astrofili).
2. **Ponte locale**: un piccolo servizio sul PC del telescopio che riceve il prossimo
   blocco dall'app (le pagine HTTPS possono chiamare `localhost`) e lo passa ad ASCOM
   Alpaca, INDI o all'interfaccia remota di N.I.N.A. Il ponte segnala quando il blocco è
   finito, e l'app passa al successivo: il dispatch del passo 4 diventa automatico.
3. **Hoshimushi** come ponte per chi usa quella camera.

## Limiti noti e prossimi passi

- La Luna non è ancora nel modello (distanza e fase).
- Gli ostacoli sull'orizzonte non ci sono ancora.
- La magnitudine limite e i tempi morti vanno tarati sulle notti reali del gruppo.
- L'incertezza della posizione (grande per archi corti e oggetti non visti da giorni)
  potrebbe decidere quante pose a mosaico servono: oggi entra solo nel fattore età.
