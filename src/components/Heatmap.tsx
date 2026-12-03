import { useLayoutEffect, useRef, useState } from 'react'
import type { Workout } from '../lib/db'
import type { Period } from '../lib/stats'
import { addDays, fmtDate, todayISO, weekStart } from '../lib/util'

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const WEEKDAYS = ['L', '', 'M', '', 'V', '', 'D']

/**
 * Calendar of the selected period: one column per week (Monday first), one cell per day,
 * shade = working sets that day. Cells stretch to fill the width for short periods;
 * long periods scroll horizontally and open on the most recent weeks.
 */
export function TrainingHeatmap({ workouts, period, setsByWorkout }: { workouts: Workout[]; period: Period; setsByWorkout: Map<string, number> }) {
  const today = todayISO()
  const end = period.to < today ? period.to : today
  const start = weekStart(period.from)
  const perDay = new Map<string, number>()
  for (const w of workouts) {
    if (w.date < period.from || w.date > end) continue
    // +0.001 so a workout with no logged sets still shows as trained
    perDay.set(w.date, (perDay.get(w.date) ?? 0) + (setsByWorkout.get(w.id) ?? 0) + 0.001)
  }
  const max = Math.max(1, ...perDay.values())
  const level = (v: number | undefined) => (!v ? 0 : Math.min(4, Math.ceil((v / max) * 4)))

  const weeks: string[] = []
  for (let w = start; w <= end; w = addDays(w, 7)) weeks.push(w)

  // Month name above the first week whose Sunday falls in a new month, keeping labels ≥3 columns apart.
  const monthLabels: { col: number; label: string }[] = []
  let lastMonth = -1
  weeks.forEach((w, i) => {
    const m = Number(addDays(w, 6).slice(5, 7)) - 1
    if (m === lastMonth) return
    lastMonth = m
    const prev = monthLabels[monthLabels.length - 1]
    if (prev && i - prev.col < 3) monthLabels.pop()
    monthLabels.push({ col: i, label: MONTHS[m] })
  })

  const scroller = useRef<HTMLDivElement>(null)
  const [cell, setCell] = useState(13)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    el.scrollLeft = el.scrollWidth
    // Weekday labels live outside the scroller; keep their rows as tall as the cells.
    const measure = () => {
      const c = el.querySelector('.cell')
      if (c) setCell(c.getBoundingClientRect().height)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [period.from, period.to])

  return (
    <div>
      <div className="heatmap-wrap">
      <div className="hm-days" style={{ gridTemplateRows: `16px repeat(7, ${cell}px)` }}>
        <span />
        {WEEKDAYS.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="heatmap-scroll" ref={scroller}>
        <div
          className="heatmap"
          style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(11px, 1fr))`, maxWidth: weeks.length * 34 }}
          role="img"
          aria-label="Calendario degli allenamenti nel periodo selezionato"
        >
          {monthLabels.map((m) => (
            <span key={m.col} className="hm-month" style={{ gridRow: 1, gridColumn: m.col + 1 }}>
              {m.label}
            </span>
          ))}
          {weeks.flatMap((w, c) =>
            Array.from({ length: 7 }, (_, r) => {
              const d = addDays(w, r)
              const pos = { gridRow: r + 2, gridColumn: c + 1 }
              if (d < period.from || d > end) return <div key={d} className="cell out" style={pos} />
              const v = perDay.get(d)
              return (
                <div
                  key={d}
                  className="cell"
                  style={{ ...pos, background: `var(--seq-${level(v)})` }}
                  title={`${fmtDate(d)}: ${v ? `allenamento, ${Math.round(v)} serie` : 'riposo'}`}
                />
              )
            }),
          )}
        </div>
      </div>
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
