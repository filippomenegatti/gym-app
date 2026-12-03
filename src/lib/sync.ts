import { useSyncExternalStore } from 'react'
import { db, TABLES, type Base, type TableName } from './db'
import { onLocalChange } from './store'

/**
 * Sync through a private GitHub Gist: the whole dataset is one JSON file.
 * Every record has an `updatedAt`; merging keeps the newest version of each
 * record (deletions are tombstones), so phone and PC converge.
 */

const GIST_FILE = 'gym-app-data.json'
const GIST_DESC = 'Gym App – dati (non modificare a mano)'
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

export async function exportDump(): Promise<Dump> {
  const data = {} as Record<TableName, Base[]>
  for (const t of TABLES) data[t] = await db.table(t).toArray()
  return { version: 1, exportedAt: Date.now(), data }
}

/**
 * Merges `incoming` into the local DB (newest record wins).
 * Returns true if the local DB holds anything newer than or missing from `incoming`.
 */
export async function mergeDump(incoming: Dump): Promise<boolean> {
  let localHasMore = false
  await db.transaction('rw', TABLES.map((t) => db.table(t)), async () => {
    for (const t of TABLES) {
      const remote = new Map((incoming.data[t] ?? []).map((r) => [r.id, r]))
      const local: Base[] = await db.table(t).toArray()
      const toPut: Base[] = []
      for (const l of local) {
        const r = remote.get(l.id)
        if (!r || l.updatedAt > r.updatedAt) localHasMore = true
        else if (r.updatedAt > l.updatedAt) toPut.push(r)
        remote.delete(l.id)
      }
      toPut.push(...remote.values())
      if (toPut.length) await db.table(t).bulkPut(toPut)
    }
  })
  return localHasMore
}

async function gh(path: string, token: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
  })
  if (!res.ok) {
    if (res.status === 401) throw new Error('Token non valido o scaduto.')
    if (res.status === 403 || res.status === 404)
      throw new Error('Il token non ha il permesso "Gists" (lettura e scrittura).')
    throw new Error(`GitHub ha risposto ${res.status}.`)
  }
  return res.json()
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

async function readGist(token: string, gistId: string): Promise<Dump | null> {
  const g = await gh(`/gists/${gistId}`, token)
  const f = g.files?.[GIST_FILE]
  if (!f) return null
  let content: string = f.content
  if (f.truncated) content = await (await fetch(f.raw_url, { cache: 'no-store' })).text()
  try {
    return JSON.parse(content) as Dump
  } catch {
    return null
  }
}

let running: Promise<void> | null = null
let again = false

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

async function doSync() {
  const token = localStorage.getItem(LS_TOKEN)
  if (!token) return
  if (!navigator.onLine) {
    set({ status: 'offline' })
    return
  }
  set({ status: 'syncing', error: null })
  try {
    let gistId = localStorage.getItem(LS_GIST)
    let remote = gistId ? await readGist(token, gistId).catch(() => null) : null
    if (!gistId || !remote) {
      gistId = await findOrCreateGist(token)
      localStorage.setItem(LS_GIST, gistId)
      remote = await readGist(token, gistId)
    }
    const localHasMore = remote ? await mergeDump(remote) : true
    if (localHasMore) {
      await gh(`/gists/${gistId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ files: { [GIST_FILE]: { content: JSON.stringify(await exportDump()) } } }),
      })
    }
    const now = Date.now()
    localStorage.setItem(LS_LAST, String(now))
    set({ status: 'ok', lastSync: now })
  } catch (e) {
    set({ status: 'error', error: e instanceof Error ? e.message : String(e) })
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
