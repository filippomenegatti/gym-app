import { useEffect, useRef, useState } from 'react'
import { Segmented, TopBar } from '../components/ui'
import { db, LEGACY_USER, muscleRoles, secondaryGroups, TABLES, type EffortScale, type Profile } from '../lib/db'
import { bodyWeightAt, effectiveLoad, isWorking } from '../lib/stats'
import { flushAll, notify, save, useProfile, USER_COLORS } from '../lib/store'
import { Avatar, UsersSection, userLabel } from '../components/Users'
import { isCompleteBackup } from '../lib/backup'
import { connect, disconnect, exportDump, mergeDump, restoreDump, syncFresh, syncNow, useSyncState, type Dump } from '../lib/sync'
import { APP_VERSION, BUILD_TIME, clearDiag, diagReport, useFreezes } from '../lib/diag'
import { todayISO } from '../lib/util'

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function SettingsPage() {
  const profile = useProfile()
  const setProfile = (patch: Partial<Profile>) => save<Profile>('profile', { ...profile, ...patch })
  const [name, setName] = useState<string | null>(null)

  return (
    <>
      <TopBar title="Impostazioni" />
      <div className="stack">
        <section className="card stack">
          <div className="row">
            <Avatar user={profile} size={36} />
            <h2 style={{ margin: 0 }}>Profilo di {userLabel(profile)}</h2>
          </div>
          <label className="field">
            <span>Nome</span>
            <input
              className="input"
              value={name ?? profile.name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (name != null && name.trim() !== profile.name) void setProfile({ name: name.trim() })
                setName(null)
              }}
            />
          </label>
          <div className="field">
            <span>Colore</span>
            <div className="row">
              {Array.from({ length: USER_COLORS }, (_, c) => (
                <button
                  key={c}
                  className={`color-dot${(profile.color ?? 0) === c ? ' on' : ''}`}
                  style={{ background: `var(--avatar-${c})` }}
                  aria-label={`Colore ${c + 1}`}
                  aria-pressed={(profile.color ?? 0) === c}
                  onClick={() => setProfile({ color: c })}
                />
              ))}
            </div>
          </div>
          <div className="field">
            <span>Intensità per serie</span>
            <Segmented<EffortScale>
              value={profile.effortScale}
              onChange={(v) => setProfile({ effortScale: v })}
              options={[
                { value: 'rpe', label: 'RPE (1–10)' },
                { value: 'rir', label: 'RIR (rip. in riserva)' },
                { value: 'none', label: 'Nessuna' },
              ]}
            />
          </div>
          <div className="small muted">
            Flag delle serie: <b>R</b> riscaldamento (escluse dalle statistiche), <b>C</b> cedimento, <b>D</b> drop set. Unità: kg.
          </div>
        </section>

        <UsersSection />
        <SyncSection />
        <BackupSection />
        <DiagnosticsSection />

        <div className="small muted center">
          Liftly {APP_VERSION} · i dati restano sul tuo dispositivo{useSyncState().configured ? ' e nel tuo Gist segreto' : ''}
        </div>
      </div>
    </>
  )
}

