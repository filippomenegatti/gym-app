import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { substituteInWorkout } from '../lib/edit'
import { ExercisePicker } from '../components/ExercisePicker'
import { IconDown, IconMore, IconNote, IconPlus, IconTrash, IconUp } from '../components/Icons'
import { NumInput } from '../components/NumInput'
import { Empty, Modal, TopBar } from '../components/ui'
import { fmtRir, type EffortScale, type Exercise, type SetEntry, type Workout, type WorkoutExercise } from '../lib/db'
import { workoutSummary } from '../lib/stats'
import { remove, useAutosave, useBodyWeights, useExerciseMap, useProfile, useWorkout, useWorkouts } from '../lib/store'
import { newSet, newWorkoutExercise, repeatWorkout, SUPERSET_LETTERS, templateFromWorkout } from '../lib/workouts'
import { fmtDate, fmtNum, todayISO } from '../lib/util'

const NO_WORKOUTS: Workout[] = []

export function WorkoutEditorPage() {
  const { id } = useParams()
  const stored = useWorkout(id)
  if (stored === undefined) return null
  if (stored === null || stored.deleted)
    return (
      <>
        <TopBar title="Allenamento" back="/allenamenti" />
        <Empty>Allenamento non trovato.</Empty>
      </>
    )
  return <Editor key={stored.id} initial={stored} />
}

function Editor({ initial }: { initial: Workout }) {
  const nav = useNavigate()
  const profile = useProfile()
  const exMap = useExerciseMap()
  const allWorkouts = useWorkouts() ?? NO_WORKOUTS
  const bw = useBodyWeights() ?? []
  const [w, setW] = useState<Workout>(initial)
  const [picker, setPicker] = useState(false)
  // entry whose exercise is being substituted for this workout only
  const [substituting, setSubstituting] = useState<string | null>(null)
  const [menu, setMenu] = useState(false)
  const [showNotes, setShowNotes] = useState(!!initial.notes)

  // Debounced autosave; flushed on unmount and when the app goes to background.
  const { schedule, flush, discard } = useAutosave<Workout>('workouts')
  const update = (fn: (w: Workout) => Workout) => {
    setW((prev) => {
      const next = fn(prev)
      schedule(next)
      return next
    })
  }

  const updateEx = (exId: string, fn: (e: WorkoutExercise) => WorkoutExercise) =>
    update((w) => ({ ...w, exercises: w.exercises.map((e) => (e.id === exId ? fn(e) : e)) }))

  /** Most recent previous sets for each exercise, used as placeholders. */
  const previous = useMemo(() => {
    const m = new Map<string, { date: string; sets: SetEntry[] }>()
    const older = allWorkouts.filter((o) => o.id !== w.id && o.date <= w.date) // already sorted newest first
    for (const o of older)
      for (const e of o.exercises)
        if (!m.has(e.exerciseId) && e.sets.some((s) => s.reps != null || s.weight != null)) m.set(e.exerciseId, { date: o.date, sets: e.sets })
    return m
  }, [allWorkouts, w.id, w.date])

  const summary = workoutSummary(w, exMap, bw)

  return (
    <>
      <TopBar
        title={w.name || 'Allenamento'}
        back="/allenamenti"
        actions={
          <button className="icon-btn" aria-label="Opzioni allenamento" onClick={() => setMenu(true)}>
            <IconMore />
          </button>
        }
      />
      <div className="stack">
        <div className="card tight stack" style={{ gap: 8 }}>
          <div className="row">
            <input className="input" type="date" aria-label="Data" value={w.date} onChange={(e) => e.target.value && update((w) => ({ ...w, date: e.target.value }))} style={{ maxWidth: 170 }} />
            <input className="input" placeholder="Nome (opzionale)" aria-label="Nome allenamento" value={w.name} onChange={(e) => update((w) => ({ ...w, name: e.target.value }))} />
            <button className={`icon-btn${showNotes ? ' on' : ''}`} aria-label="Note" onClick={() => setShowNotes(!showNotes)}>
              <IconNote />
            </button>
          </div>
          {showNotes && <textarea className="input" placeholder="Note sull'allenamento" value={w.notes} onChange={(e) => update((w) => ({ ...w, notes: e.target.value }))} />}
          <div className="small muted">
            {summary.exercises} esercizi · {summary.sets} serie allenanti · {summary.reps} ripetizioni
          </div>
        </div>

        {w.exercises.map((we, i) => (
          <ExerciseBlock
            key={we.id}
            we={we}
            ex={exMap.get(we.exerciseId)}
            index={i}
            count={w.exercises.length}
            effort={profile.effortScale}
            prev={previous.get(we.exerciseId)}
            onChange={(fn) => updateEx(we.id, fn)}
            plannedName={we.substituteFor ? (exMap.get(we.substituteFor)?.name ?? 'esercizio eliminato') : undefined}
            onSubstitute={() => setSubstituting(we.id)}
            onMove={(dir) =>
              update((w) => {
                const arr = [...w.exercises]
                const j = i + dir
                if (j < 0 || j >= arr.length) return w
                ;[arr[i], arr[j]] = [arr[j], arr[i]]
                return { ...w, exercises: arr }
              })
            }
            onRemove={() => {
              if (confirm('Rimuovere questo esercizio dall\'allenamento?')) update((w) => ({ ...w, exercises: w.exercises.filter((e) => e.id !== we.id) }))
            }}
          />
        ))}

        <button className="btn primary block" onClick={() => setPicker(true)}>
          <IconPlus /> Esercizio
        </button>
      </div>

      {substituting && (
        <ExercisePicker
          title="Sostituisci solo oggi con"
          onClose={() => setSubstituting(null)}
          onPick={(ex) => {
            updateEx(substituting, (e) => substituteInWorkout(e, ex))
            setSubstituting(null)
          }}
        />
      )}
      {picker && (
        <ExercisePicker
          onClose={() => setPicker(false)}
          onPick={(ex) => {
            const prev = previous.get(ex.id)
            const n = prev ? prev.sets.filter((s) => !s.warmup).length || 1 : 1
            update((w) => ({ ...w, exercises: [...w.exercises, newWorkoutExercise(ex.id, n, ex.baseWeight ?? 0)] }))
          }}
        />
      )}

      {menu && (
        <WorkoutMenu
          w={w}
          onClose={() => setMenu(false)}
          onDelete={async () => {
            discard()
            await remove('workouts', w.id)
            nav('/allenamenti', { replace: true })
          }}
          onRepeat={async () => {
            flush()
            const id = await repeatWorkout(w, todayISO())
            setMenu(false)
            nav(`/allenamenti/${id}`)
          }}
          onTemplate={async (name) => {
            const id = await templateFromWorkout(w, name)
            setMenu(false)
            nav(`/schede/${id}`)
          }}
        />
      )}
    </>
  )
}

