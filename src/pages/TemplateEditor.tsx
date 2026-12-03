import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ExercisePicker } from '../components/ExercisePicker'
import { IconDown, IconPlus, IconTrash, IconUp } from '../components/Icons'
import { NumInput } from '../components/NumInput'
import { Empty, TopBar } from '../components/ui'
import type { Template, TemplateExercise } from '../lib/db'
import { remove, save, useExerciseMap, useTemplate } from '../lib/store'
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
  const [t, setT] = useState(initial)
  const [picker, setPicker] = useState(false)

  const pending = useRef<Template | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (pending.current) {
      void save('templates', pending.current)
      pending.current = null
    }
  }, [])
  useEffect(() => flush, [flush])
  const update = (fn: (t: Template) => Template) =>
    setT((prev) => {
      const next = fn(prev)
      pending.current = next
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, 500)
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
              <input className="input" placeholder="Note" value={te.notes} onChange={(e) => updateEx(te.id, { notes: e.target.value })} />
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
            pending.current = null
            await remove('templates', t.id)
            nav('/allenamenti', { replace: true })
          }}
        >
          Elimina scheda
        </button>
      </div>
      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onPick={(ex) => update((t) => ({ ...t, exercises: [...t.exercises, { id: uid(), exerciseId: ex.id, sets: 3, reps: '', superset: '', notes: '' }] }))}
        />
      )}
    </>
  )
}
