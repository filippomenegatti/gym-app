import { useLiveQuery } from 'dexie-react-hooks'
import {
  db,
  type Base,
  type BodyWeight,
  type Exercise,
  type Profile,
  type TableName,
  type Template,
  type Workout,
} from './db'
import { byName } from './util'

type Listener = () => void
const changeListeners = new Set<Listener>()

/** Called after every local write; the sync module subscribes to push changes. */
export function onLocalChange(fn: Listener): () => void {
  changeListeners.add(fn)
  return () => changeListeners.delete(fn)
}

export function notify() {
  changeListeners.forEach((fn) => fn())
}

export async function save<T extends Base>(table: TableName, record: T): Promise<T> {
  const r = { ...record, updatedAt: Date.now() }
  await db.table(table).put(r)
  notify()
  return r
}

/** Soft delete: kept as a tombstone so the deletion propagates to other devices. */
export async function remove(table: TableName, id: string): Promise<void> {
  await db.table(table).update(id, { deleted: 1, updatedAt: Date.now() })
  notify()
}

const alive = <T extends Base>(rows: T[]) => rows.filter((r) => !r.deleted)

export const DEFAULT_PROFILE: Profile = { id: 'profile', name: '', effortScale: 'rpe', updatedAt: 0 }

export function useProfile(): Profile {
  return useLiveQuery(() => db.profile.get('profile'), []) ?? DEFAULT_PROFILE
}

export function useExercises(): Exercise[] | undefined {
  return useLiveQuery(async () => alive(await db.exercises.toArray()).sort(byName), [])
}

export function useExerciseMap(): Map<string, Exercise> {
  const list = useLiveQuery(() => db.exercises.toArray(), []) ?? []
  // Includes deleted ones so old workouts still show the name.
  return new Map(list.map((e) => [e.id, e]))
}

export function useWorkouts(): Workout[] | undefined {
  return useLiveQuery(async () => alive(await db.workouts.orderBy('date').reverse().toArray()), [])
}

export function useBodyWeights(): BodyWeight[] | undefined {
  return useLiveQuery(async () => alive(await db.bodyWeights.orderBy('date').toArray()), [])
}

export function useTemplates(): Template[] | undefined {
  return useLiveQuery(async () => alive(await db.templates.toArray()).sort(byName), [])
}

export function useWorkout(id: string | undefined): Workout | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.workouts.get(id)) ?? null) : null), [id])
}

export function useTemplate(id: string | undefined): Template | null | undefined {
  return useLiveQuery(async () => (id ? ((await db.templates.get(id)) ?? null) : null), [id])
}

/** Distinct non-empty values, for the "pick existing or type new" fields. */
export function distinct(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'))
}
