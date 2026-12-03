import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import {
  db,
  LEGACY_USER,
  type Base,
  type BodyWeight,
  type Exercise,
  type Owned,
  type Profile,
  type TableName,
  type Template,
  type Workout,
} from './db'
import { byName, uid } from './util'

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

/* ---------- active user (per device, not synced) ---------- */

const LS_USER = 'gym.activeUser'
let activeUser = localStorage.getItem(LS_USER) || LEGACY_USER
const userSubs = new Set<Listener>()

export function getActiveUser(): string {
  return activeUser
}

export function setActiveUser(id: string) {
  activeUser = id
  localStorage.setItem(LS_USER, id)
  userSubs.forEach((f) => f())
}

export function useActiveUser(): string {
  return useSyncExternalStore(
    (f) => {
      userSubs.add(f)
      return () => userSubs.delete(f)
    },
    () => activeUser,
  )
}

const ownerOf = (r: Owned) => r.userId ?? LEGACY_USER

/* ---------- writes ---------- */

/** Saves a record; owned records without a userId are assigned to the active user. */
export async function save<T extends Base>(table: TableName, record: T): Promise<T> {
  const r = { ...record, updatedAt: Date.now() } as T & Owned
  if (table !== 'profile' && !r.userId) {
    // New records go to the active user; pre-multi-user records stay with the original user
    // (matters when an editor flushes its last change right after switching user).
    const existing = (await db.table(table).get(r.id)) as Owned | undefined
    r.userId = existing ? (existing.userId ?? LEGACY_USER) : activeUser
  }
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
const mine = <T extends Owned>(rows: T[], user: string) => rows.filter((r) => !r.deleted && ownerOf(r) === user)

/* ---------- users ---------- */

export const USER_COLORS = 6

export function defaultProfile(id: string): Profile {
  return { id, name: '', effortScale: 'rpe', color: 0, updatedAt: 0 }
}

export function useUsers(): Profile[] | undefined {
  return useLiveQuery(async () => {
    const users = alive(await db.profile.toArray())
    // The original user exists implicitly until it gets a profile record.
    if (!users.some((u) => u.id === LEGACY_USER)) {
      const legacyDeleted = await db.profile.get(LEGACY_USER)
      if (!legacyDeleted?.deleted) users.unshift(defaultProfile(LEGACY_USER))
    }
    return users
  }, [])
}

/** Profile of the active user (falls back to defaults if it has no record yet). */
export function useProfile(): Profile {
  const user = useActiveUser()
  return useLiveQuery(() => db.profile.get(user), [user]) ?? defaultProfile(user)
}

export async function createUser(name: string): Promise<string> {
  const count = await db.profile.count()
  const p = await save<Profile>('profile', { ...defaultProfile(uid()), name, color: count % USER_COLORS })
  return p.id
}

/** Deletes a user and every record they own (as tombstones, so it syncs). */
export async function deleteUser(id: string): Promise<void> {
  const now = Date.now()
  await db.transaction('rw', [db.profile, db.exercises, db.bodyWeights, db.workouts, db.templates], async () => {
    for (const t of [db.exercises, db.bodyWeights, db.workouts, db.templates] as const) {
      const rows: Owned[] = await t.toArray()
      const ids = rows.filter((r) => !r.deleted && ownerOf(r) === id).map((r) => r.id)
      for (const rid of ids) await t.update(rid, { deleted: 1, updatedAt: now })
    }
    const existing = await db.profile.get(id)
    await db.profile.put({ ...(existing ?? defaultProfile(id)), deleted: 1, updatedAt: now })
  })
  notify()
}

/* ---------- per-user data hooks ---------- */

export function useExercises(): Exercise[] | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => mine(await db.exercises.toArray(), user).sort(byName), [user])
}

export function useExerciseMap(): Map<string, Exercise> {
  const user = useActiveUser()
  const list = useLiveQuery(async () => (await db.exercises.toArray()).filter((e) => ownerOf(e) === user), [user]) ?? []
  // Includes deleted ones so old workouts still show the name.
  return new Map(list.map((e) => [e.id, e]))
}

export function useWorkouts(): Workout[] | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => mine(await db.workouts.orderBy('date').reverse().toArray(), user), [user])
}

export function useBodyWeights(): BodyWeight[] | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => mine(await db.bodyWeights.orderBy('date').toArray(), user), [user])
}

export function useTemplates(): Template[] | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => mine(await db.templates.toArray(), user).sort(byName), [user])
}

export function useWorkout(id: string | undefined): Workout | null | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => {
    const w = id ? await db.workouts.get(id) : undefined
    return w && ownerOf(w) === user ? w : null
  }, [id, user])
}

export function useTemplate(id: string | undefined): Template | null | undefined {
  const user = useActiveUser()
  return useLiveQuery(async () => {
    const t = id ? await db.templates.get(id) : undefined
    return t && ownerOf(t) === user ? t : null
  }, [id, user])
}

/** Body weight already recorded by the active user on a date, if any. */
export async function bodyWeightOn(date: string): Promise<BodyWeight | undefined> {
  return mine(await db.bodyWeights.where('date').equals(date).toArray(), activeUser)[0]
}

/** Distinct non-empty values, for the "pick existing or type new" fields. */
export function distinct(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'))
}
