# Liftly: metriche, semantica delle serie e routine proposta

Riscontro tecnico sulla richiesta «feedback funzionale e richiesta di implementazione», pensato anche per una revisione esterna. Descrive lo stato del codice **dopo** l'intervento; dove serve indica com'era prima.

## 1. Stato delle funzionalità

| Funzione | Stato | Dove | Definizione effettiva |
|---|---|---|---|
| Serie allenanti reali | c'era | `stats.ts` `isWorking`, `workoutSummary` | serie non di riscaldamento con ripetizioni > 0; totale fisico, non ponderato |
| Volume diretto / indiretto / equivalente | **nuovo** (prima solo equivalente) | `stats.ts` `muscleVolume`; `MuscleSets.tsx` | per gruppo: dirette, indirette grezze, equivalenti = dirette + 0,5 × indirette, più gli esercizi che contribuiscono |
| Più gruppi principali | **nuovo** | `db.ts` `Exercise.otherPrimaryGroups`, `muscleRoles` | ogni gruppo principale vale 1 per serie |
| Finestra mobile 7 giorni | c'era | `Dashboard.tsx` | dal giorno di riferimento − 6 al giorno di riferimento, estremi inclusi (date locali) |
| Finestra 28 giorni / media settimanale | c'era, ora documentata | filtro «4 sett.» + «Media nel periodo» | totale nel periodo ÷ settimane, contate dal primo allenamento se cade dentro il periodo (vedi §3) |
| Progressione per esercizio | c'era | `ExerciseDetail.tsx`, tabella in dashboard | carico, ripetizioni, serie, 1RM stimato per seduta |
| RIR / RPE | c'era | `SetEntry.rir`, `SetEntry.rpe` | facoltativo, per serie; vuoto = `null` (diverso da 0); nessun valore dedotto; una scala per utente |
| Percentuale di cedimento + copertura | **nuovo** | `stats.ts` `effortStats`; riquadro «Serie a cedimento» | serie segnate C ÷ serie allenanti; a parte, % di serie con RIR/RPE inserito |
| Frequenza per muscolo | **nuovo** | `muscleVolume` (`directDays`, `indirectOnlyDays`) | giorni distinti con stimolo diretto; a parte, i giorni con solo stimolo indiretto |
| Tempo dall'ultimo stimolo | **nuovo** (P1, banale) | dettaglio del gruppo | giorni dall'ultima serie diretta; non è una misura di recupero |
| Aderenza alla routine | **nuovo** | `stats.ts` `routineAdherence`; scheda «Aderenza» | vedi §6 |
| Volume pianificato per muscolo | **nuovo** (P1) | `Routines.tsx` `PlannedVolume` | stesso algoritmo applicato alle serie delle schede |
| Pianificato vs svolto per muscolo | **nuovo (v2)** | `stats.ts` `planVsDone`; vista «Settimana» di «Serie per gruppo muscolare» | vedi §8 |
| Record personali | c'era | `prHistory` | carico massimo, 1RM stimato, volume seduta; per esercizio (= macchina/variante, perché ogni macchina è un esercizio a sé) |
| 1RM stimato | c'era | `estimate1RM` | Epley `kg × (1 + rip/30)`, solo fino a 12 ripetizioni |
| Tonnellaggio | c'era | `ExerciseDetail.tsx` («Volume per seduta») | Σ kg × rip., con peso a vuoto e peso corporeo inclusi; solo nella pagina dell'esercizio |
| Trend del peso corporeo | c'era | `BodyWeight.tsx` | pesate + media mobile di 7 giorni di calendario sulle sole pesate, senza interpolazione |
| Cardio | assente, di proposito | — | escluso fin dall'inizio su richiesta dell'utente; la routine non lo include |

## 2. Gruppi muscolari: ruoli, pesi, modifiche al catalogo