function WorkoutMenu({
  w,
  onClose,
  onDelete,
  onRepeat,
  onTemplate,
}: {
  w: Workout
  onClose: () => void
  onDelete: () => void
  onRepeat: () => void
  onTemplate: (name: string) => void
}) {
  const [name, setName] = useState(w.name || '')
  const [asTemplate, setAsTemplate] = useState(false)
  return (
    <Modal title="Opzioni" onClose={onClose}>
      <div className="stack">
        {asTemplate ? (
          <>
            <label className="field">
              <span>Nome della scheda</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <button className="btn primary block" disabled={!name.trim()} onClick={() => onTemplate(name.trim())}>
              Crea scheda
            </button>
          </>
        ) : (
          <>
            <button className="btn block" onClick={onRepeat}>
              Ripeti oggi ({fmtDate(todayISO())})
            </button>
            <button className="btn block" onClick={() => setAsTemplate(true)} disabled={!w.exercises.length}>
              Salva come scheda
            </button>
            <button
              className="btn danger block"
              onClick={() => {
                if (confirm('Eliminare questo allenamento?')) onDelete()
              }}
            >
              Elimina allenamento
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}

function ExerciseBlock({
  we,
  ex,
  index,
  count,
  effort,
  prev,
  onChange,
  onMove,
  onRemove,
  onSubstitute,
  plannedName,
}: {
  we: WorkoutExercise
  ex: Exercise | undefined
  index: number
  count: number
  effort: EffortScale
  prev: { date: string; sets: SetEntry[] } | undefined
  onChange: (fn: (e: WorkoutExercise) => WorkoutExercise) => void
  onMove: (dir: -1 | 1) => void
  onRemove: () => void
  onSubstitute: () => void
  /** Name of the planned exercise when this one substitutes it. */
  plannedName?: string
}) {
  const [opts, setOpts] = useState(false)
  const [openNote, setOpenNote] = useState<string | null>(null)
  const setSet = (id: string, patch: Partial<SetEntry>) =>
    onChange((e) => ({ ...e, sets: e.sets.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  const prevWorking = prev?.sets ?? []
  // a drop-set segment continues the series above it: no number of its own
  const isSegment = (s: SetEntry) => !!s.chain && s.chain !== s.id
  let n = 0
  const labels = we.sets.map((s) => (s.warmup ? 'R' : isSegment(s) ? '↳' : String(++n)))
  const series = we.sets.filter((s) => !s.warmup && !isSegment(s)).length

  /**
   * D on a set links it to the series above (shared chain = id of the starting set), so the
   * sequence counts as one series. Without a valid set above, D is only a flag, as before.
   */
  const toggleDrop = (i: number) =>
    onChange((e) => {
      const sets = [...e.sets]
      const s = sets[i]
      if (s.dropset) {
        sets[i] = { ...s, dropset: false, chain: undefined }
        const head = s.chain
        if (head && head !== s.id && !sets.some((x) => x.chain === head && x.id !== head)) sets[sets.findIndex((x) => x.id === head)] = { ...sets.find((x) => x.id === head)!, chain: undefined }
      } else {
        const above = sets[i - 1]
        if (above && !above.warmup) {
          const head = above.chain ?? above.id
          sets[i - 1] = { ...above, chain: head }
          // if this set was itself starting a sequence, its segments move to the new one
          for (let j = 0; j < sets.length; j++) if (s.chain && sets[j].chain === s.chain) sets[j] = { ...sets[j], chain: head }
          sets[i] = { ...s, dropset: true, chain: head }
        } else sets[i] = { ...s, dropset: true }
      }
      return { ...e, sets }
    })

  const fillFromPrev = () =>
    onChange((e) => ({
      ...e,
      sets: e.sets.map((s, i) => {
        const p = prevWorking[i]
        return p ? { ...s, reps: s.reps ?? p.reps, weight: s.weight ?? p.weight, warmup: s.warmup || p.warmup } : s
      }),
    }))

  return (
    <div>
      {we.superset && <div className="superset-label">Superserie {we.superset}</div>}
      <div className={`ex-block${we.superset ? ' in-superset' : ''}`}>
        <div className="row">
          <div className="grow" style={{ flex: 1, minWidth: 0 }}>
            <Link to={`/esercizi/${we.exerciseId}`} className="list-title" style={{ color: 'inherit', display: 'block' }}>
              {ex?.name ?? 'Esercizio eliminato'}
            </Link>
            {plannedName && <div className="small muted">Al posto di {plannedName} (solo in questo allenamento)</div>}
            {!!we.baseWeight && (
              <div className="small muted">
                Peso a vuoto {fmtNum(we.baseWeight)} kg: inserisci solo i dischi
              </div>
            )}
            {!we.target && we.rirTarget && <div className="small muted">Obiettivo: {fmtRir(we.rirTarget)}</div>}
            {we.target && (
              <div className="small muted">
                Obiettivo: {series} × {we.target}
                {we.rirTarget && ` · ${fmtRir(we.rirTarget)}`}
              </div>
            )}
            {prev && (
              <div className="small muted">
                Ultima volta ({fmtDate(prev.date)}):{' '}
                {prev.sets
                  .filter((s) => !s.warmup)
                  .map((s) => `${fmtNum(s.weight)}×${s.reps ?? '–'}`)
                  .join(', ')}
              </div>
            )}
          </div>
          <button className="icon-btn" aria-label="Opzioni esercizio" onClick={() => setOpts(!opts)}>
            <IconMore />
          </button>
        </div>

        {opts && (
          <div className="stack" style={{ gap: 8, marginTop: 8 }}>
            <div className="row wrap">
              <label className="field" style={{ flex: '1 1 140px' }}>
                <span>Superserie</span>
                <select className="input" value={we.superset} onChange={(e) => onChange((x) => ({ ...x, superset: e.target.value }))}>
                  <option value="">Nessuna</option>
                  {SUPERSET_LETTERS.map((l) => (
                    <option key={l} value={l}>
                      Superserie {l}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row" style={{ alignSelf: 'flex-end' }}>
                <button className="icon-btn" aria-label="Sposta su" disabled={index === 0} onClick={() => onMove(-1)}>
                  <IconUp />
                </button>
                <button className="icon-btn" aria-label="Sposta giù" disabled={index === count - 1} onClick={() => onMove(1)}>
                  <IconDown />
                </button>
                <button className="icon-btn" aria-label="Rimuovi esercizio" onClick={onRemove} style={{ color: 'var(--danger)' }}>
                  <IconTrash />
                </button>
              </div>
            </div>
            <textarea className="input" placeholder="Note sull'esercizio" value={we.notes} onChange={(e) => onChange((x) => ({ ...x, notes: e.target.value }))} />
            <button className="btn sm" onClick={onSubstitute}>
              Sostituisci esercizio (solo in questo allenamento)
            </button>
            <div className="small muted">Serie, ripetizioni obiettivo, RIR e note restano; i kg vanno reinseriti. La scheda non cambia.</div>
            {prev && (
              <button className="btn sm" onClick={fillFromPrev}>
                Compila i campi vuoti con l'ultima volta
              </button>
            )}
          </div>
        )}
        {!opts && we.notes && <div className="small muted" style={{ marginTop: 4 }}>📝 {we.notes}</div>}

        <div className="sets">
          <div className={`set-row head${effort === 'none' ? ' no-effort' : ''}`}>
            <span>#</span>
            <span>{we.baseWeight ? 'Dischi' : 'kg'}{ex?.bodyweight ? ' +corpo' : ''}</span>
            <span>Rip.</span>
            {effort !== 'none' && <span>{effort === 'rpe' ? 'RPE' : 'RIR'}</span>}
            <span>Tipo</span>
          </div>
          {we.sets.map((s, i) => {
            const p = prevWorking[i]
            const label = labels[i]
            return (
              <div key={s.id}>
                <div className={`set-row${effort === 'none' ? ' no-effort' : ''}`}>
                  <button
                    className={`num${s.warmup ? ' warm' : ''}`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                    aria-label="Note e opzioni serie"
                    onClick={() => setOpenNote(openNote === s.id ? null : s.id)}
                  >
                    {label}
                    {s.notes && '*'}
                  </button>
                  <NumInput ariaLabel={`Kg serie ${i + 1}`} value={s.weight} placeholder={p?.weight != null ? fmtNum(p.weight) : 'kg'} onChange={(v) => setSet(s.id, { weight: v })} />
                  <NumInput ariaLabel={`Ripetizioni serie ${i + 1}`} integer value={s.reps} placeholder={p?.reps != null ? String(p.reps) : 'rip'} onChange={(v) => setSet(s.id, { reps: v })} />
                  {effort === 'rpe' && <NumInput ariaLabel={`RPE serie ${i + 1}`} value={s.rpe} placeholder="–" onChange={(v) => setSet(s.id, { rpe: v == null ? null : Math.min(10, Math.max(0, v)) })} />}
                  {effort === 'rir' && <NumInput ariaLabel={`RIR serie ${i + 1}`} integer value={s.rir} placeholder="–" onChange={(v) => setSet(s.id, { rir: v == null ? null : Math.max(0, v) })} />}
                  <div className="flags">
                    <button className={`flag w${s.warmup ? ' on' : ''}`} aria-pressed={s.warmup} title="Riscaldamento" onClick={() => setSet(s.id, { warmup: !s.warmup })}>
                      R
                    </button>
                    <button className={`flag f${s.failure ? ' on' : ''}`} aria-pressed={s.failure} title="Cedimento" onClick={() => setSet(s.id, { failure: !s.failure })}>
                      C
                    </button>
                    <button className={`flag d${s.dropset ? ' on' : ''}`} aria-pressed={s.dropset} title="Drop set" onClick={() => toggleDrop(i)}>
                      D
                    </button>
                  </div>
                </div>
                {(s.warmup || s.failure || s.dropset) && (
                  <div className="set-tags">
                    {s.warmup && <span className="set-tag w">Riscaldamento</span>}
                    {s.failure && <span className="set-tag f">Cedimento</span>}
                    {s.dropset && <span className="set-tag d">{isSegment(s) ? 'Drop set · stessa serie' : 'Drop set'}</span>}
                  </div>
                )}
                {openNote === s.id && (
                  <div className="set-note row" style={{ marginTop: 6 }}>
                    <input placeholder="Nota sulla serie" value={s.notes} onChange={(e) => setSet(s.id, { notes: e.target.value })} autoFocus />
                    <button
                      className="icon-btn"
                      aria-label="Elimina serie"
                      style={{ color: 'var(--danger)' }}
                      onClick={() => {
                        onChange((e) => ({ ...e, sets: e.sets.filter((x) => x.id !== s.id) }))
                        setOpenNote(null)
                      }}
                    >
                      <IconTrash />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className="flag-legend">
          <span><b className="flag-key w">R</b> Riscaldamento</span>
          <span><b className="flag-key f">C</b> Cedimento</span>
          <span><b className="flag-key d">D</b> Drop set</span>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button
            className="btn sm"
            onClick={() =>
              onChange((e) => {
                const last = e.sets[e.sets.length - 1]
                return { ...e, sets: [...e.sets, newSet(last ? { reps: last.reps, weight: last.weight } : undefined)] }
              })
            }
          >
            <IconPlus /> Serie
          </button>
          <span className="small muted">Tocca il numero della serie per note o eliminarla</span>
        </div>
      </div>
    </div>
  )
}
