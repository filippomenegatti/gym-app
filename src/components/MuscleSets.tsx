import { useState } from 'react'
import { SET_WEIGHTS, type Exercise } from '../lib/db'
import type { MuscleVolume } from '../lib/stats'
import { daysBetween, fmtNum, fmtShort, todayISO } from '../lib/util'

/** Commonly cited weekly range of hard sets per muscle group for hypertrophy. */
export const SET_BAND: [number, number] = [10, 20]

export type BandStatus = 'below' | 'in' | 'above'

export function bandStatus(perWeek: number): BandStatus {
  return perWeek < SET_BAND[0] ? 'below' : perWeek > SET_BAND[1] ? 'above' : 'in'
}

const STATUS_LABEL: Record<BandStatus, string> = { below: 'sotto', in: 'in fascia', above: 'sopra' }

/**
 * Equivalent working sets per muscle group, per week: direct sets (solid) plus the weighted
 * contribution of indirect sets (lighter), drawn against the reference band. Tapping a row shows
 * raw counts, frequency and the exercises behind it. Status is written as text, never color alone.
 */
export function MuscleSets({
  rows,
  weeks,
  exMap,
  periodLabel,
  targets,
}: {
  rows: MuscleVolume[]
  weeks: number
  exMap: Map<string, Exercise>
  periodLabel: string
  /** Planned equivalent sets per group: shows "done / planned" with a target mark, and no status. */
  targets?: Map<string, number>
}) {
  const [open, setOpen] = useState<string | null>(null)
  const per = (v: number) => v / weeks
  const max = Math.max(SET_BAND[1] * 1.25, ...rows.map((r) => per(r.equivalent) * 1.05), ...[...(targets?.values() ?? [])].map((t) => t * 1.05))
  const pct = (v: number) => `${(v / max) * 100}%`
  const today = todayISO()
  return (
    <div className="ms">
      {rows.map((r) => {
        const st = bandStatus(per(r.equivalent))
        const isOpen = open === r.name
        const ind = r.indirect * SET_WEIGHTS.secondary
        const target = targets?.get(r.name) ?? 0
        return (
          <div key={r.name} className={`ms-item${isOpen ? ' open' : ''}`}>
            <button
              type="button"
              className="ms-row"
              aria-expanded={isOpen}
              onClick={() => setOpen(isOpen ? null : r.name)}
              title={
                targets
                  ? `${r.name}: ${fmtNum(r.equivalent)} serie equivalenti svolte su ${fmtNum(target)} pianificate`
                  : `${r.name}: ${fmtNum(per(r.equivalent))} serie equivalenti a settimana · ${STATUS_LABEL[st]}`
              }
            >
              <div className="ms-name">{r.name}</div>
              <div className="ms-track">
                <div className="ms-band" style={{ left: pct(SET_BAND[0]), width: pct(SET_BAND[1] - SET_BAND[0]) }} />
                {r.direct > 0 && <div className="ms-bar" style={{ width: pct(per(r.direct)) }} />}
                {ind > 0 && <div className="ms-bar ind" style={{ left: pct(per(r.direct)), width: pct(per(ind)) }} />}
                {target > 0 && <div className="ms-target" style={{ left: pct(target) }} />}
              </div>
              {targets ? (
                <div className="ms-val">
                  <b>{fmtNum(r.equivalent)}</b>
                  <span className="ms-status">/ {fmtNum(target)}</span>
                </div>
              ) : (
                <div className="ms-val">
                  <b>{fmtNum(per(r.equivalent))}</b>
                  <span className={`ms-status ${st}`}>{STATUS_LABEL[st]}</span>
                </div>
              )}
            </button>
            {isOpen && (
              <div className="ms-detail small">
                <div>
                  <b>{fmtNum(r.direct)}</b> dirette + <b>{fmtNum(r.indirect)}</b> indirette × {fmtNum(SET_WEIGHTS.secondary)} = <b>{fmtNum(r.equivalent)}</b> serie equivalenti {periodLabel}
                  {weeks !== 1 && ` (${fmtNum(per(r.equivalent))} a settimana)`}
                  {targets && `; pianificate ${fmtNum(target)}`}
                </div>
                <div className="muted">
                  Giorni con stimolo diretto: {r.directDays}
                  {r.indirectOnlyDays > 0 && ` · solo indiretto: ${r.indirectOnlyDays}`}
                  {r.lastDirect && ` · ultimo diretto ${fmtShort(r.lastDirect)} (${agoLabel(daysBetween(r.lastDirect, today))})`}
                </div>
                {r.contributors.length > 0 ? (
                  <ul className="ms-contrib">
                    {r.contributors.map((c) => (
                      <li key={c.exerciseId}>
                        <span>{exMap.get(c.exerciseId)?.name ?? 'Esercizio eliminato'}</span>
                        <span className="muted">{[c.direct ? `${fmtNum(c.direct)} dirette` : '', c.indirect ? `${fmtNum(c.indirect)} indirette` : ''].filter(Boolean).join(' + ')}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="muted">Nessuna serie {periodLabel}.</div>
                )}
              </div>
            )}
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
        <span className="ms-legend-key" /> dirette
        <span className="ms-legend-key ind" /> indirette × {fmtNum(SET_WEIGHTS.secondary)}
        {targets && (
          <>
            <span className="ms-legend-target" /> pianificato
          </>
        )}
        <span className="ms-legend-band" /> riferimento {SET_BAND[0]}–{SET_BAND[1]}
      </div>
    </div>
  )
}

function agoLabel(d: number): string {
  return d <= 0 ? 'oggi' : d === 1 ? 'ieri' : `${d} giorni fa`
}
