import { useMemo, useState } from 'react'
import { ChartCard, TimeLineChart, type Series } from '../components/Charts'
import { IconPlus, IconTrash } from '../components/Icons'
import { NumInput } from '../components/NumInput'
import { PeriodFilter, usePeriod } from '../components/PeriodFilter'
import { Empty, Modal, MoreButton, Tile, TopBar, useChunked } from '../components/ui'
import type { BodyWeight } from '../lib/db'
import { inPeriod, movingAverage } from '../lib/stats'
import { bodyWeightOn, remove, save, useBodyWeights } from '../lib/store'
import { addDays, fmtDate, fmtKg, fmtNum, todayISO, uid } from '../lib/util'

export function BodyWeightPage() {
  const list = useBodyWeights()
  const [form, setForm] = useState<BodyWeight | 'new' | null>(null)
  const period = usePeriod(list?.[0]?.date ?? null)
  const points = useMemo(() => {
    if (!list) return []
    const ma = movingAverage(
      list.map((b) => ({ date: b.date, value: b.weight })),
      7,
    )
    return list.map((b, i) => ({ date: b.date, w: b.weight, ma: ma[i] != null ? Number(ma[i]!.toFixed(2)) : null }))
  }, [list])
  const newestFirst = useMemo(() => (list ? [...list].reverse() : []), [list])
  const { shown, rest, more } = useChunked('weights', newestFirst)
  const { from, to } = period.period
  const inP = useMemo(() => points.filter((p) => inPeriod(p.date, { from, to })), [points, from, to])
  if (!list) return null

  const weights = inP.map((p) => p.w)
  const latest = list[list.length - 1]
  const ago30 = newestFirst.find((b) => b.date <= addDays(latest?.date ?? todayISO(), -30))
  const change = inP.length > 1 ? inP[inP.length - 1].ma! - inP[0].ma! : null

  const series: Series[] = [
    { key: 'w', label: 'Pesate', color: 'var(--series-1)', noLine: true },
    { key: 'ma', label: 'Media mobile 7 giorni', color: 'var(--series-2)' },
  ]

  return (
    <>
      <TopBar title="Peso corporeo" />
      <div className="stack">
        {!list.length ? (
          <Empty>
            Nessuna pesata registrata.
            <br />
            Premi + per aggiungere il tuo peso.
          </Empty>
        ) : (
          <>
            <div className="tiles">
              <Tile label="Ultimo peso" value={fmtKg(latest.weight)} sub={fmtDate(latest.date)} />
              <Tile
                label="Rispetto a 30 giorni fa"
                value={ago30 ? `${latest.weight - ago30.weight >= 0 ? '+' : ''}${fmtNum(latest.weight - ago30.weight)} kg` : '–'}
                sub={ago30 ? `da ${fmtKg(ago30.weight)}` : 'dati insufficienti'}
              />
            </div>
            <PeriodFilter p={period} />
            {inP.length ? (
              <>
                <div className="tiles">
                  <Tile label="Media" value={fmtKg(weights.reduce((a, b) => a + b, 0) / weights.length)} sub={`${weights.length} pesate`} />
                  <Tile label="Minimo" value={fmtKg(Math.min(...weights))} />
                  <Tile label="Massimo" value={fmtKg(Math.max(...weights))} />
                  <Tile label="Variazione (media mobile)" value={change != null ? `${change >= 0 ? '+' : ''}${fmtNum(change)} kg` : '–'} sub="nel periodo" />
                </div>
                <ChartCard title="Andamento" sub="kg" legend={series}>
                  <TimeLineChart data={inP} series={series} unit="kg" height={240} />
                </ChartCard>
              </>
            ) : (
              <Empty>Nessuna pesata nel periodo selezionato.</Empty>
            )}
            <div className="group-label">Tutte le pesate</div>
            <div className="list">
              {shown.map((b) => (
                <button key={b.id} className="list-item" onClick={() => setForm(b)}>
                  <div className="grow">{fmtDate(b.date)}</div>
                  <b style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtKg(b.weight)}</b>
                </button>
              ))}
            </div>
            <MoreButton rest={rest} onClick={more} />
          </>
        )}
      </div>
      <button className="fab" aria-label="Aggiungi peso" onClick={() => setForm('new')}>
        <IconPlus />
      </button>
      {form && <WeightForm initial={form === 'new' ? undefined : form} last={latest?.weight ?? null} onClose={() => setForm(null)} />}
    </>
  )
}

function WeightForm({ initial, last, onClose }: { initial?: BodyWeight; last: number | null; onClose: () => void }) {
  const [date, setDate] = useState(initial?.date ?? todayISO())
  const [weight, setWeight] = useState<number | null>(initial?.weight ?? null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!weight || weight <= 0) return
    // One entry per day: entering a date that already has a weight replaces it.
    const same = initial ? undefined : await bodyWeightOn(date)
    await save<BodyWeight>('bodyWeights', { id: initial?.id ?? same?.id ?? uid(), updatedAt: 0, date, weight })
    onClose()
  }

  return (
    <Modal title={initial ? 'Modifica pesata' : 'Nuova pesata'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Data</span>
          <input className="input" type="date" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Peso (kg)</span>
          <NumInput className="input" ariaLabel="Peso in kg" value={weight} placeholder={last != null ? fmtNum(last) : 'es. 75,4'} onChange={setWeight} />
        </label>
        <button className="btn primary block" type="submit" disabled={!weight || weight <= 0}>
          Salva
        </button>
        {initial && (
          <button
            type="button"
            className="btn danger block"
            onClick={async () => {
              await remove('bodyWeights', initial.id)
              onClose()
            }}
          >
            <IconTrash /> Elimina
          </button>
        )}
      </form>
    </Modal>
  )
}