function SyncSection() {
  const s = useSyncState()
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const statusText =
    s.status === 'syncing'
      ? 'Sincronizzazione in corso…'
      : s.status === 'error'
        ? `Errore: ${s.error}`
        : s.status === 'offline'
          ? 'Sei offline: sincronizzerò appena torni online.'
          : s.lastSync
            ? `Ultima sincronizzazione: ${new Date(s.lastSync).toLocaleString('it-IT')}`
            : ''

  return (
    <section className="card stack">
      <h2>Sincronizzazione telefono ↔ PC</h2>
      {s.configured ? (
        <>
          <div className="row">
            <span className={`sync-dot ${s.status}`} />
            <span className="small">{statusText || 'Collegato'}</span>
          </div>
          <div className="small muted">La sincronizzazione è automatica: all'apertura, dopo ogni modifica e quando torni sull'app.</div>
          <div className="row">
            <button className="btn" onClick={() => syncNow()} disabled={s.status === 'syncing'}>
              Sincronizza ora
            </button>
            <button
              className="btn danger"
              onClick={() => {
                if (confirm('Scollegare questo dispositivo? I dati locali restano, ma non verranno più sincronizzati.')) disconnect()
              }}
            >
              Scollega
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="small">
            I dati vengono salvati in un <b>Gist segreto</b> del tuo account GitHub: non compare negli elenchi, ma chi ne ha l'indirizzo può leggerlo. Serve un token, da creare una volta e incollare su ogni dispositivo:
          </div>
          <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
            <li>
              Apri{' '}
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
                GitHub → Fine-grained token
              </a>
            </li>
            <li>Nome: "Liftly", scadenza a piacere (anche "No expiration")</li>
            <li>
              In <b>Permissions → Account permissions</b> imposta <b>Gists: Read and write</b> (nient'altro)
            </li>
            <li>Genera il token, copialo e incollalo qui sotto, sia sul telefono che sul PC</li>
          </ol>
          <input className="input" type="password" autoComplete="off" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />
          {s.status === 'error' && <div className="small" style={{ color: 'var(--danger)' }}>{s.error}</div>}
          <button
            className="btn primary"
            disabled={!token.trim() || busy}
            onClick={async () => {
              setBusy(true)
              await connect(token)
              setBusy(false)
              setToken('')
            }}
          >
            {busy ? 'Collegamento…' : 'Collega'}
          </button>
          <div className="small muted">Il token resta solo in questo browser. Se sul Gist ci sono già dati (dall'altro dispositivo), verranno uniti a quelli presenti qui.</div>
        </>
      )}
    </section>
  )
}

const countLive = (d: Dump, t: keyof Dump['data']) => d.data[t].filter((r) => !r.deleted).length

function BackupSection() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [pending, setPending] = useState<Dump | null>(null)
  const [busy, setBusy] = useState(false)
  const synced = useSyncState().configured
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function exportJSON() {
    download(`liftly-backup-${todayISO()}.json`, JSON.stringify(await exportDump(), null, 1), 'application/json')
  }

  async function exportCSV() {
    const [workouts, exercises, bws, users, templates] = await Promise.all([db.workouts.toArray(), db.exercises.toArray(), db.bodyWeights.toArray(), db.profile.toArray(), db.templates.toArray()])
    const exMap = new Map(exercises.map((e) => [e.id, e]))
    const tplMap = new Map(templates.map((t) => [t.id, t]))
    const owner = (id?: string) => id ?? LEGACY_USER
    const bwOf = new Map<string, typeof bws>()
    for (const b of [...bws].filter((b) => !b.deleted).sort((a, b) => a.date.localeCompare(b.date))) bwOf.set(owner(b.userId), [...(bwOf.get(owner(b.userId)) ?? []), b])
    const userName = (id?: string) => users.find((u) => u.id === (id ?? LEGACY_USER))?.name ?? ''
    const liveUser = (id?: string) => !users.find((u) => u.id === (id ?? LEGACY_USER))?.deleted
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v)
      return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const num = (n: number | null) => (n == null ? '' : String(n).replace('.', ','))
    const rows = [['utente', 'data', 'allenamento', 'esercizio', 'gruppo', 'gruppi_secondari', 'serie', 'kg', 'peso_a_vuoto', 'ripetizioni', 'rpe', 'rir', 'riscaldamento', 'cedimento', 'dropset', 'superserie', 'note', 'id_allenamento', 'id_esercizio', 'gruppi_principali', 'scheda', 'routine', 'corpo_libero', 'carico_totale_kg', 'sequenza_drop', 'rir_obiettivo', 'sostituisce']]
    for (const w of workouts.filter((w) => !w.deleted && liveUser(w.userId)).sort((a, b) => a.date.localeCompare(b.date)))
      for (const we of w.exercises)
        we.sets.forEach((s, i) => {
          if (!isWorking(s) && !s.warmup) return
          const ex = exMap.get(we.exerciseId)
          const tpl = w.templateId ? tplMap.get(w.templateId) : undefined
          const load = s.weight == null && !ex?.bodyweight ? null : effectiveLoad(s, ex, bodyWeightAt(bwOf.get(owner(w.userId)) ?? [], w.date), we.baseWeight ?? 0)
          rows.push([
            userName(w.userId), w.date, w.name, ex?.name ?? '', ex?.muscleGroup ?? '', secondaryGroups(ex).join(', '), String(i + 1), num(s.weight), num(we.baseWeight ?? 0), num(s.reps), num(s.rpe), num(s.rir), s.warmup ? 'sì' : '', s.failure ? 'sì' : '', s.dropset ? 'sì' : '', we.superset, s.notes,
            w.id, we.exerciseId, muscleRoles(ex).primary.join(', '), tpl?.name ?? '', tpl?.routine ?? '', ex?.bodyweight ? 'sì' : '', num(load == null ? null : Math.round(load * 100) / 100), s.chain ?? '', we.rirTarget ? (we.rirTarget.min === we.rirTarget.max ? String(we.rirTarget.min) : `${we.rirTarget.min}-${we.rirTarget.max}`) : '', we.substituteFor ? (exMap.get(we.substituteFor)?.name ?? '') : '',
          ])
        })
    download(`liftly-serie-${todayISO()}.csv`, '﻿' + rows.map((r) => r.map(esc).join(';')).join('\n'), 'text/csv')
    const bwRows = [['utente', 'data', 'peso_kg'], ...bws.filter((b) => !b.deleted && liveUser(b.userId)).sort((a, b) => a.date.localeCompare(b.date)).map((b) => [esc(userName(b.userId)), b.date, num(b.weight)])]
    download(`liftly-peso-${todayISO()}.csv`, '﻿' + bwRows.map((r) => r.join(';')).join('\n'), 'text/csv')
  }

  /** Reads the file only: what to do with it is chosen after seeing what it holds. */
  async function readBackup(file: File) {
    setMsg('')
    setPending(null)
    try {
      const dump = JSON.parse(await file.text()) as Dump
      if (dump.version !== 1 || !isCompleteBackup(dump.data)) throw new Error()
      setPending(dump)
    } catch {
      setMsg('File non valido.')
    }
  }

  /** `action` returns the message to show, or null if the user changed their mind. */
  async function applyBackup(action: (dump: Dump) => Promise<string | null>) {
    if (!pending || busy) return
    setBusy(true)
    try {
      await flushAll()
      const done = await action(pending)
      setMsg(done ?? '')
      if (done === null) return
      notify()
      setPending(null)
    } catch (e) {
      setMsg(`Importazione non riuscita, i dati non sono cambiati: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  function restoreBackup() {
    void applyBackup(async (dump) => {
      // Changes made elsewhere must be here first: those the restore doesn't know about would win at the next sync.
      if (synced) setMsg('Scarico le ultime modifiche…')
      const fresh = !synced || (await syncFresh())
      if (!mounted.current) return null
      const where = synced && fresh ? ', anche dagli altri dispositivi sincronizzati' : ''
      const stale = fresh ? '' : ' Non riesco a scaricare le ultime modifiche dal Gist: quelle fatte su altri dispositivi potrebbero prevalere sul backup.'
      if (!confirm(`Riportare i dati di tutti gli utenti a com'erano nel backup? Ciò che è stato aggiunto o modificato dopo verrà eliminato${where}.${stale}`)) return null
      const r = await restoreDump(dump.data)
      return (r.restored || r.removed ? `Backup ripristinato: ${r.restored} voci ripristinate, ${r.removed} eliminate.` : 'I dati sono già uguali al backup.') + stale
    })
  }

  function mergeBackup() {
    void applyBackup(async (dump) => {
      await mergeDump(dump)
      return 'Backup unito ai dati esistenti.'
    })
  }

  async function wipe() {
    if (!confirm('Eliminare TUTTI i dati (anche dagli altri dispositivi sincronizzati)?')) return
    if (!confirm('Sei sicuro? Questa operazione non si può annullare.')) return
    const now = Date.now()
    await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
      for (const t of TABLES) await db.table(t).toCollection().modify({ deleted: 1, updatedAt: now })
    })
    notify()
    setMsg('Dati eliminati.')
  }

  return (
    <section className="card stack">
      <h2>Backup ed esportazione</h2>
      <div className="row wrap">
        <button className="btn" onClick={exportJSON}>
          Esporta backup (JSON)
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy}>
          Importa backup
        </button>
        <button className="btn" onClick={exportCSV}>
          Esporta CSV (Excel)
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f && !busy) void readBackup(f)
          e.target.value = ''
        }}
      />
      {pending && (
        <div className="stack">
          <div>
            Backup del {new Date(pending.exportedAt).toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })}: {countLive(pending, 'workouts')} allenamenti, {countLive(pending, 'exercises')} esercizi,{' '}
            {countLive(pending, 'bodyWeights')} pesate, {countLive(pending, 'templates')} schede.
          </div>
          <div className="small muted">
            <b>Ripristina</b> riporta tutto com'era nel backup. <b>Unisci</b> tiene la versione più recente di ogni voce: quello che hai modificato o eliminato dopo il backup resta com'è ora.
          </div>
          <div className="row wrap">
            <button className="btn primary" onClick={restoreBackup} disabled={busy}>
              Ripristina
            </button>
            <button className="btn" onClick={mergeBackup} disabled={busy}>
              Unisci
            </button>
            <button className="btn" onClick={() => setPending(null)} disabled={busy}>
              Annulla
            </button>
          </div>
        </div>
      )}
      {msg && <div className="small muted">{msg}</div>}
      <button className="btn danger" onClick={wipe}>
        Elimina tutti i dati (di tutti gli utenti)
      </button>
    </section>
  )
}

