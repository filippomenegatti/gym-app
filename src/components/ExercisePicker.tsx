import { useState } from 'react'
import { muscleRoles, secondaryGroups, type Exercise } from '../lib/db'
import { useExercises } from '../lib/store'
import { ExerciseForm } from './ExerciseForm'
import { IconPlus } from './Icons'
import { Modal } from './ui'

export function ExercisePicker({ onPick, onClose, title = 'Aggiungi esercizio' }: { onPick: (ex: Exercise) => void; onClose: () => void; title?: string }) {
  const all = useExercises()
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const needle = q.trim().toLowerCase()
  const list = (all ?? []).filter(
    (e) => !needle || e.name.toLowerCase().includes(needle) || [...muscleRoles(e).primary, ...secondaryGroups(e)].some((g) => g.toLowerCase().includes(needle)),
  )

  if (creating)
    return (
      <ExerciseForm
        initialName={q.trim()}
        onClose={() => setCreating(false)}
        onSaved={(ex) => {
          onPick(ex)
          onClose()
        }}
      />
    )

  return (
    <Modal title={title} onClose={onClose}>
      <div className="stack">
        <input className="input" placeholder="Cerca…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        <button className="btn primary block" onClick={() => setCreating(true)}>
          <IconPlus /> Nuovo esercizio{q.trim() ? `: "${q.trim()}"` : ''}
        </button>
        {list.length > 0 ? (
          <div className="list">
            {list.map((e) => (
              <button
                key={e.id}
                className="list-item"
                onClick={() => {
                  onPick(e)
                  onClose()
                }}
              >
                <div className="grow">
                  <div className="list-title">{e.name}</div>
                  <div className="small muted">{[[muscleRoles(e).primary.join(' e '), ...secondaryGroups(e)].filter(Boolean).join(' + '), e.equipment].filter(Boolean).join(' · ') || '—'}</div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          all && <div className="empty">{all.length ? 'Nessun risultato.' : 'Non hai ancora creato esercizi.'}</div>
        )}
      </div>
    </Modal>
  )
}
