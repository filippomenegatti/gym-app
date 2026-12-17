import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject, type PointerEvent, type ReactNode } from 'react'
import { addDays, daysBetween, fmtAxis, fmtNum, fmtShort, fmtShortYear } from '../lib/util'

/*
 * Small hand-made SVG charts: a line chart over time and a column chart.
 * (They replace a charting library that was half of the app's code and slowed every page with charts.)
 */

export interface Series {
  key: string
  label: string
  color: string
  /** Show a dot at each point (sparse raw data). */
  dots?: boolean
  /** Hide the connecting line (raw measurements under a trend line). */
  noLine?: boolean
}

export function ChartCard({ title, sub, children, legend }: { title: string; sub?: string; children: ReactNode; legend?: Series[] }) {
  return (
    <section className="card chart-card">
      <h2>{title}</h2>
      {sub && <div className="chart-sub">{sub}</div>}
      {legend && legend.length > 1 && (
        <div className="legend">
          {legend.map((s) => (
            <span key={s.key}>
              <i className={s.noLine ? 'dot' : ''} style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      {children}
    </section>
  )
}

/* ---------- shared pieces ---------- */

const charW = (s: string) => s.length * 6.2 // rough width of an 11px label
const X_AXIS_H = 20
const PAD_TOP = 8
const PAD_RIGHT = 12

/** Width of the element, kept up to date. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Round tick values covering [min, max] with about `count` intervals. */
function niceTicks(min: number, max: number, count: number, integer: boolean): number[] {
  if (!(max > min)) {
    const pad = Math.abs(max) * 0.05 || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / mag
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag
  if (integer) step = Math.max(1, Math.round(step))
  const lo = Math.floor(min / step + 1e-9) * step
  const hi = Math.ceil(max / step - 1e-9) * step
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)))
  return ticks
}

/** Tick labels in full below 10 000 (3200), compact from there on (12k). */
const tickLabel = (ticks: number[]) => (ticks[ticks.length - 1] >= 10000 ? fmtAxis : (t: number) => fmtNum(t, 2))

function YGrid({ ticks, y, left, right }: { ticks: number[]; y: (v: number) => number; left: number; right: number }) {
  const label = tickLabel(ticks)
  return (
    <g>
      {ticks.map((t) => {
        const py = Math.round(y(t)) + 0.5
        return (
          <g key={t}>
            <line x1={left} x2={right} y1={py} y2={py} className="viz-grid" />
            <text x={left - 6} y={py} dy="0.32em" textAnchor="end" className="viz-tick">
              {label(t)}
            </text>
          </g>
        )
      })}
    </g>
  )
}

const yAxisWidth = (ticks: number[]) => {
  const label = tickLabel(ticks)
  return Math.max(...ticks.map((t) => charW(label(t)))) + 10
}

function TooltipBox({ title, rows, unit, style }: { title: string; rows: { label: string; color: string; value: number | null }[]; unit: string; style: CSSProperties }) {
  return (
    <div className="viz-tooltip floating" style={style}>
      <div className="t">{title}</div>
      {rows.map((r) => (
        <div className="r" key={r.label}>
          <i style={{ background: r.color }} />
          {r.label}
          <b>
            {fmtNum(r.value)} {unit}
          </b>
        </div>
      ))}
    </div>
  )
}

/** Tooltip placed beside x, flipping to the left near the right edge. */
function tooltipStyle(x: number, width: number): CSSProperties {
  return x > width * 0.55 ? { right: width - x + 12, top: 4 } : { left: x + 12, top: 4 }
}

/**
 * Hover/touch state: index of the highlighted point. Mouse hover clears on leave;
 * on touch the tooltip stays until the next tap elsewhere.
 */
function useActive(count: number, boxRef: RefObject<HTMLDivElement | null>) {
  const [active, setActive] = useState<number | null>(null)
  useEffect(() => {
    if (active == null) return
    const off = (e: globalThis.PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setActive(null)
    }
    document.addEventListener('pointerdown', off)
    return () => document.removeEventListener('pointerdown', off)
  }, [active, boxRef])
  const onKeyDown = (e: KeyboardEvent) => {
    if (!count) return
    if (e.key === 'ArrowRight') setActive((a) => (a == null ? 0 : Math.min(count - 1, a + 1)))
    else if (e.key === 'ArrowLeft') setActive((a) => (a == null ? count - 1 : Math.max(0, a - 1)))
    else if (e.key === 'Escape') setActive(null)
    else return
    e.preventDefault()
  }
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') setActive(null)
  }
  if (active != null && active >= count) setActive(null)
  return { active, setActive, onKeyDown, onLeave, onBlur: () => setActive(null) }
}

/* ---------- line chart over time ---------- */

const DAY_STEPS = [1, 2, 3, 7, 14]
const MONTH_STEPS = [1, 2, 3, 6, 12]

/** Date ticks (as day offsets from `first`) at round steps: days, weeks, then first-of-month. */
function timeTicks(first: string, span: number, maxTicks: number): number[] {
  for (const s of DAY_STEPS) if (span / s <= maxTicks) return Array.from({ length: Math.floor(span / s) + 1 }, (_, i) => i * s)
  const last = addDays(first, span)
  for (const m of MONTH_STEPS) {
    const ticks: number[] = []
    let y = Number(first.slice(0, 4))
    // 0-based month of the first first-of-month on or after `first`
    let mo = Number(first.slice(5, 7)) - (first.endsWith('-01') ? 1 : 0)
    for (;;) {
      if (mo === 12) {
        mo = 0
        y++
      }
      const d = `${y}-${String(mo + 1).padStart(2, '0')}-01`
      if (d > last) break
      if ((y * 12 + mo) % m === 0) ticks.push(daysBetween(first, d))
      mo++
    }
    if (ticks.length <= maxTicks) return ticks
  }
  return []
}

/** Monotone cubic path through the points (same curve as d3's curveMonotoneX: no overshoot). */
function monotonePath(p: { x: number; y: number }[]): string {
  const n = p.length
  if (n < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${q.x},${q.y}`).join('')
  const slope = (i: number) => {
    const h = p[i + 1].x - p[i].x
    return h ? (p[i + 1].y - p[i].y) / h : 0
  }
  const t = new Array<number>(n)
  for (let i = 1; i < n - 1; i++) {
    const h0 = p[i].x - p[i - 1].x
    const h1 = p[i + 1].x - p[i].x
    const s0 = slope(i - 1)
    const s1 = slope(i)
    const q = h0 + h1 ? (s0 * h1 + s1 * h0) / (h0 + h1) : 0
    t[i] = (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(q)) || 0
  }
  const end = (i: number, ti: number) => (p[i + 1].x - p[i].x ? (3 * slope(i) - ti) / 2 : ti)
  t[0] = end(0, t[1])
  t[n - 1] = end(n - 2, t[n - 2])
  let d = `M${p[0].x},${p[0].y}`
  for (let i = 0; i < n - 1; i++) {
    const dx = (p[i + 1].x - p[i].x) / 3
    d += `C${p[i].x + dx},${p[i].y + dx * t[i]},${p[i + 1].x - dx},${p[i + 1].y - dx * t[i + 1]},${p[i + 1].x},${p[i + 1].y}`
  }
  return d
}

type Row = { date: string } & Record<string, number | null | string>

/** Line chart over real time (x spaced by date, not by index). `data` must be sorted by date. */
export function TimeLineChart({ data, series, unit, height = 220 }: { data: Row[]; series: Series[]; unit: string; height?: number }) {
  const [ref, width] = useWidth()
  const { active, setActive, onKeyDown, onLeave, onBlur } = useActive(data.length, ref)
  const val = (d: Row, k: string) => {
    const v = d[k]
    return typeof v === 'number' && isFinite(v) ? v : null
  }

  let body: ReactNode = null
  let tooltip: ReactNode = null
  if (width > 0 && data.length) {
    const first = data[0].date
    const span = daysBetween(first, data[data.length - 1].date)
    const dayOf = data.map((d) => daysBetween(first, d.date))
    const values = data.flatMap((d) => series.map((s) => val(d, s.key))).filter((v): v is number => v != null)
    const yTicks = niceTicks(values.length ? Math.min(...values) : 0, values.length ? Math.max(...values) : 1, 4, false)
    const left = yAxisWidth(yTicks)
    const right = width - PAD_RIGHT
    const top = PAD_TOP
    const bottom = height - X_AXIS_H
    const [y0, y1] = [yTicks[0], yTicks[yTicks.length - 1]]
    const y = (v: number) => bottom - ((v - y0) / (y1 - y0)) * (bottom - top)
    // a single day sits in the middle
    const x = (day: number) => (span ? left + (day / span) * (right - left) : (left + right) / 2)

    const withYear = span > 300
    const fmt = withYear ? fmtShortYear : fmtShort
    const xTicks = timeTicks(first, span, Math.max(1, Math.floor((right - left) / (withYear ? 72 : 56))))

    const nearest = (px: number) => {
      let lo = 0
      let hi = data.length - 1
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (x(dayOf[mid]) < px) lo = mid
        else hi = mid
      }
      return Math.abs(x(dayOf[lo]) - px) <= Math.abs(x(dayOf[hi]) - px) ? lo : hi
    }
    const track = (e: PointerEvent<SVGRectElement>) => {
      const r = e.currentTarget.getBoundingClientRect()
      setActive(nearest(e.clientX - r.left + left))
    }

    // many points: smaller dots without the surface ring, so the cloud doesn't turn into rings
    const dense = (right - left) / data.length < 6
    const ax = active != null ? x(dayOf[active]) : 0
    body = (
      <svg width={width} height={height} role="img" aria-label={`Grafico: ${series.map((s) => s.label).join(', ')}`}>
        <YGrid ticks={yTicks} y={y} left={left} right={right} />
        <line x1={left} x2={right} y1={bottom + 0.5} y2={bottom + 0.5} className="viz-axis" />
        {xTicks.map((d) => {
          const label = fmt(addDays(first, d))
          const tx = x(d)
          const half = charW(label) / 2
          const anchor = tx + half > width ? 'end' : tx - half < 0 ? 'start' : 'middle'
          return (
            <text key={d} x={tx} y={bottom + 14} textAnchor={anchor} className="viz-tick">
              {label}
            </text>
          )
        })}
        {active != null && <line x1={ax} x2={ax} y1={top} y2={bottom} className="viz-cursor" />}
        {series.map((s) => {
          const pts = data.flatMap((d, i) => {
            const v = val(d, s.key)
            return v == null ? [] : [{ x: x(dayOf[i]), y: y(v) }]
          })
          return (
            <g key={s.key}>
              {!s.noLine && <path d={monotonePath(pts)} fill="none" style={{ stroke: s.color }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />}
              {(s.dots || s.noLine) &&
                pts.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={dense ? 2 : 4} style={{ fill: s.color }} className={dense ? 'viz-dot dense' : 'viz-dot'} />)}
            </g>
          )
        })}
        {active != null &&
          series.map((s) => {
            const v = val(data[active], s.key)
            return v == null ? null : <circle key={s.key} cx={ax} cy={y(v)} r={5} style={{ fill: s.color }} className="viz-dot" />
          })}
        <rect
          x={left}
          y={0}
          width={Math.max(0, right - left)}
          height={height}
          fill="transparent"
          style={{ touchAction: 'pan-y' }}
          onPointerDown={track}
          onPointerMove={track}
          onPointerLeave={onLeave}
        />
      </svg>
    )
    if (active != null)
      tooltip = (
        <TooltipBox
          style={tooltipStyle(ax, width)}
          title={fmtShortYear(data[active].date)}
          unit={unit}
          rows={series.map((s) => ({ label: s.label, color: s.color, value: val(data[active], s.key) }))}
        />
      )
  }

  return (
    <div
      ref={ref}
      className="chart-box"
      style={{ height }}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      {body}
      {tooltip}
    </div>
  )
}

/* ---------- column chart ---------- */

/** Path of a column with a rounded top and a square base. */
function columnPath(x: number, yTop: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h)
  return `M${x},${yTop + h}V${yTop + r}Q${x},${yTop} ${x + r},${yTop}H${x + w - r}Q${x + w},${yTop} ${x + w},${yTop + r}V${yTop + h}Z`
}

/** Single-series column chart; `title` is the tooltip heading (defaults to the name). */
export function BarsChart({
  data,
  unit,
  color = 'var(--series-1)',
  label,
  height = 220,
  digits = 0,
}: {
  data: { name: string; value: number; title?: string }[]
  unit: string
  color?: string
  label: string
  height?: number
  digits?: number
}) {
  const [ref, width] = useWidth()
  const { active, setActive, onKeyDown, onLeave, onBlur } = useActive(data.length, ref)

  let body: ReactNode = null
  let tooltip: ReactNode = null
  if (width > 0 && data.length) {
    const yTicks = niceTicks(0, Math.max(1, ...data.map((d) => d.value)), 4, true)
    const left = yAxisWidth(yTicks)
    const right = width - PAD_RIGHT
    const top = PAD_TOP
    const bottom = height - X_AXIS_H
    const yMax = yTicks[yTicks.length - 1]
    const y = (v: number) => bottom - (v / yMax) * (bottom - top)
    const band = (right - left) / data.length
    // columns at most 24px, 2px of air between neighbours
    const bw = Math.max(1, Math.min(24, band - 2))
    // x labels placed from the most recent backwards, skipping any that would touch the previous one
    const labels: { i: number; x: number; anchor: 'middle' | 'end' }[] = []
    let limit = width
    for (let i = data.length - 1; i >= 0; i--) {
      const cx = left + band * i + band / 2
      const w = charW(data[i].name)
      const anchor = cx + w / 2 > width ? 'end' : 'middle'
      const l = anchor === 'end' ? cx - w : cx - w / 2
      if ((anchor === 'end' ? cx : cx + w / 2) + 10 > limit) continue
      labels.push({ i, x: cx, anchor })
      limit = l
    }

    const track = (e: PointerEvent<SVGRectElement>) => {
      const r = e.currentTarget.getBoundingClientRect()
      setActive(Math.min(data.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / band))))
    }

    body = (
      <svg width={width} height={height} role="img" aria-label={`Grafico a colonne: ${label}`}>
        {active != null && <rect x={left + band * active} y={top} width={band} height={bottom - top} className="viz-band" />}
        <YGrid ticks={yTicks} y={y} left={left} right={right} />
        {data.map((d, i) => {
          const h = bottom - y(d.value)
          return d.value > 0 ? <path key={i} d={columnPath(left + band * i + (band - bw) / 2, bottom - h, bw, h)} style={{ fill: color }} /> : null
        })}
        {labels.map((l) => (
          <text key={l.i} x={l.x} y={bottom + 14} textAnchor={l.anchor} className="viz-tick">
            {data[l.i].name}
          </text>
        ))}
        <line x1={left} x2={right} y1={bottom + 0.5} y2={bottom + 0.5} className="viz-axis" />
        <rect
          x={left}
          y={0}
          width={Math.max(0, right - left)}
          height={height}
          fill="transparent"
          style={{ touchAction: 'pan-y' }}
          onPointerDown={track}
          onPointerMove={track}
          onPointerLeave={onLeave}
        />
      </svg>
    )
    if (active != null) {
      const d = data[active]
      tooltip = (
        <TooltipBox
          style={tooltipStyle(left + band * (active + 0.5), width)}
          title={d.title ?? d.name}
          unit={unit}
          rows={[{ label, color, value: Number(d.value.toFixed(digits)) }]}
        />
      )
    }
  }

  return (
    <div
      ref={ref}
      className="chart-box"
      style={{ height }}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      {body}
      {tooltip}
    </div>
  )
}
