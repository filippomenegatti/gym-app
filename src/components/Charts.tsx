import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { fmtAxis, fmtNum, fmtShort, fmtShortYear, parseISO, toISO } from '../lib/util'

export interface Series {
  key: string
  label: string
  color: string
  /** Show a dot at each point (sparse raw data). */
  dots?: boolean
  /** Hide the connecting line (raw measurements under a trend line). */
  noLine?: boolean
}

const axisProps = {
  stroke: 'var(--text-secondary)',
  tick: { fill: 'var(--text-secondary)', fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: 'var(--border)' },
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

function TooltipBox({ title, rows, unit }: { title: string; rows: { label: string; color: string; value: number | null }[]; unit: string }) {
  return (
    <div className="viz-tooltip">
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

/** Line chart over real time (x spaced by date, not by index). */
export function TimeLineChart({
  data,
  series,
  unit,
  height = 220,
}: {
  data: ({ date: string } & Record<string, number | null | string>)[]
  series: Series[]
  unit: string
  height?: number
}) {
  const rows = data.map((d) => ({ ...d, t: parseISO(d.date).getTime() }))
  const spanYears = rows.length > 1 && rows[rows.length - 1].t - rows[0].t > 300 * 86400000
  const fmt = (t: number) => (spanYears ? fmtShortYear : fmtShort)(toISO(new Date(t)))
  return (
    <div className="chart-box" style={{ height }}>
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
          <CartesianGrid stroke="var(--grid)" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={fmt} minTickGap={28} {...axisProps} />
          <YAxis domain={['auto', 'auto']} tickFormatter={fmtAxis} width={44} {...axisProps} />
          <Tooltip
            cursor={{ stroke: 'var(--text-secondary)', strokeDasharray: '3 3' }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TooltipBox
                  title={fmtShortYear(toISO(new Date(label as number)))}
                  unit={unit}
                  rows={series.map((s) => ({
                    label: s.label,
                    color: s.color,
                    value: (payload[0].payload as Record<string, number | null>)[s.key] ?? null,
                  }))}
                />
              ) : null
            }
          />
          {series.map((s) => (
            <Line
              key={s.key}
              dataKey={s.key}
              type="monotone"
              stroke={s.noLine ? 'none' : s.color}
              strokeWidth={2}
              connectNulls
              dot={s.dots || s.noLine ? { r: 3.5, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 2 } : false}
              activeDot={{ r: 5, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Single-series bar chart. `horizontal` lays categories down the y axis (long names). */
export function BarsChart({
  data,
  unit,
  color = 'var(--series-1)',
  label,
  horizontal,
  height,
  digits = 0,
}: {
  data: { name: string; value: number; title?: string }[]
  unit: string
  color?: string
  label: string
  horizontal?: boolean
  height?: number
  digits?: number
}) {
  const h = height ?? (horizontal ? Math.max(120, data.length * 30 + 30) : 220)
  const tooltip = (
    <Tooltip
      cursor={{ fill: 'var(--surface-2)' }}
      content={({ active, payload }) => {
        if (!active || !payload?.length) return null
        const p = payload[0].payload as { name: string; value: number; title?: string }
        return <TooltipBox title={p.title ?? p.name} unit={unit} rows={[{ label, color, value: Number(p.value.toFixed(digits)) }]} />
      }}
    />
  )
  return (
    <div className="chart-box" style={{ height: h }}>
      <ResponsiveContainer>
        {horizontal ? (
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }} barCategoryGap={4}>
            <CartesianGrid stroke="var(--grid)" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tickFormatter={fmtAxis} {...axisProps} />
            <YAxis type="category" dataKey="name" width={110} {...axisProps} />
            {tooltip}
            <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
          </BarChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }} barCategoryGap={2}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="name" minTickGap={16} {...axisProps} />
            <YAxis allowDecimals={false} tickFormatter={fmtAxis} width={44} {...axisProps} />
            {tooltip}
            <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  )
}
