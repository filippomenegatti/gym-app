import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BarsChart, ChartCard } from '../components/Charts'
import { TrainingHeatmap } from '../components/Heatmap'
import type { BodyWeight, Exercise, Template, Workout } from '../lib/db'
import { bandStatus, MuscleSets, SET_BAND } from '../components/MuscleSets'
import { PeriodFilter, usePeriod } from '../components/PeriodFilter'
import { Empty, Segmented, Tile, TopBar } from '../components/ui'
import {
  bodyWeightAt,
  effortStats,
  exerciseSessions,
  inPeriod,
  muscleVolume,
  NO_GROUP,
  prHistory,
  routineAdherence,
  calendarWeek,
  planVsDone,
  type Period,
  streak7,
  windowIndex,
  windows7,
  workoutBlocks,
  workoutSummary,
  type PRKind,
} from '../lib/stats'
import { useBodyWeights, useExerciseMap, useProfile, useTemplates, useWorkouts } from '../lib/store'
import { addDays, daysBetween, fmtKg, fmtNum, fmtShort, fmtShortYear, memoLast, todayISO } from '../lib/util'

type MsView = 'week' | 'last7' | 'avg'
const MS_OPTIONS: { value: MsView; label: string }[] = [
  { value: 'week', label: 'Settimana' },
  { value: 'last7', label: 'Ultimi 7 gg' },
  { value: 'avg', label: 'Media' },
]
const MS_VIEWS: MsView[] = ['week', 'last7', 'avg']

const PR_LABEL: Record<PRKind, string> = { load: 'Carico massimo', '1rm': '1RM stimato', volume: 'Volume seduta' }

