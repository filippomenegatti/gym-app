import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChartCard, TimeLineChart, type Series } from '../components/Charts'
import { ExerciseForm } from '../components/ExerciseForm'
import { IconEdit } from '../components/Icons'
import { PeriodFilter, usePeriod } from '../components/PeriodFilter'
import { Empty, Tile, TopBar } from '../components/ui'
import { exerciseSessions, inPeriod, isWorking } from '../lib/stats'
import { muscleRoles, secondaryGroups } from '../lib/db'
import { remove, useBodyWeights, useExerciseMap, useWorkouts } from '../lib/store'
import { fmtDate, fmtKg, fmtNum, fmtShortYear } from '../lib/util'

export function ExerciseDetailPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const exMap = useExerciseMap()
  const workouts = useWorkouts()
  const bw = useBodyWeights()
  const [edit, setEdit] = useState(false)
  const ex = exMap.get(id)

  const all = useMemo(() => (workouts && bw ? exerciseSessions(id, workouts, ex, bw) : []), [id, workouts, ex, bw])
  const period = usePeriod(all[0]?.date ?? null)

  if (!workouts || !bw) return null
  if (!ex || ex.deleted)
    return (
      <>
        <TopBar title="Esercizio" back />
        <Empty>Esercizio non trovato.</Empty>
      </>
    )

  const sessions = all.filter((s) => inPeriod(s.date, period.period))
  const best = (f: (s: (typeof all)[number]) => number | null, list = all) => {
    let b: (typeof all)[number] | null = null
    for (const s of list) if (f(s) != null && (b == null || f(s)! > f(b)!)) b = s
    return b
  }
  const prLoad = best((s) => s.maxLoad)
  const pr1RM = best((s) => s.best1RM)
  const prVol = best((s) => s.volume)
  const totSets = sessions.reduce((a, s) => a + s.sets, 0)
  const totReps = sessions.reduce((a, s) => a + s.reps, 0)
  const avgLoad = totSets ? sessions.reduce((a, s) => a + s.avgLoad * s.sets, 0) / totSets : null
  const last = all[all.length - 1]
  const relative = last?.best1RM && last.bodyWeight ? last.best1RM / last.bodyWeight : null
  const first = sessions[0]
  const lastP = sessions[sessions.length - 1]
  const delta1RM = first?.best1RM && lastP?.best1RM && sessions.length > 1 ? lastP.best1RM - first.best1RM : null

  const strengthSeries: Series[] = [
    { key: 'e1rm', label: '1RM stimato', color: 'var(--series-1)', dots: sessions.length < 30 },
    { key: 'max', label: 'Carico massimo', color: 'var(--series-2)', dots: sessions.length < 30 },
  ]

  // Full set-by-set history, newest first.
  const history = workouts
    .filter((w) => w.exercises.some((e) => e.exerciseId === id))
    .slice(0, 30)
    .map((w) => ({ w, sets: w.exercises.filter((e) => e.exerciseId === id).flatMap((e) => e.sets.map((s) => ({ ...s, base: e.baseWeight ?? 0 }))) }))

  return (
    <>
      <TopBar
        title={ex.name}
        back
        actions={
          <button className="icon-btn" aria-label="Modifica" onClick={() => setEdit(true)}>
            <IconEdit />
          </button>
        }
      />
      <div className="stack">
        <div className="row wrap">
          {muscleRoles(ex).primary.map((g) => (
            <span key={g} className="chip">
              {g}
              {ex.compound ? ' (principale)' : ''}
            </span>
          ))}
          {secondaryGroups(ex).map((g) => (
            <span key={g} className="chip">
              {g} (secondario)
            </span>
          ))}
          {ex.compound && <span className="chip">multiarticolare</span>}
          {ex.equipment && <span className="chip">{ex.equipment}</span>}
          {!!ex.baseWeight && <span className="chip">peso a vuoto {fmtNum(ex.baseWeight)} kg</span>}
          {ex.bodyweight && <span className="chip">corpo libero: carico = peso corporeo + kg</span>}
        </div>
        {ex.notes && <div className="card tight small">{ex.notes}</div>}

        {!all.length ? (
          <Empty>Ancora nessuna serie registrata per questo esercizio.</Empty>
        ) : (
          <>
            <div className="group-label">Record personali</div>
            <div className="tiles">
              <Tile label="Carico massimo" value={fmtKg(prLoad?.maxLoad)} sub={prLoad && fmtShortYear(prLoad.date)} />
              <Tile label="1RM stimato" value={fmtKg(pr1RM?.best1RM)} sub={pr1RM ? fmtShortYear(pr1RM.date) : 'serie fino a 12 rip.'} />
              <Tile label="Volume in una seduta" value={fmtKg(prVol?.volume, 0)} sub={prVol && fmtShortYear(prVol.date)} />
              <Tile label="Forza relativa" value={relative ? `${fmtNum(relative, 2)}×` : '–'} sub={relative ? '1RM stimato / peso corporeo' : 'registra il peso corporeo'} />
            </div>

            <PeriodFilter p={period} />

            <div className="tiles">
              <Tile label="Sedute" value={sessions.length} sub={`${totSets} serie allenanti`} />
              <Tile label="Media ripetizioni" value={totSets ? fmtNum(totReps / totSets) : '–'} sub="per serie" />
              <Tile label="Carico medio" value={fmtKg(avgLoad)} sub="per serie" />
              <Tile label="Variazione 1RM" value={delta1RM != null ? `${delta1RM >= 0 ? '+' : ''}${fmtNum(delta1RM)} kg` : '–'} sub="nel periodo" />
            </div>

            {sessions.length > 0 ? (
              <>
                <ChartCard title="Forza" sub="kg per seduta" legend={strengthSeries}>
                  <TimeLineChart data={sessions.map((s) => ({ date: s.date, e1rm: s.best1RM, max: s.maxLoad }))} series={strengthSeries} unit="kg" />
                </ChartCard>
                <ChartCard title="Volume per seduta" sub="ripetizioni × kg, serie di riscaldamento escluse">
                  <TimeLineChart data={sessions.map((s) => ({ date: s.date, vol: s.volume }))} series={[{ key: 'vol', label: 'Volume', color: 'var(--series-1)', dots: sessions.length < 30 }]} unit="kg" />
                </ChartCard>
                <ChartCard title="Ripetizioni medie per serie">
                  <TimeLineChart data={sessions.map((s) => ({ date: s.date, r: Number(s.avgReps.toFixed(1)) }))} series={[{ key: 'r', label: 'Ripetizioni medie', color: 'var(--series-1)', dots: sessions.length < 30 }]} unit="rip." />
                </ChartCard>
              </>
            ) : (
              <Empty>Nessuna seduta nel periodo selezionato.</Empty>
            )}

            <section className="card">
              <h2>Storico</h2>
              <div className="stack" style={{ gap: 10 }}>
                {history.map(({ w, sets }) => (
                  <Link key={w.id} to={`/allenamenti/${w.id}`} style={{ color: 'inherit' }}>
                    <div className="small" style={{ fontWeight: 600 }}>
                      {fmtDate(w.date)}
                    </div>
                    <div className="small muted">
                      {sets
                        .filter((s) => s.reps != null || s.weight != null)
                        .map(
                          (s) =>
                            `${s.warmup ? 'R ' : ''}${s.base ? `${fmtNum((s.weight ?? 0) + s.base)} kg (${fmtNum(s.base)}+${fmtNum(s.weight ?? 0)})` : `${fmtNum(s.weight)} kg`} × ${s.reps ?? '–'}${s.failure ? ' (ced.)' : ''}${s.dropset ? ' (drop)' : ''}${s.rpe != null ? ` @${fmtNum(s.rpe)}` : ''}${s.rir != null ? ` RIR ${s.rir}` : ''}`,
                        )
                        .join(' · ') || '—'}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </>
        )}

        <button
          className="btn danger block"
          onClick={async () => {
            const used = workouts.some((w) => w.exercises.some((e) => e.exerciseId === id && e.sets.some(isWorking)))
            if (!confirm(used ? 'Eliminare l\'esercizio? Lo storico negli allenamenti resta visibile.' : 'Eliminare l\'esercizio?')) return
            await remove('exercises', id)
            nav('/esercizi', { replace: true })
          }}
        >
          Elimina esercizio
        </button>
      </div>
      {edit && <ExerciseForm initial={ex} onClose={() => setEdit(false)} />}
    </>
  )
}
