import { useSyncExternalStore } from 'react'
import { db, LEGACY_USER, TABLES, type Base, type TableName } from './db'
import { diag } from './diag'
import { planRestore, type RestorePlan, type Tables } from './backup'
import { cachedRows, defaultProfile, onLocalChange } from './store'

/**
 * Sync through a private GitHub Gist: the whole dataset is one JSON file.
 * Every record has an `updatedAt`; merging keeps the newest version of each
 * record (deletions are tombstones), so phone and PC converge.
 */

const GIST_FILE = 'gym-app-data.json'
const GIST_DESC = 'Liftly – dati (non modificare a mano)'
const LS_TOKEN = 'gym.sync.token'
const LS_GIST = 'gym.sync.gistId'
const LS_LAST = 'gym.sync.last'

export type Dump = { version: 1; exportedAt: number; data: Record<TableName, Base[]> }

export type SyncState = {
  configured: boolean
  status: 'idle' | 'syncing' | 'ok' | 'error' | 'offline'
  lastSync: number | null
  error: string | null
}

let state: SyncState = {
  configured: !!localStorage.getItem(LS_TOKEN),
  status: 'idle',
  lastSync: Number(localStorage.getItem(LS_LAST)) || null,
  error: null,
}
const subs = new Set<() => void>()
function set(patch: Partial<SyncState>) {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => state,
  )
}

/** Reads all tables in one transaction, so a sync writing meanwhile can't leave the copy half updated. */
export async function exportDump(): Promise<Dump> {
  const data = {} as Record<TableName, Base[]>
  await db.transaction('r', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) data[t] = await db.table(t).toArray()
  })
  return { version: 1, exportedAt: Date.now(), data }
}

/**
 * Merges `incoming` into the local DB (newest record wins).
 * Returns true if the local DB holds anything newer than or missing from `incoming`.
 * Compares against the in-memory copy of the data, so an unchanged dataset costs no DB access;
 * records to write are re-checked inside the transaction.
 */
export async function mergeDump(incoming: Dump): Promise<boolean> {
  let localHasMore = false
  const plan: [TableName, Base[]][] = []
  for (const t of TABLES) {
    const remote = new Map((incoming.data[t] ?? []).map((r) => [r.id, r]))
    const local: Base[] = cachedRows(t) ?? (await db.table(t).toArray())
    const toPut: Base[] = []
    for (const l of local) {
      const r = remote.get(l.id)
      if (!r || l.updatedAt > r.updatedAt) localHasMore = true
      else if (r.updatedAt > l.updatedAt) toPut.push(r)
      remote.delete(l.id)
    }
    toPut.push(...remote.values())
    if (toPut.length) plan.push([t, toPut])
  }
  if (plan.length)
    await db.transaction('rw', plan.map(([t]) => db.table(t)), async () => {
      for (const [t, recs] of plan) {
        const cur: (Base | undefined)[] = await db.table(t).bulkGet(recs.map((r) => r.id))
        const put = recs.filter((r, i) => !cur[i] || r.updatedAt > cur[i]!.updatedAt)
        if (put.length) await db.table(t).bulkPut(put)
      }
    })
  return localHasMore
}

/**
 * Replaces the local data with a backup (see planRestore). All or nothing: on error nothing changes.
 * The new timestamps make the restored version win on the other synced devices too, as long as their
 * changes are already here: call syncFresh first.
 */
export async function restoreDump(backup: Tables): Promise<Pick<RestorePlan, 'restored' | 'removed'>> {
  return db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    const local = {} as Tables
    for (const t of TABLES) local[t] = await db.table(t).toArray()
    const { put, restored, removed } = planRestore(local, backup, Date.now(), defaultProfile(LEGACY_USER))
    for (const t of TABLES) if (put[t].length) await db.table(t).bulkPut(put[t])
    return { restored, removed }
  })
}

async function ghFetch(path: string, token: string, init: RequestInit = {}, etag?: string): Promise<Response> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(etag ? { 'If-None-Match': etag } : {}),
    },
    cache: 'no-store',
  })
  if (!res.ok && res.status !== 304) {
    if (res.status === 401) throw new Error('Token non valido o scaduto.')
    if (res.status === 403 || res.status === 404)
      throw new Error('Il token non ha il permesso "Gists" (lettura e scrittura).')
    throw new Error(`GitHub ha risposto ${res.status}.`)
  }
  return res
}

async function gh(path: string, token: string, init: RequestInit = {}): Promise<any> {
  return (await ghFetch(path, token, init)).json()
}

async function findOrCreateGist(token: string): Promise<string> {
  for (let page = 1; page <= 10; page++) {
    const list: any[] = await gh(`/gists?per_page=100&page=${page}`, token)
    const found = list.find((g) => g.files && g.files[GIST_FILE])
    if (found) return found.id
    if (list.length < 100) break
  }
  const created = await gh('/gists', token, {
    method: 'POST',
    body: JSON.stringify({
      description: GIST_DESC,
      public: false,
      files: { [GIST_FILE]: { content: JSON.stringify(await exportDump()) } },
    }),
  })
  return created.id
}

/**
 * What the gist held when this session last read or wrote it. While its ETag still matches,
 * GitHub answers 304 and the (possibly large) file is neither downloaded nor parsed again.
 */
type Known = { gistId: string; etag: string; stamps: Map<string, number> }
let known: Known | null = null
let conditional = true

const key = (t: TableName, id: string) => `${t}/${id}`

function stampsOf(d: Dump): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of TABLES) for (const r of d.data[t] ?? []) m.set(key(t, r.id), r.updatedAt)
  return m
}

