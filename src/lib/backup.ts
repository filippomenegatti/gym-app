import { LEGACY_USER, TABLES, type Base, type TableName } from './db'

/** Pure logic of "restore a backup": the data goes back to what the file holds, instead of being merged. */

export type Tables = Record<TableName, Base[]>

/**
 * A restore removes whatever the file doesn't contain, so a damaged or partial file must not pass:
 * every table has to be there, every record needs its id and timestamp, and workouts and templates
 * need the lists the pages rely on.
 */
export function isCompleteBackup(data: unknown): data is Tables {
  if (!data || typeof data !== 'object') return false
  return TABLES.every((t) => {
    const rows = (data as Partial<Record<TableName, unknown>>)[t]
    return Array.isArray(rows) && rows.every((r) => !!r && typeof r === 'object' && typeof r.id === 'string' && r.id !== '' && Number.isFinite(r.updatedAt) && (r.deleted || hasLists(t, r)))
  })
}

function hasLists(t: TableName, r: { exercises?: unknown }): boolean {
  if (t !== 'workouts' && t !== 'templates') return true
  return Array.isArray(r.exercises) && r.exercises.every((e) => !!e && typeof e === 'object' && (t === 'templates' || Array.isArray(e.sets)))
}

/** Content of a record regardless of key order and of when it was saved. */
function content(r: Base): string {
  return JSON.stringify(
    Object.entries(r)
      .filter(([k, v]) => k !== 'updatedAt' && v !== undefined && !(k === 'deleted' && !v))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}

export interface RestorePlan {
  /** Records to write, per table. */
  put: Tables
  /** Records brought back to their backup version. */
  restored: number
  /** Records created after the backup, now deleted. */
  removed: number
}

/**
 * What to write to go back to `backup`. Changed records get a new `updatedAt`: with the one in the
 * file, the newer versions (or deletions) would win again at the first sync.
 * `implicitUser` is the default profile of the original user, who exists without a record until
 * edited or deleted: a backup without that record means "still the default".
 */
export function planRestore(local: Tables, backup: Tables, now: number, implicitUser: Base): RestorePlan {
  const plan: RestorePlan = { put: { profile: [], exercises: [], bodyWeights: [], workouts: [], templates: [] }, restored: 0, removed: 0 }
  for (const t of TABLES) {
    const current = new Map(local[t].map((r) => [r.id, r]))
    const wanted = new Map(backup[t].map((r) => [r.id, r]))
    if (t === 'profile' && current.has(LEGACY_USER) && !wanted.has(LEGACY_USER)) wanted.set(LEGACY_USER, implicitUser)
    const stamp = (r?: Base) => Math.max(now, (r?.updatedAt ?? 0) + 1)
    for (const r of wanted.values()) {
      const c = current.get(r.id)
      if (c && ((c.deleted && r.deleted) || content(c) === content(r))) continue
      plan.put[t].push({ ...r, updatedAt: stamp(c) })
      if (!r.deleted) plan.restored++
      else if (c) plan.removed++
    }
    for (const c of current.values()) {
      if (c.deleted || wanted.has(c.id)) continue
      plan.put[t].push({ ...c, deleted: 1, updatedAt: stamp(c) })
      plan.removed++
    }
  }
  return plan
}
