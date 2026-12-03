import { useState } from 'react'
import { periodRange, type Period, type PeriodKey } from '../lib/stats'
import { addDays, todayISO } from '../lib/util'
import { Segmented } from './ui'

const OPTIONS: { value: PeriodKey; label: string }[] = [
  { value: '4w', label: '4 sett.' },
  { value: '3m', label: '3 mesi' },
  { value: '6m', label: '6 mesi' },
  { value: '1y', label: '1 anno' },
  { value: 'all', label: 'Tutto' },
  { value: 'custom', label: 'Date…' },
]

/** Shared period state; the selected key is remembered across pages. */
export function usePeriod(firstDate: string | null) {
  const [key, setKeyState] = useState<PeriodKey>(() => (localStorage.getItem('gym.period') as PeriodKey) || '3m')
  const [custom, setCustom] = useState<Period>({ from: addDays(todayISO(), -90), to: todayISO() })
  const setKey = (k: PeriodKey) => {
    localStorage.setItem('gym.period', k)
    setKeyState(k)
  }
  return { key, setKey, custom, setCustom, period: periodRange(key, custom, firstDate) }
}

export function PeriodFilter({ p }: { p: ReturnType<typeof usePeriod> }) {
  return (
    <div className="stack" style={{ gap: 8 }}>
      <Segmented value={p.key} options={OPTIONS} onChange={p.setKey} />
      {p.key === 'custom' && (
        <div className="row">
          <label className="field" style={{ flex: 1 }}>
            <span>Dal</span>
            <input className="input" type="date" value={p.custom.from} max={p.custom.to} onChange={(e) => e.target.value && p.setCustom({ ...p.custom, from: e.target.value })} />
          </label>
          <label className="field" style={{ flex: 1 }}>
            <span>Al</span>
            <input className="input" type="date" value={p.custom.to} min={p.custom.from} onChange={(e) => e.target.value && p.setCustom({ ...p.custom, to: e.target.value })} />
          </label>
        </div>
      )}
    </div>
  )
}