/** Compares local data with the last known gist content. */
async function compareWith(stamps: Map<string, number>): Promise<{ localNewer: boolean; remoteNewer: boolean }> {
  let localNewer = false
  let remoteNewer = false
  let seen = 0
  for (const t of TABLES) {
    const local: Base[] = cachedRows(t) ?? (await db.table(t).toArray())
    for (const l of local) {
      const r = stamps.get(key(t, l.id))
      if (r === undefined || l.updatedAt > r) localNewer = true
      else if (r > l.updatedAt) remoteNewer = true
      if (r !== undefined) seen++
    }
  }
  if (seen < stamps.size) remoteNewer = true
  return { localNewer, remoteNewer }
}

type GistRead = { dump: Dump | null; etag: string | null } | 'unchanged'

async function readGist(token: string, gistId: string, etag?: string): Promise<GistRead> {
  let res: Response
  try {
    res = await ghFetch(`/gists/${gistId}`, token, {}, conditional ? etag : undefined)
  } catch (e) {
    // If the conditional request itself is refused (CORS), stop using it for this session.
    if (!(e instanceof TypeError) || !etag || !conditional) throw e
    conditional = false
    diag('richiesta condizionale rifiutata: disattivata')
    res = await ghFetch(`/gists/${gistId}`, token)
  }
  if (res.status === 304) return 'unchanged'
  const g = await res.json()
  const f = g.files?.[GIST_FILE]
  if (!f) return { dump: null, etag: null }
  let content: string = f.content
  if (f.truncated) content = await (await fetch(f.raw_url, { cache: 'no-store' })).text()
  try {
    return { dump: JSON.parse(content) as Dump, etag: res.headers.get('ETag') }
  } catch {
    return { dump: null, etag: null }
  }
}

let running: Promise<void> | null = null
let again = false

/** Resolves when no sync is running (used before reloading the app for an update). */
export async function syncIdle(): Promise<void> {
  while (running) await running.catch(() => {})
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = doSync().finally(() => {
    running = null
    if (again) {
      again = false
      void syncNow()
    }
  })
  return running
}

/**
 * Runs a sync that starts now (one already running may have read the gist too early).
 * False if it didn't complete: offline, GitHub error or too slow.
 */
export async function syncFresh(timeout = 15000): Promise<boolean> {
  const done = (async () => {
    await syncIdle()
    await syncNow()
    await syncIdle()
    return state.status === 'ok' && !!localStorage.getItem(LS_TOKEN)
  })()
  return Promise.race([done, new Promise<boolean>((r) => setTimeout(r, timeout, false))])
}

async function doSync() {
  const token = localStorage.getItem(LS_TOKEN)
  if (!token) return
  if (!navigator.onLine) {
    set({ status: 'offline' })
    return
  }
  set({ status: 'syncing', error: null })
  const t0 = performance.now()
  const steps: string[] = []
  try {
    let gistId = localStorage.getItem(LS_GIST)
    const prev = known && known.gistId === gistId ? known : null
    let read: GistRead | null = gistId ? await readGist(token, gistId, prev?.etag).catch(() => null) : null
    let localHasMore: boolean | null = null
    steps.push(read === 'unchanged' ? 'gist invariato (304)' : 'gist scaricato')
    if (read === 'unchanged' && prev) {
      const c = await compareWith(prev.stamps)
      if (c.remoteNewer) read = await readGist(token, gistId!) // local data lost something: merge it back
      else localHasMore = c.localNewer
    }
    if (!gistId || !read || (read !== 'unchanged' && !read.dump)) {
      gistId = await findOrCreateGist(token)
      localStorage.setItem(LS_GIST, gistId)
      read = await readGist(token, gistId)
    }
    if (localHasMore === null) {
      const r = read === 'unchanged' ? null : read
      localHasMore = r?.dump ? await mergeDump(r.dump) : true
      known = r?.dump && r.etag ? { gistId, etag: r.etag, stamps: stampsOf(r.dump) } : null
    }
    if (localHasMore) {
      steps.push('invio modifiche')
      const dump = await exportDump()
      const res = await ghFetch(`/gists/${gistId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(dump) } } }),
      })
      const etag = res.headers.get('ETag')
      known = etag ? { gistId, etag, stamps: stampsOf(dump) } : null
    }
    const now = Date.now()
    localStorage.setItem(LS_LAST, String(now))
    set({ status: 'ok', lastSync: now })
    diag(`sync ok in ${Math.round(performance.now() - t0)} ms: ${steps.join(', ')}`)
  } catch (e) {
    set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
    diag(`sync fallita in ${Math.round(performance.now() - t0)} ms: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export async function connect(token: string): Promise<void> {
  localStorage.setItem(LS_TOKEN, token.trim())
  localStorage.removeItem(LS_GIST)
  set({ configured: true })
  await syncNow()
  if (state.status === 'error') {
    const err = state.error
    disconnect()
    set({ status: 'error', error: err })
  }
}

export function disconnect() {
  known = null
  localStorage.removeItem(LS_TOKEN)
  localStorage.removeItem(LS_GIST)
  localStorage.removeItem(LS_LAST)
  set({ configured: false, status: 'idle', lastSync: null, error: null })
}

let timer: ReturnType<typeof setTimeout> | undefined
export function startAutoSync() {
  onLocalChange(() => {
    if (!state.configured) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      void syncNow()
    }, 2500)
  })
  document.addEventListener('visibilitychange', () => {
    // Visible: pick up changes made on the other device.
    // Hidden: flush pending local changes before the browser suspends the page.
    if (document.visibilityState === 'visible' || timer) {
      clearTimeout(timer)
      timer = undefined
      void syncNow()
    }
  })
  window.addEventListener('online', () => void syncNow())
  void syncNow()
}
