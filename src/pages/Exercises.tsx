import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ExerciseForm } from '../components/ExerciseForm'
import { IconChevron, IconPlus } from '../components/Icons'
import { Empty, TopBar } from '../components/ui'
import { otherPrimaryGroups, secondaryGroups, type Exercise } from '../lib/db'
import { useExercises, useWorkouts } from '../lib/store'
import { fmtShortYear } from '../lib/util'

export function ExercisesPage() {
  const exercises = useExercises()
  const workouts = useWorkouts() ?? []
  const [q, setQ] = useState('')
  const [form, setForm] = useState(false)

  const lastDone = new Map<string, string>()
  for (const w of workouts) for (const e of w.exercises) if (!lastDone.has(e.exerciseId)) lastDone.set(e.exerciseId, w.date)

  const needle = q.trim().toLowerCase()
  const list = (exercises ?? []).filter((e) => !needle || [e.name, e.muscleGroup, e.equipment, ...otherPrimaryGroups(e), ...secondaryGroups(e)].some((x) => x.toLowerCase().includes(needle)))
  const groups = new Map<string, Exercise[]>()
  for (const e of list) {
    const g = e.muscleGroup || 'Senza gruppo'
    groups.set(g, [...(groups.get(g) ?? []), e])
  }
  const sorted = [...groups].sort(([a], [b]) => (a === 'Senza gruppo' ? 1 : b === 'Senza gruppo' ? -1 : a.localeCompare(b, 'it')))

  return (
    <>
      <TopBar title="Esercizi" />
      <div className="stack">
        {exercises && exercises.length > 0 && <input className="input" placeholder="Cerca per nome, gruppo, attrezzo…" value={q} onChange={(e) => setQ(e.target.value)} />}
        {exercises && !exercises.length && (
          <Empty>
            Nessun esercizio.
            <br />
            Premi + per aggiungere i tuoi macchinari ed esercizi.
          </Empty>
        )}
        {sorted.map(([g, items]) => (
          <div key={g}>
            <div className="group-label">{g}</div>
            <div className="list">
              {items.map((e) => (
                <Link key={e.id} to={`/esercizi/${e.id}`} className="list-item">
                  <div className="grow">
                    <div className="list-title">{e.name}</div>
                    <div className="small muted">
                      {[otherPrimaryGroups(e).length ? `e ${otherPrimaryGroups(e).join(', ')}` : '', secondaryGroups(e).length ? `+ ${secondaryGroups(e).join(', ')}` : '', e.equipment, e.baseWeight ? `a vuoto ${String(e.baseWeight).replace('.', ',')} kg` : '', e.bodyweight && 'corpo libero', lastDone.has(e.id) ? `ultima volta ${fmtShortYear(lastDone.get(e.id)!)}` : 'mai fatto']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <IconChevron />
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      <button className="fab" aria-label="Nuovo esercizio" onClick={() => setForm(true)}>
        <IconPlus />
      </button>
      {form && <ExerciseForm onClose={() => setForm(false)} />}
    </>
  )
}
