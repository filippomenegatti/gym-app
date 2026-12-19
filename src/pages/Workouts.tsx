import { memo, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconChevron, IconPlus } from '../components/Icons'
import { pendingUpdates, PlannedVolume, PresetModal } from '../components/Routines'
import { PRESETS } from '../lib/presets'
import { Empty, Modal, MoreButton, Segmented, TopBar, useChunked } from '../components/ui'
import type { BodyWeight, Exercise, Template, Workout } from '../lib/db'
import { workoutSummary } from '../lib/stats'
import { save, useBodyWeights, useExerciseMap, useExercises, useTemplates, useWorkouts } from '../lib/store'
import { createEmptyWorkout, createFromTemplate, repeatWorkout } from '../lib/workouts'
import { fmtDate, todayISO, uid } from '../lib/util'

export function WorkoutsPage() {
  const [tab, setTab] = useState<'history' | 'templates'>(() => (sessionStorage.getItem('gym.wtab') as 'history') || 'history')
  const [newOpen, setNewOpen] = useState(false)
  const nav = useNavigate()
  const changeTab = (t: 'history' | 'templates') => {
    sessionStorage.setItem('gym.wtab', t)
    setTab(t)
  }

  async function newTemplate() {
    const t: Template = { id: uid(), updatedAt: 0, name: 'Nuova scheda', notes: '', exercises: [] }
    await save('templates', t)
    nav(`/schede/${t.id}`)
  }

  return (
    <>
      <TopBar title="Allenamenti" />
      <div className="stack">
        <Segmented
          value={tab}
          onChange={changeTab}
          options={[
            { value: 'history', label: 'Storico' },
            { value: 'templates', label: 'Schede' },
          ]}
        />
        {tab === 'history' ? <History /> : <Templates />}
      </div>
      <button className="fab" aria-label={tab === 'history' ? 'Nuovo allenamento' : 'Nuova scheda'} onClick={() => (tab === 'history' ? setNewOpen(true) : newTemplate())}>
        <IconPlus />
      </button>
      {newOpen && <NewWorkoutModal onClose={() => setNewOpen(false)} />}
    </>
  )
}

const monthFmt = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric' })

function History() {
  const workouts = useWorkouts()
  const exMap = useExerciseMap()
  const bw = useBodyWeights()
  const { shown, rest, more } = useChunked('history', workouts ?? [])
  const months = useMemo(() => {
    const byMonth = new Map<string, Workout[]>()
    for (const w of shown) {
      const k = w.date.slice(0, 7)
      const list = byMonth.get(k)
      if (list) list.push(w)
      else byMonth.set(k, [w])
    }
    return [...byMonth]
  }, [shown])
  const monthTotals = useMemo(() => {
    const m = new Map<string, number>()
    for (const w of workouts ?? []) m.set(w.date.slice(0, 7), (m.get(w.date.slice(0, 7)) ?? 0) + 1)
    return m
  }, [workouts])
  if (!workouts || !bw) return null
  if (!workouts.length) return <Empty>Nessun allenamento registrato.<br />Premi + per iniziare.</Empty>
  return (
    <>
      {months.map(([month, ws]) => (
        <div key={month}>
          <div className="group-label">
            {monthFmt.format(new Date(month + '-01T00:00'))} · {monthTotals.get(month)}
          </div>
          <div className="list">
            {ws.map((w) => (
              <HistoryItem key={w.id} w={w} exMap={exMap} bw={bw} />
            ))}
          </div>
        </div>
      ))}
      <MoreButton rest={rest} onClick={more} />
    </>
  )
}

const HistoryItem = memo(function HistoryItem({ w, exMap, bw }: { w: Workout; exMap: Map<string, Exercise>; bw: BodyWeight[] }) {
  const s = workoutSummary(w, exMap, bw)
  const names = w.exercises.map((e) => exMap.get(e.exerciseId)?.name ?? '?')
  return (
    <Link to={`/allenamenti/${w.id}`} className="list-item">
      <div className="grow">
        <div className="list-title">{w.name || fmtDate(w.date)}</div>
        <div className="small muted">
          {w.name ? `${fmtDate(w.date)} · ` : ''}
          {s.exercises} esercizi · {s.sets} serie · {s.reps} rip.
        </div>
        {names.length > 0 && <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{names.join(', ')}</div>}
      </div>
      <IconChevron />
    </Link>
  )
})

const WEEKDAYS = ['lunedi', 'martedi', 'mercoledi', 'giovedi', 'venerdi', 'sabato', 'domenica']
const weekdayOf = (t: Template) => {
  const n = t.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const i = WEEKDAYS.findIndex((d) => n.startsWith(d))
  return i < 0 ? 7 : i
}
/** Sessions of a routine in week order when named after a weekday, optional ones last. */
const byWeekday = (a: Template, b: Template) => Number(!!a.optional) - Number(!!b.optional) || weekdayOf(a) - weekdayOf(b) || a.name.localeCompare(b.name, 'it')