- **Modello.** `Exercise.muscleGroup` è il gruppo principale. Se l'esercizio è «multiarticolare» (`compound`), ha anche `otherPrimaryGroups` (altri principali, **nuovo campo**) e `secondaryGroups`.
- **Ruoli.** Calcolati da un'unica funzione, `muscleRoles(ex)` in `db.ts`:
  - nomi ripuliti dagli spazi, senza duplicati, senza distinguere maiuscole e minuscole (vale la prima grafia);
  - un gruppo che compare sia come principale sia come secondario conta **solo come principale**;
  - un esercizio senza gruppo va in «Senza gruppo».
- **Pesi.** Centralizzati in `SET_WEIGHTS = { primary: 1, secondary: 0.5 }` (`db.ts`), non normalizzati: 3 serie di RDL contano 3 per i femorali, 3 per i glutei e 1,5 per gli erettori, ma restano 3 serie fisiche. Nessun editor dei pesi nell'interfaccia.
- **Gerarchia dei gruppi.** Non c'è una tassonomia padre/figlio: i gruppi sono etichette libere scelte dall'utente. Quindi non si possono sommare un padre e un figlio, ma due nomi diversi per lo stesso muscolo (es. «Dorso» e «Gran dorsale») restano due gruppi: sta all'utente usarne uno. Per questo la routine proposta usa «Dorso» sia per la lat machine sia per i rematori.
- **Modifiche al catalogo (compromesso consapevole).** Le associazioni **non** sono salvate negli allenamenti: cambiarle su un esercizio ricalcola anche lo storico.
  - È una richiesta esplicita fatta in precedenza dall'utente («vorrei modificare anche gli esercizi precedenti»).
  - Il peso a vuoto, invece, è salvato nell'allenamento perché cambia il carico reale.
  - Una copia per allenamento è possibile (`WorkoutExercise.roles`), ma andrebbe in conflitto con quella scelta: serve una decisione dell'utente.

## 3. Semantica delle serie e finestre temporali

- **Serie allenante.** `!warmup && reps > 0`. Le serie di riscaldamento (R) e quelle senza ripetizioni non contano mai nel volume, nei record, nel cedimento o nell'aderenza.
- **Drop set (D).** Ogni segmento resta una riga a sé con carico e ripetizioni. Dalla v2 i segmenti collegati formano **una sola serie** (vedi §8); le righe D registrate prima della v2 non hanno collegamento e contano ancora una per una.
- **Superserie.** Ogni esercizio conta le proprie serie; la lettera di superserie non cambia i conteggi.
- **Esercizi unilaterali.** Convenzione: una riga = una serie fatta con entrambi i lati, con le ripetizioni di un lato. Non c'è un campo «unilaterale», quindi niente viene raddoppiato.
- **Corpo libero.** Carico = peso corporeo del giorno (l'ultima pesata precedente, altrimenti la prima successiva) + kg inseriti (zavorra; valore negativo per l'assistito).
- **Cedimento.** Il flag C è un dato distinto dal RIR. Non si deduce RIR 0 dal flag né il cedimento da RIR 0, e non vengono segnalate le incoerenze.
  - **Limite:** il flag è booleano, quindi «non a cedimento» e «non segnato» non si distinguono. La copertura mostrata è quella di RIR/RPE, che invece distingue il dato mancante.
- **Finestre.**
  - «Ultimi 7 giorni»: dal giorno di fine del periodo − 6 al giorno di fine, estremi inclusi.
  - «Media nel periodo»: totale ÷ (giorni / 7), con i giorni contati dal **primo allenamento in assoluto**, se questo cade dentro il periodo.
  - Questa regola evita di diluire la media con settimane in cui l'app non era ancora usata. Quando succede, la dashboard lo indica («storico di N giorni»). Con 28 giorni e uno storico completo è esattamente totale ÷ 4.
- **Date.** Tutte locali (`YYYY-MM-DD`, nessuna ora). I test girano con fuso Europe/Rome e coprono il cambio dell'ora.

## 4. Metriche P0/P1: valutazione

