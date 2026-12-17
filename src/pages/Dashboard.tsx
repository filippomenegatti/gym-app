import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BarsChart, ChartCard } from '../components/Charts'
import { TrainingHeatmap } from '../components/Heatmap'
import { secondaryGroups, SECONDARY_SET_WEIGHT, type BodyWeight, type Exercise, type Workout } from '../lib/db'
import { bandStatus, MuscleSets, SET_BAND } from '../components/MuscleSets'
import { PeriodFilter, usePeriod } from '../components/PeriodFilter'
import { Empty, Segmented, Tile, TopBar } from '../components/ui'
import {
  bodyWeightAt,
  exerciseSessions,
  inPeriod,
  isWorking,
  prHistory,
  streak7,
  windowIndex,
  windows7,
  workoutSummary,
  type PRKind,
} from '../lib/stats'
import { useBodyWeights, useExerciseMap, useProfile, useWorkouts } from '../lib/store'
import { addDays, daysBetween, fmtKg, fmtNum, fmtShort, fmtShortYear, memoLast, todayISO } from '../lib/util'

type MsView = 'last7' | 'avg'
const MS_OPTIONS: { value: MsView; label: string }[] = [
  { value: 'last7', label: 'Ultimi 7 giorni' },
  { value: 'avg', label: 'Media nel periodo' },
]

const PR_LABEL: Record<PRKind, string> = { load: 'Carico massimo', '1rm': '1RM stimato', volume: 'Volume seduta' }

export function DashboardPage() {
  const profile = useProfile()
  const workouts = useWorkouts()
  const bw = useBodyWeights()
  const exMap = useExerciseMap()
  const firstDate = workouts?.length ? workouts[workouts.length - 1].date : null
  const [msView, setMsViewState] = useState<MsView>(() => (localStorage.getItem('gym.muscleView') === 'avg' ? 'avg' : 'last7'))
  const setMsView = (v: MsView) => {
    localStorage.setItem('gym.muscleView', v)
    setMsViewState(v)
  }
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
  const { inP, setsByWorkout, totalSets, weeks, latestBW, bwStart, weekly, groupViews, progress, prs, streak } = dashboardData(workouts, bw, exMap, p.from, p.to)
  const { groups, inBand, namedGroups } = groupViews[msView]
  const msWhen = msView === 'last7' ? `ultimi 7 giorni (${fmtShort(addDays(p.to, -6))} – ${fmtShort(p.to)})` : 'media nel periodo'

  return (
    <>
      <TopBar title={title} />
      <div className="stack">
        <PeriodFilter p={period} />

        <div className="tiles">
          <Tile label="Allenamenti" value={inP.length} sub={`${fmtNum(inP.length / weeks)} a settimana`} />
          <Tile label="Serie allenanti" value={fmtNum(totalSets, 0)} sub={`${fmtNum(totalSets / weeks)} a settimana`} />
          {namedGroups > 0 && (
            <Tile label="Muscoli in fascia" value={`${inBand} su ${namedGroups}`} sub={`${msView === 'last7' ? 'ultimi 7 giorni' : 'media nel periodo'} · fascia ${SET_BAND[0]}\u2060–\u2060${SET_BAND[1]} serie`} />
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

        {inP.length === 0 ? (
          <Empty>Nessun allenamento nel periodo selezionato.</Empty>
        ) : (
          <>
            {groups.length > 0 && (
              <ChartCard title="Serie a settimana per gruppo muscolare" sub={`${msWhen} · riscaldamento escluso · per i multiarticolari i gruppi secondari contano mezza serie`}>
                <div style={{ marginBottom: 10 }}>
                  <Segmented value={msView} options={MS_OPTIONS} onChange={setMsView} />
                </div>
                <MuscleSets rows={groups} periodLabel={msView === 'last7' ? 'negli ultimi 7 giorni' : 'nel periodo'} />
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
  const groupViews: Record<MsView, ReturnType<typeof muscleGroups>> = {
    last7: muscleGroups(workouts.filter((w) => inPeriod(w.date, last7)), exMap, 1),
    avg: muscleGroups(inP, exMap, weeks),
  }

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

  return { inP, setsByWorkout, totalSets, weeks, latestBW, bwStart, weekly, groupViews, progress, prs, streak: streak7(workouts) }
})

/** Working sets per muscle group: 1 for the primary group, 0.5 for each secondary group (multi-joint). */
function muscleGroups(list: Workout[], exMap: Map<string, Exercise>, weeks: number) {
  const groupSets = new Map<string, number>()
  const add = (g: string, n: number) => groupSets.set(g, (groupSets.get(g) ?? 0) + n)
  for (const w of list)
    for (const we of w.exercises) {
      const ex = exMap.get(we.exerciseId)
      const n = we.sets.filter(isWorking).length
      if (!n) continue
      add(ex?.muscleGroup || 'Senza gruppo', n)
      for (const g of secondaryGroups(ex)) add(g, n * SECONDARY_SET_WEIGHT)
    }
  // Every group the user trains shows up, even at 0 sets: that's exactly what to notice.
  for (const e of exMap.values())
    if (!e.deleted) for (const g of [e.muscleGroup, ...secondaryGroups(e)]) if (g && !groupSets.has(g)) groupSets.set(g, 0)
  const groups = [...groupSets]
    .map(([name, total]) => ({ name, total, perWeek: total / weeks }))
    .sort((a, b) => b.perWeek - a.perWeek || a.name.localeCompare(b.name, 'it'))
  const inBand = groups.filter((g) => g.name !== 'Senza gruppo' && bandStatus(g.perWeek) === 'in').length
  const namedGroups = groups.filter((g) => g.name !== 'Senza gruppo').length
  return { groups, inBand, namedGroups }
}
