import { db, type SetEntry, type Template, type Workout, type WorkoutExercise } from './db'
import { save } from './store'
import { todayISO, uid } from './util'

export function newSet(from?: Partial<SetEntry>): SetEntry {
  return {
    id: uid(),
    reps: from?.reps ?? null,
    weight: from?.weight ?? null,
    rpe: null,
    rir: null,
    warmup: false,
    failure: false,
    dropset: false,
    notes: '',
  }
}

export function newWorkoutExercise(exerciseId: string, sets = 1, baseWeight = 0): WorkoutExercise {
  return { id: uid(), exerciseId, superset: '', notes: '', baseWeight, sets: Array.from({ length: Math.max(1, sets) }, () => newSet()) }
}

/** Current empty weight of each exercise, to snapshot into new workouts. */
async function baseWeights(ids: string[]): Promise<Map<string, number>> {
  const exs = await db.exercises.bulkGet(ids)
  return new Map(exs.filter((e) => e != null).map((e) => [e!.id, e!.baseWeight ?? 0]))
}

function base(date: string): Workout {
  return { id: uid(), updatedAt: 0, date, name: '', templateId: null, notes: '', exercises: [] }
}

export async function createEmptyWorkout(date = todayISO()): Promise<string> {
  return (await save('workouts', base(date))).id
}

export async function createFromTemplate(t: Template, date = todayISO()): Promise<string> {
  const w = base(date)
  w.name = t.name
  w.templateId = t.id
  const bases = await baseWeights(t.exercises.map((e) => e.exerciseId))
  w.exercises = t.exercises.map((te) => ({ ...newWorkoutExercise(te.exerciseId, te.sets, bases.get(te.exerciseId)), superset: te.superset, notes: te.notes, target: te.reps, rirTarget: te.rir ?? null }))
  return (await save('workouts', w)).id
}

/** Copies a past workout (exercises, sets, kg, reps, flags) to a new date. */
export async function repeatWorkout(src: Workout, date = todayISO()): Promise<string> {
  const w = base(date)
  w.name = src.name
  w.templateId = src.templateId
  const bases = await baseWeights(src.exercises.map((e) => e.exerciseId))
  w.exercises = src.exercises.map((e) => ({
    ...e,
    id: uid(),
    // the kg entered are plates: use today's empty weight of the exercise
    baseWeight: bases.get(e.exerciseId) ?? e.baseWeight ?? 0,
    sets: e.sets.map((s) => ({ ...s, id: uid(), notes: '' })),
  }))
  return (await save('workouts', w)).id
}

export async function templateFromWorkout(w: Workout, name: string): Promise<string> {
  const t: Template = {
    id: uid(),
    updatedAt: 0,
    name,
    notes: '',
    exercises: w.exercises.map((e) => ({
      id: uid(),
      exerciseId: e.exerciseId,
      sets: e.sets.filter((s) => !s.warmup).length || e.sets.length,
      reps: '',
      superset: e.superset,
      notes: e.notes,
      rir: e.rirTarget ?? null,
    })),
  }
  return (await save('templates', t)).id
}

export const SUPERSET_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']
