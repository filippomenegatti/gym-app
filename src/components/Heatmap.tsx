import type { Workout } from '../lib/db'
import { addDays, fmtDate, todayISO, weekStart } from '../lib/util'

/** GitHub-style calendar: one cell per day, shade = number of working sets. */
export function TrainingHeatmap({ workouts, weeks = 26, setsByWorkout }: { workouts: Workout[]; weeks?: number; setsByWorkout: Map<string, number> }) {
  const today = todayISO()
  const start = addDays(weekStart(today), -7 * (weeks - 1))
  const perDay = new Map<string, number>()
  for (const w of workouts) {
    if (w.date < start || w.date > today) continue
    perDay.set(w.date, (perDay.get(w.date) ?? 0) + (setsByWorkout.get(w.id) ?? 0) + 0.001)
  }
  const max = Math.max(1, ...perDay.values())
  const level = (v: number | undefined) => (!v ? 0 : Math.min(4, Math.ceil((v / max) * 4)))
  const days: string[] = []
  for (let d = start; d <= today; d = addDays(d, 1)) days.push(d)
  return (
    <div>
      <div className="heatmap" role="img" aria-label={`Allenamenti nelle ultime ${weeks} settimane`}>
        {days.map((d) => {
          const v = perDay.get(d)
          const sets = v ? Math.round(v) : 0
          return (
            <div
              key={d}
              className="cell"
              style={{ background: `var(--seq-${level(v)})` }}
              title={`${fmtDate(d)}: ${v ? `allenamento, ${sets} serie` : 'riposo'}`}
            />
          )
        })}
      </div>
      <div className="heatmap-scale">
        Meno
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className="cell" style={{ background: `var(--seq-${l})` }} />
        ))}
        Più serie
      </div>
    </div>
  )
}
