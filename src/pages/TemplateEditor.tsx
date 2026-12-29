import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ExercisePicker } from '../components/ExercisePicker'
import { IconDown, IconPlus, IconTrash, IconUp } from '../components/Icons'
import { NumInput } from '../components/NumInput'
import { Empty, TopBar } from '../components/ui'
import { rirRange, type Template, type TemplateExercise } from '../lib/db'
import { distinct, remove, save, useAutosave, useExerciseMap, useTemplate, useTemplates } from '../lib/store'
import { moveBetweenTemplates, replaceInTemplate } from '../lib/edit'
import { createFromTemplate, SUPERSET_LETTERS } from '../lib/workouts'
import { uid } from '../lib/util'

export function TemplateEditorPage() {
  const { id } = useParams()
  const stored = useTemplate(id)
  if (stored === undefined) return null
  if (stored === null || stored.deleted)
    return (
      <>
        <TopBar title="Scheda" back="/allenamenti" />
        <Empty>Scheda non trovata.</Empty>
      </>
    )
  return <Editor key={stored.id} initial={stored} />
}

function Editor({ initial }: { initial: Template }) {
  const nav = useNavigate()
  const exMap = useExerciseMap()
  const allTemplates = useTemplates() ?? []
  const routines = distinct(allTemplates.map((x) => x.routine ?? ''))
  const [t, setT] = useState(initial)
  const [picker, setPicker] = useState(false)
  // row whose exercise is being replaced
  const [replacing, setReplacing] = useState<string | null>(null)
  const others = allTemplates.filter((x) => x.id !== t.id)

  const { schedule, flush, discard } = useAutosave<Template>('templates')
  const update = (fn: (t: Template) => Template) =>
    setT((prev) => {
      const next = fn(prev)
      schedule(next)
      return next
    })
  const updateEx = (id: string, patch: Partial<TemplateExercise>) =>
    update((t) => ({ ...t, exercises: t.exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)) }))
  const move = (i: number, dir: number) =>
    update((t) => {
      const arr = [...t.exercises]
      const j = i + dir
      if (j < 0 || j >= arr.length) return t
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
      return { ...t, exercises: arr }
    })

  /** Moves a row to another template: this one is saved right away, the other one gets the row at the end. */
  async function moveTo(rowId: string, otherId: string) {
    const other = others.find((x) => x.id === otherId)
    if (!other) return
    const res = moveBetweenTemplates(t, other, rowId)
    update(() => res.from)
    flush()
    await save('templates', res.to)
  }

  return (
    <>
      <TopBar title={t.name || 'Scheda'} back="/allenamenti" />
      <div className="stack">
        <div className="card tight stack" style={{ gap: 8 }}>
          <label className="field">
            <span>Nome scheda</span>
            <input className="input" value={t.name} onChange={(e) => update((t) => ({ ...t, name: e.target.value }))} />
          </label>
          <textarea className="input" placeholder="Note" value={t.notes} onChange={(e) => update((t) => ({ ...t, notes: e.target.value }))} />
          <label className="field">
            <span>Routine (facoltativo)</span>
            <input className="input" list="dl-routines" placeholder="es. Lower / Upper / Full" value={t.routine ?? ''} onChange={(e) => update((t) => ({ ...t, routine: e.target.value }))} />
            <datalist id="dl-routines">
              {routines.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
            <small className="muted">Le schede con la stessa routine formano la settimana: la dashboard confronta le serie svolte con quelle pianificate per ogni gruppo muscolare.</small>
          </label>
          {!!t.routine?.trim() && (
            <label className="check">
              <input type="checkbox" checked={!!t.optional} onChange={(e) => update((t) => ({ ...t, optional: e.target.checked }))} />
              <span>
                Seduta facoltativa
                <br />
                <small className="muted">Esclusa dalle serie pianificate della settimana, a meno che scegli «Con facoltative».</small>
              </span>
            </label>
          )}
        </div>

        {t.exercises.map((te, i) => (
          <div key={te.id}>
            {te.superset && <div className="superset-label">Superserie {te.superset}</div>}
            <div className={`ex-block stack${te.superset ? ' in-superset' : ''}`} style={{ gap: 8 }}>
              <div className="row">
                <div className="list-title" style={{ flex: 1 }}>
                  {exMap.get(te.exerciseId)?.name ?? 'Esercizio eliminato'}
                </div>
                <button className="icon-btn" aria-label="Sposta su" disabled={i === 0} onClick={() => move(i, -1)}>
                  <IconUp />
                </button>
                <button className="icon-btn" aria-label="Sposta giù" disabled={i === t.exercises.length - 1} onClick={() => move(i, 1)}>
                  <IconDown />
                </button>
                <button className="icon-btn" aria-label="Rimuovi" style={{ color: 'var(--danger)' }} onClick={() => update((t) => ({ ...t, exercises: t.exercises.filter((e) => e.id !== te.id) }))}>
                  <IconTrash />
                </button>
              </div>
              <div className="row">
                <label className="field" style={{ width: 70 }}>
                  <span>Serie</span>
                  <NumInput className="input" ariaLabel="Serie" integer value={te.sets} onChange={(v) => updateEx(te.id, { sets: Math.max(1, Math.min(20, v ?? 1)) })} />
                </label>
                <label className="field" style={{ flex: 1 }}>
                  <span>Ripetizioni obiettivo</span>
                  <input className="input" placeholder="es. 8-10" value={te.reps} onChange={(e) => updateEx(te.id, { reps: e.target.value })} />
                </label>
                <label className="field" style={{ width: 110 }}>
                  <span>Superserie</span>
                  <select className="input" value={te.superset} onChange={(e) => updateEx(te.id, { superset: e.target.value })}>
                    <option value="">–</option>
                    {SUPERSET_LETTERS.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <label className="field" style={{ width: 70 }}>
                  <span>RIR da</span>
                  <NumInput className="input" ariaLabel="RIR obiettivo minimo" integer placeholder="–" value={te.rir?.min ?? null} onChange={(v) => updateEx(te.id, { rir: v == null ? null : rirRange(v, te.rir?.max ?? v) })} />
                </label>
                <label className="field" style={{ width: 70 }}>
                  <span>a</span>
                  <NumInput className="input" ariaLabel="RIR obiettivo massimo" integer placeholder="–" value={te.rir?.max ?? null} onChange={(v) => updateEx(te.id, { rir: v == null ? null : rirRange(te.rir?.min ?? v, v) })} />
                </label>
                <small className="muted" style={{ flex: 1, paddingBottom: 10 }}>
                  RIR obiettivo, facoltativo
                </small>
              </div>
              <input className="input" placeholder="Note" value={te.notes} onChange={(e) => updateEx(te.id, { notes: e.target.value })} />
              <div className="row wrap" style={{ gap: 8 }}>
                <button className="btn sm" onClick={() => setReplacing(te.id)}>
                  Sostituisci
                </button>
                {others.length > 0 && (
                  <select className="input sm" style={{ flex: '1 1 140px', width: 'auto' }} aria-label="Sposta in un'altra scheda" value="" onChange={(e) => void moveTo(te.id, e.target.value)}>
                    <option value="">Sposta in un'altra scheda…</option>
                    {others.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                        {o.routine ? ` (${o.routine})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>
        ))}

        <button className="btn block" onClick={() => setPicker(true)}>
          <IconPlus /> Esercizio
        </button>
        <button
          className="btn primary block"
          disabled={!t.exercises.length}
          onClick={async () => {
            flush()
            const id = await createFromTemplate(t)
            nav(`/allenamenti/${id}`)
          }}
        >
          Inizia allenamento con questa scheda
        </button>
        <button
          className="btn danger block"
          onClick={async () => {
            if (!confirm('Eliminare questa scheda? Gli allenamenti già fatti restano.')) return
            discard()
            await remove('templates', t.id)
            nav('/allenamenti', { replace: true })
          }}
        >
          Elimina scheda
        </button>
      </div>
      {replacing && (
        <ExercisePicker
          title="Sostituisci con"
          onClose={() => setReplacing(null)}
          onPick={(ex) => {
            update((t) => replaceInTemplate(t, replacing, ex.id))
            setReplacing(null)
          }}
        />
      )}
      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onPick={(ex) => update((t) => ({ ...t, exercises: [...t.exercises, { id: uid(), exerciseId: ex.id, sets: 3, reps: '', superset: '', notes: '' }] }))}
        />
      )}
    </>
  )
}
