import type { Exercise, SetEntry, Template, WorkoutExercise } from './db'

/**
 * Pure edits of templates and workouts. Templates and workouts are independent copies:
 * changing a template never touches the workouts already logged from it.
 */

/** Swaps the exercise of a template row, keeping sets, target reps, RIR, superset and notes (rest included). */
export function replaceInTemplate(t: Template, rowId: string, exerciseId: string): Template {
  return { ...t, exercises: t.exercises.map((e) => (e.id === rowId ? { ...e, exerciseId } : e)) }
}

/** Moves a row from one template to the end of another, with its prescription unchanged. */
export function moveBetweenTemplates(from: Template, to: Template, rowId: string): { from: Template; to: Template } {
  const row = from.exercises.find((e) => e.id === rowId)
  if (!row || from.id === to.id) return { from, to }
  return {
    from: { ...from, exercises: from.exercises.filter((e) => e.id !== rowId) },
    to: { ...to, exercises: [...to.exercises, row] },
  }
}

/**
 * Substitutes the exercise of one workout entry only (the template is not touched): sets,
 * target reps, target RIR, notes and flags stay; kg are cleared, because a load doesn't
 * transfer between different exercises; the empty weight is the new exercise's.
 * `substituteFor` remembers the planned exercise (kept across repeated substitutions).
 */
export function substituteInWorkout(we: WorkoutExercise, ex: Exercise): WorkoutExercise {
  if (ex.id === we.exerciseId) return we
  const planned = we.substituteFor ?? we.exerciseId
  return {
    ...we,
    exerciseId: ex.id,
    substituteFor: planned === ex.id ? undefined : planned,
    baseWeight: ex.baseWeight ?? 0,
    sets: we.sets.map((s): SetEntry => ({ ...s, weight: null })),
  }
}
