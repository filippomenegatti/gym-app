import { useState } from 'react'
import type { Exercise } from '../lib/db'
import { distinct, save, useExercises } from '../lib/store'
import { uid } from '../lib/util'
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
  const groups = distinct(all.map((e) => e.muscleGroup))
  const equipments = distinct(all.map((e) => e.equipment))
  const duplicate = all.some((e) => e.id !== initial?.id && e.name.trim().toLowerCase() === name.trim().toLowerCase())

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
        <label className="field">
          <span>Gruppo muscolare</span>
          <input className="input" list="dl-groups" value={muscleGroup} onChange={(e) => setMuscleGroup(e.target.value)} placeholder="Scegli o scrivine uno nuovo" />
          <datalist id="dl-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
        <label className="field">
          <span>Attrezzo / tipo</span>
          <input className="input" list="dl-equip" value={equipment} onChange={(e) => setEquipment(e.target.value)} placeholder="Scegli o scrivine uno nuovo" />
          <datalist id="dl-equip">
            {equipments.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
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
