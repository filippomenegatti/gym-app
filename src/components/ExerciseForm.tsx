import { useState } from 'react'
import { secondaryGroups, type Exercise, type Workout } from '../lib/db'
import { distinct, save, useExercises, useWorkouts } from '../lib/store'
import { fmtNum, uid } from '../lib/util'
import { IconClose, IconPlus } from './Icons'
import { NumInput } from './NumInput'
import { Modal } from './ui'

export function ExerciseForm({
  initial,
  initialName = '',
  onClose,
  onSaved,
}: {
  initial?: Exercise
  initialName?: string
  onClose: () => void
  onSaved?: (ex: Exercise) => void
}) {
  const all = useExercises() ?? []
  const [name, setName] = useState(initial?.name ?? initialName)
  const [muscleGroup, setMuscleGroup] = useState(initial?.muscleGroup ?? '')
  const [equipment, setEquipment] = useState(initial?.equipment ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [bodyweight, setBodyweight] = useState(initial?.bodyweight ?? false)
  const [compound, setCompound] = useState(initial?.compound ?? false)
  const [secondary, setSecondary] = useState<string[]>(initial ? secondaryGroups({ ...initial, compound: true }) : [])
  const [newSecondary, setNewSecondary] = useState('')
  const [baseWeight, setBaseWeight] = useState<number | null>(initial?.baseWeight ?? null)
  const [applyPast, setApplyPast] = useState(false)
  const workouts = useWorkouts() ?? []
  // Past workouts of this exercise logged with a different empty weight.
  const newBase = baseWeight ?? 0
  const stale: Workout[] = initial
    ? workouts.filter((w) => w.exercises.some((e) => e.exerciseId === initial.id && (e.baseWeight ?? 0) !== newBase))
    : []
  const groups = distinct(all.flatMap((e) => [e.muscleGroup, ...secondaryGroups(e)]))
  const equipments = distinct(all.map((e) => e.equipment))
  const duplicate = all.some((e) => e.id !== initial?.id && e.name.trim().toLowerCase() === name.trim().toLowerCase())

  function addSecondary() {
    const g = newSecondary.trim()
    if (g && g.toLowerCase() !== muscleGroup.trim().toLowerCase() && !secondary.some((x) => x.toLowerCase() === g.toLowerCase())) setSecondary([...secondary, g])
    setNewSecondary('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const ex = await save<Exercise>('exercises', {
      id: initial?.id ?? uid(),
      updatedAt: 0,
      name: name.trim(),
      muscleGroup: muscleGroup.trim(),
      equipment: equipment.trim(),
      notes: notes.trim(),
      bodyweight,
      compound,
      // a group typed but not confirmed with + is kept too
      secondaryGroups: compound ? secondaryGroups({ compound, muscleGroup, secondaryGroups: [...secondary, newSecondary] }) : [],
      baseWeight: baseWeight && baseWeight > 0 ? baseWeight : null,
    })
    if (applyPast)
      for (const w of stale)
        await save<Workout>('workouts', {
          ...w,
          exercises: w.exercises.map((e) => (e.exerciseId === ex.id ? { ...e, baseWeight: newBase } : e)),
        })
    onSaved?.(ex)
    onClose()
  }

  return (
    <Modal title={initial ? 'Modifica esercizio' : 'Nuovo esercizio'} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <label className="field">
          <span>Nome (macchinario o esercizio)</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="es. Leg press" required />
          {duplicate && <small className="muted">Esiste già un esercizio con questo nome.</small>}
        </label>
        <datalist id="dl-groups">
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <label className="check">
          <input type="checkbox" checked={compound} onChange={(e) => setCompound(e.target.checked)} />
          <span>
            Multiarticolare
            <br />
            <small className="muted">Allena un gruppo principale e uno o più secondari (es. pendulum squat: quadricipiti + glutei).</small>
          </span>
        </label>
        <label className="field">
          <span>{compound ? 'Gruppo principale (ogni serie conta 1)' : 'Gruppo muscolare'}</span>
          <input className="input" list="dl-groups" value={muscleGroup} onChange={(e) => setMuscleGroup(e.target.value)} placeholder="Scegli o scrivine uno nuovo" />
        </label>
        {compound && (
          <div className="field">
            <span>Gruppi secondari (ogni serie conta 0,5)</span>
            {secondary.length > 0 && (
              <div className="row wrap">
                {secondary.map((g) => (
                  <span key={g} className="chip removable">
                    {g}
                    <button type="button" aria-label={`Rimuovi ${g}`} onClick={() => setSecondary(secondary.filter((x) => x !== g))}>
                      <IconClose />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="row">
              <input
                className="input"
                list="dl-groups"
                value={newSecondary}
                onChange={(e) => setNewSecondary(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addSecondary()
                  }
                }}
                placeholder="Aggiungi un gruppo secondario"
              />
              <button type="button" className="btn" aria-label="Aggiungi gruppo secondario" onClick={addSecondary} disabled={!newSecondary.trim()}>
                <IconPlus />
              </button>
            </div>
          </div>
        )}
        <label className="field">
          <span>Attrezzo / tipo</span>
          <input className="input" list="dl-equip" value={equipment} onChange={(e) => setEquipment(e.target.value)} placeholder="Scegli o scrivine uno nuovo" />
          <datalist id="dl-equip">
            {equipments.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Peso a vuoto (kg)</span>
          <NumInput className="input" ariaLabel="Peso a vuoto in kg" value={baseWeight} placeholder="0" onChange={setBaseWeight} />
          <small className="muted">
            Bilanciere, multipower, slitta della leg press… Viene sommato ai kg delle serie: negli allenamenti inserisci solo i dischi.
          </small>
        </label>
        {stale.length > 0 && (
          <label className="check">
            <input type="checkbox" checked={applyPast} onChange={(e) => setApplyPast(e.target.checked)} />
            <span>
              Applica anche agli allenamenti già registrati ({stale.length})
              <br />
              <small className="muted">
                {applyPast
                  ? `In quelle serie i kg inseriti verranno considerati dischi + ${fmtNum(newBase)} kg.`
                  : 'Se non selezionato, lo storico resta com\'è e il nuovo valore vale dai prossimi allenamenti.'}
              </small>
            </span>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={bodyweight} onChange={(e) => setBodyweight(e.target.checked)} />
          <span>
            Esercizio a corpo libero
            <br />
            <small className="muted">Il peso corporeo viene sommato ai kg inseriti (zavorra; negativi per assistito).</small>
          </span>
        </label>
        <label className="field">
          <span>Note (regolazioni, sedile…)</span>
          <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button className="btn primary block" type="submit" disabled={!name.trim()}>
          Salva
        </button>
      </form>
    </Modal>
  )
}
