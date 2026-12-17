import { liveQuery } from 'dexie'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  db,
  LEGACY_USER,
  TABLES,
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

/* ---------- in-memory cache ----------
 * One live query per table, shared by every component and kept alive for the whole session:
 * pages read from memory instead of re-reading IndexedDB on every navigation.
 * Per-user views are memoized, so components get stable references until the data changes.
 */

type Rows = Record<TableName, Base[] | undefined>
const rows: Rows = { profile: undefined, exercises: undefined, bodyWeights: undefined, workouts: undefined, templates: undefined }
const dataSubs = new Set<Listener>()
let live = false

function startLive() {
  if (live) return
  live = true
  for (const t of TABLES) {
    liveQuery(() => db.table(t).toArray()).subscribe({
      next: (r: Base[]) => setRows(t, r),
      error: (e: unknown) => console.error(e),
    })
  }
}

function setRows(t: TableName, r: Base[]) {
  rows[t] = r
  dataSubs.forEach((f) => f())
}

/** Applies a local write to the cache right away (the live query confirms it shortly after). */
function patchRows(t: TableName, record: Base) {
  const cur = rows[t]
  if (!cur) return
  const i = cur.findIndex((r) => r.id === record.id)
  setRows(t, i < 0 ? [...cur, record] : cur.map((r, j) => (j === i ? record : r)))
}

/** Current cached rows of a table (tombstones included), or undefined until loaded. */
export function cachedRows<T extends Base>(t: TableName): T[] | undefined {
  startLive()
  return rows[t] as T[] | undefined
}

function subscribeData(f: Listener) {
  dataSubs.add(f)
  return () => dataSubs.delete(f)
}

function useRows<T extends Base>(t: TableName): T[] | undefined {
  startLive()
  return useSyncExternalStore(subscribeData, () => rows[t] as T[] | undefined)
}

/** Memoizes fn on (rows array, user): one entry is enough since all screens show the same user. */
function memo<T, R>(fn: (rows: T[], user: string) => R): (rows: T[], user: string) => R {
  let lastRows: T[] | undefined
  let lastUser = ''
  let last!: R
  return (r, user) => {
    if (r !== lastRows || user !== lastUser) {
      lastRows = r
      lastUser = user
      last = fn(r, user)
    }
    return last
  }
}

/* ---------- writes ---------- */

const inFlight = new Set<Promise<unknown>>()

/** Saves a record; owned records without a userId are assigned to the active user. */
export function save<T extends Base>(table: TableName, record: T): Promise<T> {
  const p = doSave(table, record)
  inFlight.add(p)
  void p.finally(() => inFlight.delete(p)).catch(() => {})
  return p
}

async function doSave<T extends Base>(table: TableName, record: T): Promise<T> {
  const r = { ...record, updatedAt: Date.now() } as T & Owned
  if (table !== 'profile' && !r.userId) {
    // New records go to the active user; pre-multi-user records stay with the original user
    // (matters when an editor flushes its last change right after switching user).
    const existing = (await db.table(table).get(r.id)) as Owned | undefined
    r.userId = existing ? (existing.userId ?? LEGACY_USER) : activeUser
  }
  await db.table(table).put(r)
  patchRows(table, r)
  notify()
  return r
}

/** Soft delete: kept as a tombstone so the deletion propagates to other devices. */
export async function remove(table: TableName, id: string): Promise<void> {
  await db.table(table).update(id, { deleted: 1, updatedAt: Date.now() })
  const r = await db.table(table).get(id)
  if (r) patchRows(table, r)
  notify()
}

/* ---------- autosave for editors ---------- */

const flushers = new Set<() => void>()

/** Writes every pending editor change and waits until all saves are stored. */
export async function flushAll(): Promise<void> {
  flushers.forEach((f) => f())
  await Promise.allSettled([...inFlight])
}

// The browser may suspend or kill a hidden page: don't keep edits waiting in a timer.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void flushAll()
})
window.addEventListener('pagehide', () => void flushAll())

/**
 * Debounced save of an editor's record: `schedule(next)` saves 500 ms after the last change;
 * pending changes are also written on unmount and when the app goes to background.
 */
