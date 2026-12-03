import { useRef, useState } from 'react'
import { Segmented, TopBar } from '../components/ui'
import { db, TABLES, type EffortScale, type Profile } from '../lib/db'
import { isWorking } from '../lib/stats'
import { DEFAULT_PROFILE, notify, save, useProfile } from '../lib/store'
import { connect, disconnect, exportDump, mergeDump, syncNow, useSyncState, type Dump } from '../lib/sync'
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
  const setProfile = (patch: Partial<Profile>) => save<Profile>('profile', { ...DEFAULT_PROFILE, ...profile, ...patch })
  const [name, setName] = useState<string | null>(null)

  return (
    <>
      <TopBar title="Impostazioni" />
      <div className="stack">
        <section className="card stack">
          <h2>Profilo</h2>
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

        <SyncSection />
        <BackupSection />

        <div className="small muted center">Gym App · i dati restano sul tuo dispositivo{useSyncState().configured ? ' e nel tuo Gist privato' : ''}</div>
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
            I dati vengono salvati in un <b>Gist privato</b> del tuo account GitHub. Serve un token, da creare una volta e incollare su ogni dispositivo:
          </div>
          <ol className="small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
            <li>
              Apri{' '}
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">
                GitHub → Fine-grained token
              </a>
            </li>
            <li>Nome: "Gym App", scadenza a piacere (anche "No expiration")</li>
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

function BackupSection() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')

  async function exportJSON() {
    download(`gym-backup-${todayISO()}.json`, JSON.stringify(await exportDump(), null, 1), 'application/json')
  }

  async function exportCSV() {
    const [workouts, exercises, bws] = await Promise.all([db.workouts.toArray(), db.exercises.toArray(), db.bodyWeights.toArray()])
    const exMap = new Map(exercises.map((e) => [e.id, e]))
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v)
      return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const num = (n: number | null) => (n == null ? '' : String(n).replace('.', ','))
    const rows = [['data', 'allenamento', 'esercizio', 'gruppo', 'serie', 'kg', 'ripetizioni', 'rpe', 'rir', 'riscaldamento', 'cedimento', 'dropset', 'superserie', 'note']]
    for (const w of workouts.filter((w) => !w.deleted).sort((a, b) => a.date.localeCompare(b.date)))
      for (const we of w.exercises)
        we.sets.forEach((s, i) => {
          if (!isWorking(s) && !s.warmup) return
          const ex = exMap.get(we.exerciseId)
          rows.push([w.date, w.name, ex?.name ?? '', ex?.muscleGroup ?? '', String(i + 1), num(s.weight), num(s.reps), num(s.rpe), num(s.rir), s.warmup ? 'sì' : '', s.failure ? 'sì' : '', s.dropset ? 'sì' : '', we.superset, s.notes])
        })
    download(`gym-serie-${todayISO()}.csv`, '﻿' + rows.map((r) => r.map(esc).join(';')).join('\n'), 'text/csv')
    const bwRows = [['data', 'peso_kg'], ...bws.filter((b) => !b.deleted).sort((a, b) => a.date.localeCompare(b.date)).map((b) => [b.date, num(b.weight)])]
    download(`gym-peso-${todayISO()}.csv`, '﻿' + bwRows.map((r) => r.join(';')).join('\n'), 'text/csv')
  }

  async function importJSON(file: File) {
    try {
      const dump = JSON.parse(await file.text()) as Dump
      if (dump.version !== 1 || !dump.data) throw new Error()
      await mergeDump(dump)
      notify()
      setMsg('Backup importato e unito ai dati esistenti.')
    } catch {
      setMsg('File non valido.')
    }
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
        <button className="btn" onClick={() => fileRef.current?.click()}>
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
          if (f) void importJSON(f)
          e.target.value = ''
        }}
      />
      {msg && <div className="small muted">{msg}</div>}
      <button className="btn danger" onClick={wipe}>
        Elimina tutti i dati
      </button>
    </section>
  )
}
