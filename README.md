# Liftly

Diario di palestra: web app installabile (PWA), funziona offline, nessun account.
Più utenti sullo stesso dispositivo, ognuno con i propri dati.

## Funzioni

- **Utenti**: crei più utenti (senza password) e passi dall'uno all'altro dall'avatar in alto.
  Esercizi, allenamenti, schede, peso, statistiche e impostazioni sono separati per utente.
- **Esercizi / macchinari**: li crei tu con il "+" (nome, gruppo muscolare, attrezzo, note, corpo libero).
- **Allenamenti**: liberi, da una **scheda**, oppure **ripetendo** un allenamento passato scelto per giorno.
  Per ogni serie: kg, ripetizioni, RPE o RIR, note e flag **R** riscaldamento · **C** cedimento · **D** drop set.
  Superserie (A, B, C…) tra esercizi. Come segnaposto vengono mostrati i valori dell'ultima volta.
- **Peso corporeo** registrato a parte, con media mobile a 7 giorni.
- **Dashboard**: allenamenti e frequenza, volume settimanale, serie per gruppo muscolare, calendario,
  progressi per esercizio (1RM stimato, carico max, volume, medie), record personali, forza relativa.
  Filtri per periodo (4 settimane, 3/6 mesi, 1 anno, tutto, date personalizzate).
- **Sincronizzazione** telefono ↔ PC tramite un Gist segreto di GitHub (Impostazioni → incolla un token
  fine-grained con il solo permesso *Gists: Read and write*). Merge record per record: vince la modifica più recente.
- **Backup**: esportazione JSON e CSV per Excel. Un backup JSON si può *ripristinare* (tutto torna com'era) o
  *unire* ai dati attuali (vince la modifica più recente, cancellazioni comprese).

I dati stanno nel browser (IndexedDB) e, se attivi la sincronizzazione, nel tuo Gist segreto: non compare negli elenchi, ma chi ne ha l'indirizzo può leggerlo.

## Sviluppo

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # build di produzione in dist/
npm test         # test delle statistiche (vitest)
```

Regole di calcolo, campi dei dati ed export: [docs/metriche.md](docs/metriche.md).

Stack: React + TypeScript + Vite, Dexie (IndexedDB), grafici SVG scritti a mano, vite-plugin-pwa.

## Pubblicazione

Il workflow `.github/workflows/deploy.yml` pubblica su GitHub Pages a ogni push su `main`
(Settings → Pages → Source: *GitHub Actions*). L'app sarà su `https://<utente>.github.io/gym-app/`.

## Licenza
[MIT](LICENSE)