function Templates() {
  const templates = useTemplates()
  const exMap = useExerciseMap()
  const exercises = useExercises()
  const [preset, setPreset] = useState(false)
  const [planned, setPlanned] = useState<string | null>(null)
  const groups = useMemo(() => {
    const m = new Map<string, Template[]>()
    for (const t of templates ?? []) {
      const r = t.routine?.trim() ?? ''
      m.set(r, [...(m.get(r) ?? []), t])
    }
    // routines first (alphabetical), loose templates last; sessions keep their creation order
    return [...m].sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b, 'it')))
  }, [templates])
  if (!templates) return null
  return (
    <>
      {!templates.length && (
        <Empty>
          Nessuna scheda.
          <br />
          Premi + per crearne una, oppure salva un allenamento come scheda.
        </Empty>
      )}
      {groups.map(([routine, ts]) => (
        <div key={routine || '-'}>
          {(routine || groups.length > 1) && (
            <div className="group-label row" style={{ justifyContent: 'space-between' }}>
              <span>{routine || 'Altre schede'}</span>
              {routine && (
                <span className="row" style={{ gap: 4 }}>
                  {PRESETS.some((p) => p.routine === routine && pendingUpdates(p, templates, exercises ?? []).length > 0) && (
                    <button className="btn ghost small" onClick={() => setPreset(true)}>
                      Aggiornamento disponibile
                    </button>
                  )}
                  <button className="btn ghost small" onClick={() => setPlanned(routine)}>
                    Volume pianificato
                  </button>
                </span>
              )}
            </div>
          )}
          <div className="list">
            {(routine ? [...ts].sort(byWeekday) : ts).map((t) => (
              <Link key={t.id} to={`/schede/${t.id}`} className="list-item">
                <div className="grow">
                  <div className="list-title">
                    {t.name}
                    {t.optional && <span className="small muted"> · facoltativa</span>}
                  </div>
                  <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {t.exercises.length} esercizi · {t.exercises.reduce((a, e) => a + e.sets, 0)} serie{t.exercises.length ? ' · ' : ''}
                    {t.exercises.map((e) => exMap.get(e.exerciseId)?.name ?? '?').join(', ')}
                  </div>
                </div>
                <IconChevron />
              </Link>
            ))}
          </div>
        </div>
      ))}
      <button className="btn block" onClick={() => setPreset(true)}>
        Aggiungi una routine proposta
      </button>
      {preset && <PresetModal templates={templates} onClose={() => setPreset(false)} />}
      {planned && (
        <Modal title={`Volume pianificato · ${planned}`} onClose={() => setPlanned(null)}>
          <PlannedVolume templates={templates.filter((t) => t.routine?.trim() === planned)} exMap={exMap} />
        </Modal>
      )}
    </>
  )
}

export function NewWorkoutModal({ onClose }: { onClose: () => void }) {
  const nav = useNavigate()
  const templates = useTemplates() ?? []
  const workouts = useWorkouts() ?? []
  const exMap = useExerciseMap()
  const [mode, setMode] = useState<'menu' | 'template' | 'repeat'>('menu')
  const [date, setDate] = useState(todayISO())
  const [repeatDate, setRepeatDate] = useState('')

  const go = async (p: Promise<string>) => {
    const id = await p
    onClose()
    nav(`/allenamenti/${id}`)
  }

  const workoutDates = new Set(workouts.map((w) => w.date))
  const candidates = repeatDate ? workouts.filter((w) => w.date === repeatDate) : workouts.slice(0, 15)

  return (
    <Modal title="Nuovo allenamento" onClose={onClose}>
      <div className="stack">
        <label className="field">
          <span>Data</span>
          <input className="input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>

        {mode === 'menu' && (
          <>
            <button className="btn primary block" onClick={() => go(createEmptyWorkout(date))}>
              Allenamento libero
            </button>
            <button className="btn block" onClick={() => setMode('template')} disabled={!templates.length}>
              Da una scheda{!templates.length && ' (nessuna scheda)'}
            </button>
            <button className="btn block" onClick={() => setMode('repeat')} disabled={!workouts.length}>
              Ripeti un allenamento
            </button>
          </>
        )}

        {mode === 'template' && (
          <>
            <div className="group-label">Scegli la scheda</div>
            <div className="list">
              {templates.map((t) => (
                <button key={t.id} className="list-item" onClick={() => go(createFromTemplate(t, date))}>
                  <div className="grow">
                    <div className="list-title">{t.name}</div>
                    <div className="small muted">{t.exercises.length} esercizi</div>
                  </div>
                </button>
              ))}
            </div>
            <button className="btn ghost" onClick={() => setMode('menu')}>
              Indietro
            </button>
          </>
        )}

        {mode === 'repeat' && (
          <>
            <label className="field">
              <span>Giorno da ripetere</span>
              <input className="input" type="date" value={repeatDate} max={todayISO()} onChange={(e) => setRepeatDate(e.target.value)} />
            </label>
            {repeatDate && !workoutDates.has(repeatDate) && <div className="muted small">Nessun allenamento in quel giorno.</div>}
            {!repeatDate && <div className="group-label">Oppure scegli tra i più recenti</div>}
            <div className="list">
              {candidates.map((w) => (
                <button key={w.id} className="list-item" onClick={() => go(repeatWorkout(w, date))}>
                  <div className="grow">
                    <div className="list-title">{w.name || fmtDate(w.date)}</div>
                    <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {w.name ? `${fmtDate(w.date)} · ` : ''}
                      {w.exercises.map((e) => exMap.get(e.exerciseId)?.name ?? '?').join(', ') || 'vuoto'}
                    </div>
                  </div>
                </button>
              ))}
            </div>
            <button className="btn ghost" onClick={() => setMode('menu')}>
              Indietro
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