export function useAutosave<T extends Base>(table: TableName): { schedule: (r: T) => void; flush: () => void; discard: () => void } {
  const [api] = useState(() => {
    let pending: T | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const flush = () => {
      clearTimeout(timer)
      if (pending) {
        void save(table, pending)
        pending = null
      }
    }
    const schedule = (r: T) => {
      pending = r
      clearTimeout(timer)
      timer = setTimeout(flush, 500)
    }
    const discard = () => {
      clearTimeout(timer)
      pending = null
    }
    return { schedule, flush, discard }
  })
  useEffect(() => {
    flushers.add(api.flush)
    return () => {
      flushers.delete(api.flush)
      api.flush()
    }
  }, [api])
  return api
}

const alive = <T extends Base>(rows: T[]) => rows.filter((r) => !r.deleted)
const mine = <T extends Owned>(rows: T[], user: string) => rows.filter((r) => !r.deleted && ownerOf(r) === user)

/* ---------- users ---------- */

export const USER_COLORS = 6

export function defaultProfile(id: string): Profile {
  return { id, name: '', effortScale: 'rpe', color: 0, updatedAt: 0 }
}

const usersOf = memo((all: Profile[]) => {
  const users = alive(all)
  // The original user exists implicitly until it gets a profile record (or its tombstone).
  if (!all.some((u) => u.id === LEGACY_USER)) users.unshift(defaultProfile(LEGACY_USER))
  return users
})

export function useUsers(): Profile[] | undefined {
  const all = useRows<Profile>('profile')
  return all && usersOf(all, '')
}

/** Profile of the active user (falls back to defaults if it has no record yet). */
export function useProfile(): Profile {
  const user = useActiveUser()
  const all = useRows<Profile>('profile')
  const p = all?.find((u) => u.id === user)
  return useMemo(() => p ?? defaultProfile(user), [p, user])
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

const byDateDesc = (a: { date: string; id: string }, b: { date: string; id: string }) =>
  a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1

const exercisesOf = memo((r: Exercise[], user: string) => mine(r, user).sort(byName))
// Includes deleted ones so old workouts still show the name.
const exerciseMapOf = memo((r: Exercise[], user: string) => new Map(r.filter((e) => ownerOf(e) === user).map((e) => [e.id, e])))
const workoutsOf = memo((r: Workout[], user: string) => mine(r, user).sort(byDateDesc))
const workoutByIdOf = memo((r: Workout[], user: string) => new Map(mine(r, user).map((w) => [w.id, w])))
const bodyWeightsOf = memo((r: BodyWeight[], user: string) => mine(r, user).sort((a, b) => -byDateDesc(a, b)))
const templatesOf = memo((r: Template[], user: string) => mine(r, user).sort(byName))
const templateByIdOf = memo((r: Template[], user: string) => new Map(mine(r, user).map((t) => [t.id, t])))

export function useExercises(): Exercise[] | undefined {
  const user = useActiveUser()
  const r = useRows<Exercise>('exercises')
  return r && exercisesOf(r, user)
}

const EMPTY_MAP = new Map<string, Exercise>()

export function useExerciseMap(): Map<string, Exercise> {
  const user = useActiveUser()
  const r = useRows<Exercise>('exercises')
  return r ? exerciseMapOf(r, user) : EMPTY_MAP
}

/** Active user's workouts, newest first. */
export function useWorkouts(): Workout[] | undefined {
  const user = useActiveUser()
  const r = useRows<Workout>('workouts')
  return r && workoutsOf(r, user)
}

/** Active user's body weights, oldest first. */
export function useBodyWeights(): BodyWeight[] | undefined {
  const user = useActiveUser()
  const r = useRows<BodyWeight>('bodyWeights')
  return r && bodyWeightsOf(r, user)
}

export function useTemplates(): Template[] | undefined {
  const user = useActiveUser()
  const r = useRows<Template>('templates')
  return r && templatesOf(r, user)
}

export function useWorkout(id: string | undefined): Workout | null | undefined {
  const user = useActiveUser()
  const r = useRows<Workout>('workouts')
  if (!r) return undefined
  return (id && workoutByIdOf(r, user).get(id)) || null
}

export function useTemplate(id: string | undefined): Template | null | undefined {
  const user = useActiveUser()
  const r = useRows<Template>('templates')
  if (!r) return undefined
  return (id && templateByIdOf(r, user).get(id)) || null
}

/** Body weight already recorded by the active user on a date, if any. */
export async function bodyWeightOn(date: string): Promise<BodyWeight | undefined> {
  return mine(await db.bodyWeights.where('date').equals(date).toArray(), activeUser)[0]
}

/** Distinct non-empty values, for the "pick existing or type new" fields. */
export function distinct(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'))
}
