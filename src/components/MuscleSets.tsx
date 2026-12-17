import { fmtNum } from '../lib/util'

/** Commonly cited weekly range of hard sets per muscle group for hypertrophy. */
export const SET_BAND: [number, number] = [10, 20]

export type BandStatus = 'below' | 'in' | 'above'

export function bandStatus(perWeek: number): BandStatus {
  return perWeek < SET_BAND[0] ? 'below' : perWeek > SET_BAND[1] ? 'above' : 'in'
}

const STATUS_LABEL: Record<BandStatus, string> = { below: 'sotto', in: 'in fascia', above: 'sopra' }

/**
 * Weekly working sets per muscle group, drawn as bars against the reference band.
 * Status is written as text next to each bar, never conveyed by color alone.
 */
export function MuscleSets({ rows, periodLabel = 'nel periodo' }: { rows: { name: string; perWeek: number; total: number }[]; periodLabel?: string }) {
  const max = Math.max(SET_BAND[1] * 1.25, ...rows.map((r) => r.perWeek * 1.05))
  const pct = (v: number) => `${(v / max) * 100}%`
  return (
    <div className="ms">
      {rows.map((r) => {
        const st = bandStatus(r.perWeek)
        return (
          <div key={r.name} className="ms-row" title={`${r.name}: ${fmtNum(r.perWeek)} serie a settimana (${fmtNum(r.total)} ${periodLabel}) · ${STATUS_LABEL[st]}`}>
            <div className="ms-name">{r.name}</div>
            <div className="ms-track">
              <div className="ms-band" style={{ left: pct(SET_BAND[0]), width: pct(SET_BAND[1] - SET_BAND[0]) }} />
              <div className="ms-bar" style={{ width: pct(r.perWeek) }} />
            </div>
            <div className="ms-val">
              <b>{fmtNum(r.perWeek)}</b>
              <span className={`ms-status ${st}`}>{STATUS_LABEL[st]}</span>
            </div>
          </div>
        )
      })}
      <div className="ms-row ms-axis" aria-hidden="true">
        <div />
        <div className="ms-track ms-ticks">
          {[0, SET_BAND[0], SET_BAND[1]].map((t) => (
            <span key={t} style={{ left: pct(t) }}>
              {t}
            </span>
          ))}
        </div>
        <div />
      </div>
      <div className="ms-legend">
        <span className="ms-legend-band" /> fascia di riferimento {SET_BAND[0]}–{SET_BAND[1]} serie a settimana
      </div>
    </div>
  )
}
