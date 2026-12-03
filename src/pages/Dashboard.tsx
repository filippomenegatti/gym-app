import { Link } from 'react-router-dom'
import { BarsChart, ChartCard } from '../components/Charts'
import { TrainingHeatmap } from '../components/Heatmap'
import { PeriodFilter, usePeriod } from '../components/PeriodFilter'
import { Empty, Tile, TopBar } from '../components/ui'
import {
  bodyWeightAt,
  exerciseSessions,
  inPeriod,
  isWorking,
  prHistory,
  weekStreak,
  weeksIn,
  workoutSummary,
  type PRKind,
} from '../lib/stats'
import { useBodyWeights, useExerciseMap, useProfile, useWorkouts } from '../lib/store'
import { daysBetween, fmtKg, fmtNum, fmtShort, fmtShortYear, todayISO, weekStart } from '../lib/util'

const PR_LABEL: Record<PRKind, string> = { load: 'Carico massimo', '1rm': '1RM stimato', volume: 'Volume seduta' }

export function DashboardPage() {
  const profile = useProfile()
  const workouts = useWorkouts()
  const bw = useBodyWeights()
  const exMap = useExerciseMap()
  const firstDate = workouts?.length ? workouts[workouts.length - 1].date : null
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
  const inP = workouts.filter((w) => inPeriod(w.date, p))
  const summaries = new Map(workouts.map((w) => [w.id, workoutSummary(w, exMap, bw)]))
  const sum = (f: (s: ReturnType<typeof workoutSummary>) => number) => inP.reduce((a, w) => a + f(summaries.get(w.id)!), 0)
  const totalSets = sum((s) => s.sets)
  const totalVolume = sum((s) => s.volume)
  const weeks = Math.max(1, (daysBetween(p.from, p.to) + 1) / 7)
  const latestBW = bw[bw.length - 1]
  const bwStart = bodyWeightAt(bw, p.from)

  // Weekly series
  const weekKeys = weeksIn(p)
  const perWeek = new Map(weekKeys.map((k) => [k, { n: 0, vol: 0, sets: 0 }]))
  for (const w of inP) {
    const k = perWeek.get(weekStart(w.date))
    if (!k) continue
    const s = summaries.get(w.id)!
    k.n++
    k.vol += s.volume
    k.sets += s.sets
  }
  const weekly = weekKeys.map((k) => ({ name: fmtShort(k), title: `Settimana del ${fmtShortYear(k)}`, ...perWeek.get(k)! }))

  // Sets per muscle group
  const groupSets = new Map<string, number>()
  for (const w of inP)
    for (const we of w.exercises) {
      const g = exMap.get(we.exerciseId)?.muscleGroup || 'Senza gruppo'
      const n = we.sets.filter(isWorking).length
      if (n) groupSets.set(g, (groupSets.get(g) ?? 0) + n)
    }
  const groups = [...groupSets].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)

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

  const prs = prHistory(workouts, exMap, bw)
    .filter((r) => inPeriod(r.date, p))
    .reverse()
    .slice(0, 10)

  return (
    <>
      <TopBar title={title} />
      <div className="stack">
        <PeriodFilter p={period} />

        <div className="tiles">
          <Tile label="Allenamenti" value={inP.length} sub={`${fmtNum(inP.length / weeks)} a settimana`} />
          <Tile label="Serie allenanti" value={fmtNum(totalSets, 0)} sub={inP.length ? `${fmtNum(totalSets / inP.length)} per allenamento` : undefined} />
          <Tile label="Volume totale" value={`${fmtNum(totalVolume / 1000)} t`} sub={inP.length ? `${fmtNum(totalVolume / inP.length, 0)} kg per allenamento` : undefined} />
          <Tile label="Costanza" value={`${weekStreak(workouts)} sett.`} sub="consecutive con almeno un allenamento" />
          {latestBW && (
            <Tile
              label="Peso corporeo"
              value={fmtKg(latestBW.weight)}
              sub={bwStart != null && bwStart !== latestBW.weight ? `${latestBW.weight - bwStart >= 0 ? '+' : ''}${fmtNum(latestBW.weight - bwStart)} kg nel periodo` : fmtShortYear(latestBW.date)}
            />
          )}
        </div>

        <ChartCard title="Calendario allenamenti" sub={`${fmtShortYear(p.from)} – ${fmtShortYear(p.to)} · colore = serie allenanti del giorno`}>
          <TrainingHeatmap workouts={workouts} period={p} setsByWorkout={new Map([...summaries].map(([id, s]) => [id, s.sets]))} />
        </ChartCard>

        {inP.length === 0 ? (
          <Empty>Nessun allenamento nel periodo selezionato.</Empty>
        ) : (
          <>
            <ChartCard title="Volume settimanale" sub="kg sollevati (ripetizioni × kg) per settimana">
              <BarsChart data={weekly.map((w) => ({ name: w.name, title: w.title, value: w.vol }))} unit="kg" label="Volume" />
            </ChartCard>
            <ChartCard title="Allenamenti per settimana">
              <BarsChart data={weekly.map((w) => ({ name: w.name, title: w.title, value: w.n }))} unit="" label="Allenamenti" height={160} />
            </ChartCard>
            {groups.length > 0 && (
              <ChartCard title="Serie per gruppo muscolare" sub={`totale nel periodo · media ${fmtNum(totalSets / weeks)} serie a settimana`}>
                <BarsChart data={groups} unit="serie" label="Serie" horizontal />
              </ChartCard>
            )}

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
