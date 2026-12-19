import { useMemo, useState } from 'react'
import type { Exercise, Template } from '../lib/db'
import { applyUpdate, findUpdate, matchExercise, presetExerciseRecord, presetTemplates, PRESETS, type Preset, type RoutineUpdate } from '../lib/presets'
import { muscleVolume, templateBlocks } from '../lib/stats'
import { save, useExercises } from '../lib/store'
import { fmtNum } from '../lib/util'
import { Modal, Segmented } from './ui'

/** Planned sets per muscle group for a set of templates, with the real counting rules. */
export function PlannedVolume({ templates, exMap }: { templates: Template[]; exMap: Map<string, Exercise> }) {
  const hasOptional = templates.some((t) => t.optional)
  const [withOptional, setWithOptional] = useState<'no' | 'yes'>('no')
  const ts = withOptional === 'yes' ? templates : templates.filter((t) => !t.optional)
  const rows = muscleVolume(templateBlocks(ts), exMap, false).sort((a, b) => b.equivalent - a.equivalent || a.name.localeCompare(b.name, 'it'))
  const physical = ts.reduce((a, t) => a + t.exercises.reduce((m, e) => m + e.sets, 0), 0)
  return (
    <div className="stack" style={{ gap: 8 }}>
      {hasOptional && (
        <Segmented
          value={withOptional}
          onChange={setWithOptional}
          options={[
            { value: 'no', label: 'Solo obbligatorie' },
            { value: 'yes', label: 'Con facoltative' },
          ]}
        />
      )}
      <div className="small muted">
        {physical} serie fisiche a settimana. Equivalenti = dirette + indirette × 0,5: una serie multiarticolare conta per tutti i suoi gruppi, quindi la somma delle equivalenti supera le serie fisiche.
      </div>
      <div className="table-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Gruppo</th>
              <th>Dirette</th>
              <th>Indirette</th>
              <th>Equivalenti</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>{r.name}</td>
                <td>{fmtNum(r.direct)}</td>
                <td>{fmtNum(r.indirect)}</td>
                <td>
                  <b>{fmtNum(r.equivalent)}</b>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Adds a proposed routine: the user confirms which of their exercises to reuse; nothing existing is changed. */
export function PresetModal({ templates, onClose }: { templates: Template[]; onClose: () => void }) {
  const exercises = useExercises() ?? []
  const [presetId, setPresetId] = useState(PRESETS[0].id)
  const preset = PRESETS.find((p) => p.id === presetId)!
  const used = useMemo(() => preset.exercises.filter((pe) => preset.sessions.some((s) => s.items.some((i) => i.key === pe.key))), [preset])
  // user's choice per preset exercise: existing exercise id, or '' to create a new one; default = name match
  const [overrides, setChoice] = useState<Record<string, string>>({})
  const choice: Record<string, string> = Object.fromEntries(used.map((pe) => [pe.key, pe.key in overrides ? overrides[pe.key] : (matchExercise(pe, exercises)?.id ?? '')]))
  const [busy, setBusy] = useState(false)
  const exists = templates.some((t) => t.routine?.trim() === preset.routine)
  const newCount = used.filter((pe) => !choice[pe.key]).length

  async function apply(p: Preset) {
    setBusy(true)
    const ids = new Map<string, string>()
    for (const pe of used) ids.set(pe.key, choice[pe.key] || (await save('exercises', presetExerciseRecord(pe, exercises))).id)
    for (const t of presetTemplates(p, (k) => ids.get(k)!)) await save('templates', t)
    onClose()
  }

  if (exists) return <RoutineUpdates preset={preset} templates={templates} exercises={exercises} onClose={onClose} />

  return (
    <Modal title="Routine proposta" onClose={onClose}>
      <div className="stack">
        {PRESETS.length > 1 && (
          <select className="input" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        )}
        <div>
          <div className="list-title">{preset.title}</div>
          <div className="small muted">{preset.description}</div>
        </div>
        <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
          {preset.sessions.map((s) => (
            <li key={s.name}>
              {s.name}: {s.items.reduce((a, i) => a + i.sets, 0)} serie{s.optional ? ' (facoltativa)' : ''}
            </li>
          ))}
        </ul>
        <div className="small muted">
          Vengono create {preset.sessions.length} schede normali, modificabili. Ripetizioni obiettivo, RIR e recupero sono indicati nelle note; nessun carico iniziale. Scegli quali tuoi esercizi usare: quelli
          esistenti non vengono modificati.
        </div>
        <div className="list">
          {used.map((pe) => (
            <div key={pe.key} className="list-item" style={{ flexWrap: 'wrap', gap: 6 }}>
              <div className="grow" style={{ minWidth: 140 }}>
                <div className="list-title">{pe.name}</div>
                <div className="small muted">
                  {pe.primary.join(' e ')}
                  {pe.secondary.length ? ` + ${pe.secondary.join(', ')}` : ''}
                </div>
              </div>
              <select className="input" style={{ maxWidth: 190 }} aria-label={`Esercizio per ${pe.name}`} value={choice[pe.key]} onChange={(e) => setChoice({ ...overrides, [pe.key]: e.target.value })}>
                <option value="">Crea nuovo</option>
                {exercises.map((e) => (
                  <option key={e.id} value={e.id}>
                    Usa: {e.name}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <button className="btn primary block" disabled={busy} onClick={() => apply(preset)}>
          Aggiungi {preset.sessions.length} schede{newCount ? ` e ${newCount} esercizi nuovi` : ''}
        </button>
      </div>
    </Modal>
  )
}

/** Updates of a preset still applicable to the user's copy of the routine. */
export function pendingUpdates(preset: Preset, templates: Template[], exercises: Exercise[]) {
  return (preset.updates ?? []).flatMap((u) => {
    const at = findUpdate(preset, u, templates, exercises)
    return at ? [{ u, ...at }] : []
  })
}

/**
 * The routine already exists: offers the preset's later changes, one by one, on confirmation.
 * Only the affected template row changes; logged workouts are untouched.
 */
function RoutineUpdates({ preset, templates, exercises, onClose }: { preset: Preset; templates: Template[]; exercises: Exercise[]; onClose: () => void }) {
  const pending = pendingUpdates(preset, templates, exercises)
  const [overrides, setChoice] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const choiceFor = (u: RoutineUpdate) => (u.id in overrides ? overrides[u.id] : (matchExercise(preset.exercises.find((e) => e.key === u.with)!, exercises)?.id ?? ''))

  async function apply(u: RoutineUpdate, template: Template, rowId: string) {
    setBusy(true)
    const pe = preset.exercises.find((e) => e.key === u.with)!
    const id = choiceFor(u) || (await save('exercises', presetExerciseRecord(pe, exercises))).id
    await save('templates', applyUpdate(template, rowId, u, id))
    setBusy(false)
  }

  return (
    <Modal title={`Routine «${preset.routine}»`} onClose={onClose}>
      <div className="stack">
        {pending.length === 0 ? (
          <div className="small muted">La routine è già nelle tue schede e non ci sono aggiornamenti da applicare. Per ricominciare da capo, elimina prima le sue schede.</div>
        ) : (
          pending.map(({ u, template, rowId }) => {
            const pe = preset.exercises.find((e) => e.key === u.with)!
            return (
              <div key={u.id} className="card tight stack" style={{ gap: 8 }}>
                <div className="list-title">Aggiornamento: {u.title}</div>
                <div className="small muted">
                  Scheda «{template.name}»: {u.sets} serie × {u.reps}, RIR {u.rir.min}–{u.rir.max}, {u.notes.replace(/^RIR [^·]*· /, '')}. {pe.primary.join(' e ')}
                  {pe.secondary.length ? ` + ${pe.secondary.join(', ')}` : ''}. Nessun carico impostato. Gli allenamenti già registrati non cambiano.
                </div>
                <select className="input" aria-label={`Esercizio per ${pe.name}`} value={choiceFor(u)} onChange={(e) => setChoice({ ...overrides, [u.id]: e.target.value })}>
                  <option value="">Crea nuovo: {pe.name}</option>
                  {exercises.map((e) => (
                    <option key={e.id} value={e.id}>
                      Usa: {e.name}
                    </option>
                  ))}
                </select>
                <button className="btn primary block" disabled={busy} onClick={() => apply(u, template, rowId)}>
                  Applica
                </button>
              </div>
            )
          })
        )}
      </div>
    </Modal>
  )
}