function DiagnosticsSection() {
  const freezes = useFreezes()
  const [msg, setMsg] = useState('')
  const fmt = (t: number) => new Date(t).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })

  async function copy() {
    const text = await diagReport()
    try {
      await navigator.clipboard.writeText(text)
      setMsg('Rapporto copiato: incollalo in un messaggio.')
    } catch {
      download(`liftly-diagnostica-${todayISO()}.txt`, text, 'text/plain')
      setMsg('Rapporto scaricato come file.')
    }
  }

  return (
    <section className="card stack">
      <h2>Diagnostica</h2>
      <div className="small muted">
        Versione {APP_VERSION} del {new Date(BUILD_TIME).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}. Se l'app si blocca per mezzo secondo o
        più, il blocco viene annotato qui (solo su questo dispositivo) con quello che stava succedendo.
      </div>
      {freezes.length ? (
        <div className="stack" style={{ gap: 4 }}>
          {[...freezes]
            .reverse()
            .slice(0, 5)
            .map((f) => (
              <div key={f.t} className="small">
                {fmt(f.t)} · <b>{(f.ms / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} s</b> su {f.route}
              </div>
            ))}
          {freezes.length > 5 && <div className="small muted">e altri {freezes.length - 5}</div>}
        </div>
      ) : (
        <div className="small">Nessun blocco registrato.</div>
      )}
      <div className="row wrap">
        <button className="btn" onClick={copy}>
          Copia rapporto
        </button>
        {freezes.length > 0 && (
          <button className="btn" onClick={clearDiag}>
            Azzera
          </button>
        )}
      </div>
      {msg && <div className="small muted">{msg}</div>}
    </section>
  )
}