export function DashboardPage() {
  const profile = useProfile()
  const workouts = useWorkouts()
  const bw = useBodyWeights()
  const exMap = useExerciseMap()
  const templates = useTemplates()
  const firstDate = workouts?.length ? workouts[workouts.length - 1].date : null
  const [msPref, setMsViewState] = useState<MsView>(() => {
    const v = localStorage.getItem('gym.muscleView') as MsView
    return MS_VIEWS.includes(v) ? v : 'week'
  })
  const setMsView = (v: MsView) => {
    localStorage.setItem('gym.muscleView', v)
    setMsViewState(v)
  }
  const [withOptional, setWithOptionalState] = useState(() => localStorage.getItem('gym.weekOptional') === 'yes')
  const setWithOptional = (v: 'no' | 'yes') => {
    localStorage.setItem('gym.weekOptional', v)
    setWithOptionalState(v === 'yes')
  }
  const [routinePick, setRoutinePick] = useState<string | null>(null)
  const period = usePeriod(firstDate)

  if (!workouts || !bw) return null
  const title = profile.name ? `Ciao ${profile.name}` : 'Liftly'

  if (!workouts.length && !bw.length)
    return (
      <>
        <TopBar title={title} />
        <div className="card stack">
          <h2>Benvenuto in Liftly!</h2>
          <div className="muted">Per iniziare:</div>
          <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
            <li>
              Aggiungi i tuoi macchinari ed esercizi in <Link to="/esercizi">Esercizi</Link>
            </li>
            <li>
              Registra il tuo peso in <Link to="/peso">Peso</Link>
            </li>
            <li>
              Crea un allenamento o una scheda in <Link to="/allenamenti">Allenamenti</Link>
            </li>
            <li>
              Collega la sincronizzazione tra telefono e PC in <Link to="/impostazioni">Impostazioni</Link>
            </li>
          </ol>
        </div>
      </>
    )

  const p = period.period
  const { inP, setsByWorkout, totalSets, weeks, start, latestBW, bwStart, weekly, groupViews, effort, progress, prs, streak } = dashboardData(workouts, bw, exMap, p.from, p.to)
  // Planned vs done: current calendar week, target from a routine's templates
  const routineNames = [...new Set((templates ?? []).map((t) => t.routine?.trim() ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'))
  const lastRoutine = workouts.find((w) => templates?.some((t) => t.id === w.templateId && t.routine?.trim()))
  const routine =
    routinePick && routineNames.includes(routinePick) ? routinePick : (templates?.find((t) => t.id === lastRoutine?.templateId)?.routine?.trim() ?? routineNames[0] ?? null)
  const msView: MsView = msPref === 'week' && !routine ? 'last7' : msPref
  const routineTemplates = (templates ?? []).filter((t) => t.routine?.trim() === routine)
  const hasOptional = routineTemplates.some((t) => t.optional)
  const week = calendarWeek(todayISO())
  const pvd = msView === 'week' ? planVsDone(routineTemplates.filter((t) => withOptional || !t.optional), workouts.filter((w) => inPeriod(w.date, week)), exMap) : []
  // the tile keeps a rolling view: the week in progress is not judged
  const tileView = groupViews[msView === 'week' ? 'last7' : msView]
  const { inBand, namedGroups } = tileView
  const { groups, divisor } = groupViews[msView === 'week' ? 'last7' : msView]
  const coverage = start > p.from ? ` · storico di ${daysBetween(start, p.to) + 1} giorni` : ''
  const msWhen = msView === 'last7' ? `ultimi 7 giorni (${fmtShort(addDays(p.to, -6))} – ${fmtShort(p.to)})` : `media su ${fmtNum(weeks)} settimane${coverage}`

  return (
    <>
      <TopBar title={title} />
      <div className="stack">
        <PeriodFilter p={period} />

        <div className="tiles">
          <Tile label="Allenamenti" value={inP.length} sub={`${fmtNum(inP.length / weeks)} a settimana`} />
          <Tile label="Serie allenanti" value={fmtNum(totalSets, 0)} sub={`${fmtNum(totalSets / weeks)} a settimana`} />
          {namedGroups > 0 && (
            <Tile label="Muscoli in fascia" value={`${inBand} su ${namedGroups}`} sub={`${msView === 'avg' ? 'media nel periodo' : 'ultimi 7 giorni'} · fascia ${SET_BAND[0]}\u2060–\u2060${SET_BAND[1]} serie`} />
          )}
          {effort.sets > 0 && (
            <Tile
              label="Serie a cedimento"
              value={`${fmtNum((effort.failure / effort.sets) * 100, 0)}%`}
              sub={`${effort.failure} su ${effort.sets} allenanti · ${profile.effortScale === 'rpe' ? 'RPE' : 'RIR'} segnato nel ${fmtNum((effort.effortKnown / effort.sets) * 100, 0)}%`}
            />
          )}
          <Tile label="Costanza" value={`${streak} sett.`} sub="di 7 giorni consecutive, ognuna con almeno un allenamento" />
          {latestBW && (
            <Tile
              label="Peso corporeo"
              value={fmtKg(latestBW.weight)}
              sub={bwStart != null && bwStart !== latestBW.weight ? `${latestBW.weight - bwStart >= 0 ? '+' : ''}${fmtNum(latestBW.weight - bwStart)} kg nel periodo` : fmtShortYear(latestBW.date)}
            />
          )}
        </div>

        <ChartCard title="Calendario allenamenti" sub={`${fmtShortYear(p.from)} – ${fmtShortYear(p.to)} · colore = serie allenanti del giorno`}>
          <TrainingHeatmap workouts={workouts} period={p} setsByWorkout={setsByWorkout} />
        </ChartCard>

        {templates && <RoutineCards templates={templates} workouts={workouts} period={p} />}

        {inP.length === 0 ? (
          <Empty>Nessun allenamento nel periodo selezionato.</Empty>
        ) : (
          <>
            {groups.length > 0 && (
              <ChartCard
                title="Serie per gruppo muscolare"
                sub={
                  msView === 'week'
                    ? `serie equivalenti svolte / pianificate · settimana ${fmtShort(week.from)} – ${fmtShort(week.to)}${todayISO() < week.to ? ' (in corso)' : ''} · contano tutti gli allenamenti, anche fuori routine · riscaldamento escluso`
                    : `serie equivalenti a settimana · ${msWhen} · riscaldamento escluso · tocca un gruppo per il dettaglio`
                }
              >
                <div className="stack" style={{ gap: 8, marginBottom: 10 }}>
                  <Segmented value={msView} options={routine ? MS_OPTIONS : MS_OPTIONS.filter((o) => o.value !== 'week')} onChange={setMsView} />
                  {msView === 'week' && (routineNames.length > 1 || hasOptional) && (
                    <div className="row wrap" style={{ gap: 8 }}>
                      {routineNames.length > 1 && (
                        <select className="input" style={{ flex: '1 1 150px' }} aria-label="Routine pianificata" value={routine ?? ''} onChange={(e) => setRoutinePick(e.target.value)}>
                          {routineNames.map((r) => (
                            <option key={r} value={r}>
                              Obiettivo: {r}
                            </option>
                          ))}
                        </select>
                      )}
                      {hasOptional && (
                        <Segmented
                          value={withOptional ? 'yes' : 'no'}
                          onChange={setWithOptional}
                          options={[
                            { value: 'no', label: 'Solo obbligatorie' },
                            { value: 'yes', label: 'Con facoltative' },
                          ]}
                        />
                      )}
                    </div>
                  )}
                </div>
                {msView === 'week' ? (
                  <MuscleSets rows={pvd.map((r) => r.volume)} weeks={1} exMap={exMap} periodLabel="in questa settimana" targets={new Map(pvd.map((r) => [r.name, r.planned]))} />
                ) : (
                  <MuscleSets rows={groups} weeks={divisor} exMap={exMap} periodLabel={msView === 'last7' ? 'negli ultimi 7 giorni' : 'nel periodo'} />
                )}
              </ChartCard>
            )}
            <ChartCard title="Serie allenanti per settimana" sub={`blocchi di 7 giorni; l'ultimo termina il ${fmtShortYear(p.to)}`}>
              <BarsChart data={weekly.map((w) => ({ name: w.name, title: w.title, value: w.sets }))} unit="serie" label="Serie" />
            </ChartCard>
            <ChartCard title="Allenamenti per settimana" sub="stessi blocchi di 7 giorni">
              <BarsChart data={weekly.map((w) => ({ name: w.name, title: w.title, value: w.n }))} unit="" label="Allenamenti" height={160} />
            </ChartCard>

            <section className="card">
              <h2>Progressi per esercizio</h2>
              <div className="chart-sub muted small" style={{ marginBottom: 8 }}>
                Medie per serie nel periodo; Δ = variazione del 1RM stimato tra prima e ultima seduta
              </div>
              <div className="table-scroll">
                <table className="data">
                  <thead>
                    <tr>
                      <th>Esercizio</th>
                      <th>Sedute</th>
                      <th>Rip. medie</th>
                      <th>kg medi</th>
                      <th>1RM</th>
                      <th>Δ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progress.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <Link to={`/esercizi/${r.id}`}>{r.name}</Link>
                        </td>
                        <td>{r.sessions}</td>
                        <td>{fmtNum(r.avgReps)}</td>
                        <td>{fmtNum(r.avgLoad)}</td>
                        <td>{fmtNum(r.last)}</td>
                        <td style={{ color: r.delta == null ? undefined : r.delta > 0 ? 'var(--good)' : r.delta < 0 ? 'var(--danger)' : undefined }}>
                          {r.delta == null ? '–' : `${r.delta > 0 ? '▲ +' : r.delta < 0 ? '▼ ' : ''}${fmtNum(r.delta)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <section className="card">
          <h2>Record personali recenti</h2>
          {prs.length ? (
            <div className="stack" style={{ gap: 8 }}>
              {prs.map((r, i) => (
                <Link key={i} to={`/esercizi/${r.exerciseId}`} className="row" style={{ color: 'inherit' }}>
                  <span>🏆</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="list-title">{exMap.get(r.exerciseId)?.name ?? '?'}</div>
                    <div className="small muted">
                      {PR_LABEL[r.kind]} · {fmtShortYear(r.date)}
                    </div>
                  </div>
                  <b style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtKg(r.value, r.kind === 'volume' ? 0 : 1)}</b>
                </Link>
              ))}
            </div>
          ) : (
            <div className="muted small">Nessun nuovo record nel periodo{daysBetween(firstDate ?? todayISO(), todayISO()) < 7 ? ': i record compaiono dal secondo allenamento di un esercizio.' : '.'}</div>
          )}
        </section>
      </div>
    </>
  )
}

const dashboardData = memoLast((workouts: Workout[], bw: BodyWeight[], exMap: Map<string, Exercise>, from: string, to: string) => {
  const p = { from, to }
  const inP = workouts.filter((w) => inPeriod(w.date, p))
  const summaries = new Map(workouts.map((w) => [w.id, workoutSummary(w, exMap, bw)]))
  const setsByWorkout = new Map([...summaries].map(([id, s]) => [id, s.sets]))
  const sum = (f: (s: ReturnType<typeof workoutSummary>) => number) => inP.reduce((a, w) => a + f(summaries.get(w.id)!), 0)
  const totalSets = sum((s) => s.sets)
  // Averages start from the first workout ever if it falls inside the period:
  // weeks before the user started training would only dilute them.
  const first = workouts.length ? workouts[workouts.length - 1].date : p.from
  const start = first > p.from && first <= p.to ? first : p.from
  const weeks = Math.max(1, (daysBetween(start, p.to) + 1) / 7)
  const latestBW = bw[bw.length - 1]
  const bwStart = bodyWeightAt(bw, p.from)

  // Rolling 7-day windows ending on the period's last day (every bar is a complete week)
  const wins = windows7(p)
  const perWin = wins.map(() => ({ n: 0, sets: 0 }))
  for (const w of inP) {
    const i = windowIndex(w.date, p, wins.length)
    if (i < 0) continue
    perWin[i].n++
    perWin[i].sets += summaries.get(w.id)!.sets
  }
  const weekly = wins.map((win, i) => ({ name: fmtShort(win.to), title: `${fmtShort(win.from)} – ${fmtShortYear(win.to)}`, ...perWin[i] }))

  // Sets per muscle group: the last 7 days of the period, and the weekly average over the period
  const last7 = { from: addDays(p.to, -6), to: p.to }
  const groupViews: Record<'last7' | 'avg', ReturnType<typeof muscleView>> = {
    last7: muscleView(workouts.filter((w) => inPeriod(w.date, last7)), exMap, 1),
    avg: muscleView(inP, exMap, weeks),
  }
  const effort = effortStats(inP)

  // Progress per exercise in the period
  const exIds = new Set(inP.flatMap((w) => w.exercises.map((e) => e.exerciseId)))
  const progress = [...exIds]
    .map((id) => {
      const ex = exMap.get(id)
      const s = exerciseSessions(id, workouts, ex, bw).filter((x) => inPeriod(x.date, p))
      const withRM = s.filter((x) => x.best1RM != null)
      const first = withRM[0]?.best1RM ?? null
      const last = withRM[withRM.length - 1]?.best1RM ?? null
      return {
        id,
        name: ex?.name ?? '?',
        sessions: s.length,
        avgReps: s.length ? s.reduce((a, x) => a + x.reps, 0) / s.reduce((a, x) => a + x.sets, 0) : null,
        avgLoad: s.length ? s.reduce((a, x) => a + x.avgLoad * x.sets, 0) / s.reduce((a, x) => a + x.sets, 0) : null,
        last,
        delta: first && last && withRM.length > 1 ? ((last - first) / first) * 100 : null,
      }
    })
    .filter((x) => x.sessions > 0)
    .sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name, 'it'))

  // Session-volume records only make sense on the exercise page.
  const prs = prHistory(workouts, exMap, bw)
    .filter((r) => r.kind !== 'volume' && inPeriod(r.date, p))
    .reverse()
    .slice(0, 10)

  return { inP, setsByWorkout, totalSets, weeks, start, latestBW, bwStart, weekly, groupViews, effort, progress, prs, streak: streak7(workouts) }
})

/** Muscle volume of some workouts; `divisor` turns totals into per-week values. */
function muscleView(list: Workout[], exMap: Map<string, Exercise>, divisor: number) {
  const groups = muscleVolume(workoutBlocks(list), exMap).sort((a, b) => b.equivalent - a.equivalent || a.name.localeCompare(b.name, 'it'))
  const named = groups.filter((g) => g.name !== NO_GROUP)
  return { groups, divisor, inBand: named.filter((g) => bandStatus(g.equivalent / divisor) === 'in').length, namedGroups: named.length }
}

/** Adherence to each routine (templates sharing a routine name) that has been started. */
function RoutineCards({ templates, workouts, period }: { templates: Template[]; workouts: Workout[]; period: Period }) {
  const list = routineAdherence(templates, workouts, period)
  return (
    <>
      {list.map((r) => {
        const expected = r.blocks.length * r.mandatory.length
        const done = r.blocks.reduce((a, b) => a + b.done, 0)
        const extra = r.blocks.reduce((a, b) => a + b.extra, 0) + (r.partial?.extra ?? 0)
        const doneSets = r.blocks.reduce((a, b) => a + b.doneSets, 0)
        return (
          <section key={r.routine} className="card stack" style={{ gap: 8 }}>
            <h2>Aderenza · {r.routine}</h2>
            <div className="chart-sub muted small">
              Settimane da lunedì a domenica, dalla prima seduta della routine ({fmtShortYear(r.start)}); conta ogni seduta obbligatoria fatta almeno una volta nella settimana, in qualsiasi giorno.
              {r.optional.length > 0 && ' Le facoltative sono extra: saltarle non abbassa l\'aderenza.'}
            </div>
            {expected > 0 && (
              <div className="tiles">
                <Tile label="Sedute obbligatorie" value={`${done} su ${expected}`} sub={`${fmtNum((done / expected) * 100, 0)}% in ${r.blocks.length} ${r.blocks.length === 1 ? 'settimana' : 'settimane'}`} />
                <Tile label="Serie obbligatorie" value={`${doneSets} su ${r.plannedSets * r.blocks.length}`} sub="svolte su pianificate, riscaldamento escluso" />
                {r.optional.length > 0 && <Tile label="Sedute facoltative" value={extra} sub="extra nel periodo" />}
              </div>
            )}
            {r.blocks.length > 0 && (
              <div className="adh-weeks">
                {r.blocks.map((b) => (
                  <div key={b.from} className="adh-week" title={`${fmtShort(b.from)} – ${fmtShortYear(b.to)}`}>
                    <span className="muted small">{fmtShort(b.from)}</span>
                    <b>
                      {b.done}/{r.mandatory.length}
                    </b>
                    {b.extra > 0 && <span className="small muted">+{b.extra}</span>}
                  </div>
                ))}
              </div>
            )}
            {r.partial && (
              <div className="small">
                Settimana in corso ({fmtShort(r.partial.from)} – {fmtShort(r.partial.to)}): finora {r.partial.done} su {r.mandatory.length} obbligatorie
                {r.partial.extra > 0 && ` + ${r.partial.extra} facoltativa`}.
              </div>
            )}
          </section>
        )
      })}
    </>
  )
}