- **Utili e implementate:** volume diretto/indiretto/equivalente con dettaglio per esercizio, frequenza diretta e solo indiretta, cedimento con copertura, aderenza, volume pianificato.
- **Ridondante:** «volume mobile 28 giorni» come vista separata. Esiste già con il filtro «4 sett.» + «Media nel periodo»; una terza opzione avrebbe solo affollato la schermata.
- **Fascia 10–20:** è rimasta, come **riferimento** e non come semaforo di prontezza. L'utente la usa e la conosce; lo stato è sempre scritto in chiaro («sotto», «in fascia», «sopra»).
- **Troppo costoso o fuorviante per ora:**
  - un «recupero» fisiologico (resta solo «giorni dall'ultimo stimolo diretto»);
  - i record per fascia di ripetizioni (con uno storico così breve producono rumore);
  - il pianificato vs svolto per singolo muscolo: è fattibile riusando `muscleVolume` su schede e allenamenti, ed è il primo candidato del backlog.
- **Backlog P1 proposto:**
  1. pianificato vs svolto per muscolo, settimana in corso vs settimana conclusa;
  2. opzione «drop set = 1 serie»;
  3. copia dei ruoli muscolari per allenamento (se l'utente cambia idea sul §2);
  4. flag di cedimento a tre stati (sì / no / non indicato).

## 5. Export

- **CSV delle serie** (`liftly-serie-*.csv`): include le serie allenanti e quelle di riscaldamento (colonna `riscaldamento`). Alle colonne esistenti ne sono state **aggiunte in fondo** altre, per non rompere i fogli già fatti:
  - `id_allenamento` e `id_esercizio`;
  - `gruppi_principali` (tutti i principali);
  - `scheda` e `routine`;
  - `corpo_libero`;
  - `carico_totale_kg` (dischi + peso a vuoto salvato + peso corporeo, se a corpo libero).
- **Colonne aggiunte nella v2 (in fondo):** `sequenza_drop` (identificativo condiviso dai segmenti di un drop set collegato; vuoto per le serie normali e per lo storico) e `rir_obiettivo` (es. `1-3`, copiato dalla scheda; vuoto se assente).
- **Cosa manca nel CSV:** i coefficienti (costanti: 1 e 0,5, documentati qui), il flag `facoltativa` delle schede e lo storico delle associazioni (che non esiste, vedi §2).
- **Backup JSON:** contiene **tutto** (tutte le tabelle, con id, flag, campi nuovi e cancellazioni). È il formato adatto a ricostruire ogni metrica.
- **Compatibilità:**
  - l'import JSON è invariato;
  - i campi nuovi (`otherPrimaryGroups`, `routine`, `optional`; nella v2 `SetEntry.chain`, `TemplateExercise.rir`, `WorkoutExercise.rirTarget`) sono opzionali, quindi nessuna migrazione del database;
  - i backup e i dispositivi vecchi restano compatibili; un dispositivo non aggiornato ignora i campi nuovi finché non si aggiorna.

## 6. Routine proposta e aderenza

- **Come si aggiunge.** Allenamenti → Schede → «Aggiungi una routine proposta». Non viene mai aggiunta automaticamente.
- **Abbinamento degli esercizi.** Per ogni esercizio della routine l'app propone un tuo esercizio con lo stesso nome o con un sinonimo, ignorando maiuscole, accenti e punteggiatura (es. «Stacco rumeno» per «RDL bilanciere»). Puoi cambiare ogni abbinamento, oppure scegliere «Crea nuovo».
- **Cosa crea e cosa non tocca.**
  - Crea solo esercizi nuovi, con le associazioni della tabella e i gruppi scritti come nel tuo catalogo, e 4 schede normali con `routine = "Lower / Upper / Full"`.
  - La domenica ha `optional = true`.
  - Gli esercizi esistenti non vengono modificati: se ne riusi uno, contano le **sue** associazioni.
  - Se la routine esiste già, non viene duplicata.
- **Differenze rispetto alla proposta:**
  - «Convergent lat machine» → «Lat machine convergente».
  - «Panatta chest press» → «Chest press»; il sinonimo trova anche «Panatta chest press».
  - «Gran dorsale» → «Dorso», per non duplicare un gruppo esistente.
  - Abduttori e cardio non sono inclusi: l'abductor machine non è nella routine e il cardio non è supportato.
  - Il recupero è solo testo nelle note: niente timer, come da scelta originale.
  - Nessun carico iniziale.
- **Note.** Ripetizioni obiettivo nel campo «Ripetizioni obiettivo». RIR obiettivo e recupero nelle note di ogni esercizio: multiarticolari RIR 1–3, 2–4 min; isolamento RIR 0–2, 1,5–2 min. Progressione doppia nelle note della scheda; nessun aumento automatico.
- **Aderenza.**
  - Dalla v2 le settimane sono di calendario, da lunedì a domenica (ora locale), a partire dalla settimana della prima seduta della routine. Prima erano blocchi di 7 giorni dalla prima seduta.
  - In ogni blocco conta il numero di schede obbligatorie **diverse** svolte almeno una volta, in qualsiasi giorno. Spostare una seduta non penalizza; ripetere la stessa scheda non compensa quella mancante.
  - Una seduta parziale conta (basta 1 serie allenante); una vuota no.
  - Le facoltative sono «extra» e non entrano mai nel denominatore.
  - La settimana in corso è mostrata a parte («finora X su 3») e non entra nella percentuale.
  - Se la routine inizia a metà settimana, quella prima settimana conta comunque per intero (limite noto).

### Volume pianificato per muscolo (algoritmo reale, test `planned volume per muscle`)

Con tutti gli esercizi creati dalla routine (nessun esercizio riusato). Senza domenica: 57 serie fisiche; con domenica: 69.

| Gruppo | Dirette | Indirette | Equivalenti | Dirette (+dom.) | Indirette (+dom.) | Equivalenti (+dom.) |
|---|---:|---:|---:|---:|---:|---:|
| Dorso | 11 | 0 | 11 | 11 | 0 | 11 |
| Glutei | 8 | 6 | 11 | 8 | 6 | 11 |
| Quadricipiti | 11 | 0 | 11 | 11 | 0 | 11 |
| Femorali | 9 | 0 | 9 | 9 | 0 | 9 |
| Petto | 9 | 0 | 9 | 9 | 0 | 9 |
| Bicipiti | 2 | 11 | 7,5 | 4 | 11 | 9,5 |
| Tricipiti | 2 | 8 | 6 | 4 | 8 | 8 |
| Polpacci | 6 | 0 | 6 | 6 | 0 | 6 |
| Deltoidi anteriori | 2 | 6 | 5 | 2 | 6 | 5 |
| Deltoidi laterali | 3 | 2 | 4 | 6 | 2 | 7 |
| Erettori spinali | 0 | 6 | 3 | 0 | 6 | 3 |
| Deltoidi posteriori | 0 | 3 | 1,5 | 3 | 3 | 4,5 |
| Tibiali | — | — | — | 2 | 0 | 2 |

Nell'app la tabella si vede da Schede → «Volume pianificato» e usa gli esercizi effettivamente abbinati. Per esempio, se «RDL bilanciere» è abbinato a uno «Stacco rumeno» con solo i femorali, i glutei scendono a 5 dirette.

## 7. File, test, limiti

- **File:**
  - `src/lib/db.ts`: ruoli, pesi, campi nuovi;
  - `src/lib/stats.ts`: `muscleVolume`, `effortStats`, `routineAdherence`, `templateBlocks`;
  - `src/lib/presets.ts`: routine e abbinamento;
  - `src/components/MuscleSets.tsx`: barre impilate e dettaglio;
  - `src/components/Routines.tsx`: volume pianificato e finestra della routine;
  - `src/components/ExerciseForm.tsx`: altri gruppi principali;
  - `src/pages/Dashboard.tsx`, `Workouts.tsx`, `TemplateEditor.tsx`, `Settings.tsx` (CSV), `Exercises.tsx`, `ExerciseDetail.tsx`, `ExercisePicker.tsx`.
- **Test** (`npm test`, eseguiti anche prima di ogni pubblicazione): `src/lib/stats.test.ts`, 37 test (vedi §8 e §9). Coprono:
  - 3 principali + 4 secondarie = 5 equivalenti con 4 indirette grezze;
  - RDL = 3 serie fisiche;
  - riscaldamento escluso; nessun doppio conteggio; esercizio senza gruppo; periodo vuoto;
  - frequenza; cedimento e copertura RIR;
  - limiti delle finestre di 7 e 28 giorni; cambio dell'ora;
  - aderenza: domenica saltata, seduta spostata o parziale, seduta ripetuta, prima settimana in corso, allenamenti vuoti, blocchi fuori dal periodo;
  - routine: 57 + 12 = 69 serie, sinonimi, grafia dei gruppi, volume pianificato.
- **Prova end-to-end nel browser (Playwright):** creazione della routine con abbinamento di esercizi esistenti, routine già presente, campi routine e facoltativa, allenamento da scheda, dashboard (riquadri, barre, dettaglio, aderenza). Nessun errore in console.
- **Limiti residui:**
  - flag di cedimento a due soli stati;
  - associazioni muscolari senza storico;
  - pianificato vs svolto non ancora per muscolo;
  - i gruppi sono testo libero, quindi i sinonimi tra gruppi (es. «Dorso» e «Gran dorsale») restano a carico dell'utente.

## 8. Aggiornamento v2

### Pianificato vs svolto

- **Dove.** Vista «Settimana» della scheda «Serie per gruppo muscolare» (predefinita quando esiste una routine). Ogni gruppo mostra `svolte / pianificate` in serie equivalenti, con un segno sulla barra all'altezza del pianificato.
- **Periodo.** La settimana di calendario corrente, da lunedì a domenica, in ora locale (`calendarWeek`). Non dipende dal filtro del periodo. Le finestre mobili di 7 giorni e le medie restano nelle altre due viste.
- **Pianificato.** Le serie delle schede della routine, attribuite con la stessa `muscleVolume` usata per lo svolto. Di default solo le obbligatorie; il controllo «Con facoltative» aggiunge la domenica.
- **Routine di riferimento.** Quella dell'ultimo allenamento fatto da una sua scheda; se ce n'è più di una, si sceglie da un menu.
- **Svolto.** Tutte le serie allenanti della settimana, di qualsiasi allenamento, anche fuori routine o di domenica. Riscaldamento escluso.
- **Settimane parziali e obiettivi a zero.**
  - Nessun giudizio a settimana in corso: niente «sotto» o «in ritardo», solo il numero.
  - Nessun rapporto calcolato, quindi nessuna divisione per zero e nessun limite al 100%: un gruppo pianificato a 0 mostra comunque quanto hai fatto (es. `2 / 0`).
- **Riquadro «Muscoli in fascia».** Con la vista «Settimana» usa gli ultimi 7 giorni, come scritto nel riquadro.

### Drop set

- **Come si registra.** Premendo **D** su una serie, la si collega alla serie sopra: le due condividono `chain`, cioè l'id della serie iniziale. L'editor mostra il segmento con «↳» al posto del numero. Se sopra c'è una serie di riscaldamento o non c'è niente, D resta un semplice flag, come prima.
- **Volume muscolare, «Serie allenanti», calendario, aderenza e obiettivo «N × rip.».** Una sequenza collegata vale **1 serie**, con i coefficienti dell'esercizio.
- **Ripetizioni e tonnellaggio.** Includono tutti i segmenti. Esempio: 80×8 → 60×6 → 40×7 = 1 serie, 3 segmenti, 21 ripetizioni, 1.280 kg.
- **Cedimento.** Denominatore = serie (una sequenza = 1). La sequenza conta come cedimento se almeno un segmento ha C segnato; il cedimento non si deduce mai da D. Stessa regola per la copertura RIR/RPE.
- **Storico.** Nessuna ricostruzione: le righe D registrate prima della v2 contano ancora una per una. È una discontinuità di metodo; si distinguono dalla colonna CSV `sequenza_drop` vuota.
- **Limite.** Le medie per serie della tabella «Progressi per esercizio» e della pagina esercizio (ripetizioni e kg medi) restano calcolate per segmento.
- Contare un drop set come una serie è una convenzione di reporting, non un'equivalenza fisiologica.

### RIR obiettivo

- **Nella scheda.** Ogni esercizio ha due campi facoltativi, «RIR da / a», salvati come intervallo in `TemplateExercise.rir`:
  - un solo valore = obiettivo esatto;
  - estremi invertiti = scambiati;
  - valori limitati a 0–10;
  - svuotando un campo si cancella l'intervallo.
- **Nell'allenamento.** Iniziando dalla scheda, l'intervallo viene copiato in `WorkoutExercise.rirTarget` e mostrato accanto all'obiettivo («3 × 6-8 · RIR 1–3»). Non compila mai il RIR effettivo delle serie.
- **Compatibilità.** Le schede esistenti non hanno il campo e funzionano come prima; le note non vengono convertite. Le schede create d'ora in poi dalla routine proposta hanno RIR 1–3 sui multiarticolari e 0–2 sull'isolamento.

### Test aggiunti

Drop set (esempio 80/60/40, sequenze distinte, storico senza collegamento, cedimento contato una volta); pianificato vs svolto (stessa attribuzione, domenica fuori dal target ma dentro lo svolto, seduta spostata, settimana incompleta, volume extra non limitato, target zero); settimane lunedì–domenica anche al cambio dell'ora; intervalli RIR; aderenza aggiornata alle settimane di calendario.

## 9. Schede flessibili

- **Già presente:** il riordino degli esercizi con le frecce su/giù, sia nella scheda sia nell'allenamento. Già da prima, schede e allenamenti sono copie indipendenti: modificare una scheda non tocca gli allenamenti registrati.
- **Sostituisci (nella scheda).** Cambia l'esercizio di una riga e mantiene serie, ripetizioni obiettivo, RIR, superserie e note (dove si trova il recupero). Funzione: `replaceInTemplate`.
- **Sposta in un'altra scheda.** Dal menu della riga si sceglie la scheda di destinazione, anche della stessa routine; la riga finisce in fondo con la prescrizione invariata. Il totale della routine non cambia. Funzione: `moveBetweenTemplates`.
- **Sostituzione temporanea (nell'allenamento).** Dalle opzioni dell'esercizio, «Sostituisci esercizio (solo in questo allenamento)». Funzione: `substituteInWorkout`.
  - Restano numero di serie, ripetizioni e RIR obiettivo, note, flag e ripetizioni già scritte.
  - I kg vengono svuotati: il carico non passa da un esercizio all'altro. Il peso a vuoto diventa quello del nuovo esercizio.
  - Nel nuovo campo facoltativo `WorkoutExercise.substituteFor` resta l'esercizio pianificato, mostrato come «Al posto di …»; tornando all'esercizio originale il campo si cancella. La scheda non cambia.
- **Volume.** Il pianificato usa sempre le classificazioni degli esercizi presenti oggi nella scheda; lo svolto usa l'esercizio effettivamente fatto.
- **CSV.** In fondo c'è la nuova colonna `sostituisce`, con il nome dell'esercizio pianificato quando c'è stata una sostituzione temporanea.
- **Aggiornamento della routine (Giovedì).** Nella definizione della routine, la panca inclinata al multipower è sostituita da «Spinte manubri panca inclinata»:
  - 3 serie × 6-10, RIR 1–2, recupero 2–3 min;
  - Petto; secondari Tricipiti e Deltoidi anteriori;
  - nessun carico impostato.
- **Per chi ha già la routine.** Le schede non vengono riscritte in automatico. In Schede compare «Aggiornamento disponibile»: con una conferma, la riga della panca multipower nella scheda del giovedì diventa il nuovo esercizio (stessa posizione). L'esercizio viene riusato dal catalogo se ha lo stesso nome o un sinonimo (es. «Spinte con manubri su panca inclinata»), altrimenti viene creato. Funzioni: `findUpdate`, `applyUpdate`.
  - L'aggiornamento non viene più proposto se è già stato applicato o se quella riga è stata cambiata a mano.
  - Le serie restano 57 obbligatorie e 69 con la domenica; il volume pianificato per muscolo è invariato, perché i gruppi sono gli stessi della panca multipower proposta.
