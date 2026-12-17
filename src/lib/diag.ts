import { useSyncExternalStore } from 'react'

/*
 * Local performance diagnostics. After each tap or page change, frames are watched for a few
 * seconds: a pause of half a second or more (the app "stuck") is recorded together with the
 * last events (page changes, sync, updates, restarts, errors). Nothing leaves the device:
 * the user can copy the report from Settings.
 */

export const APP_VERSION = __APP_VERSION__
export const BUILD_TIME = __BUILD_TIME__

const KEY = 'gym.diag'
const FREEZE_MS = 500
const WATCH_MS = 4000

type Event = { t: number; msg: string }
export type Freeze = { t: number; ms: number; route: string; before: Event[] }

const recent: Event[] = []
let freezes: Freeze[] = load()
const subs = new Set<() => void>()

function load(): Freeze[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]') as Freeze[]
  } catch {
    return []
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
function persist() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(freezes)), 1000)
  subs.forEach((f) => f())
}

/** Notes an event; kept in memory as context for a freeze. */
export function diag(msg: string) {
  recent.push({ t: Date.now(), msg })
  if (recent.length > 12) recent.shift()
}

function recordFreeze(ms: number) {
  freezes = [...freezes, { t: Date.now() - Math.round(ms), ms: Math.round(ms), route: location.hash || '#/', before: recent.slice(-8) }].slice(-20)
  persist()
}

export function clearDiag() {
  freezes = []
  persist()
}

export function useFreezes(): Freeze[] {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => freezes,
  )
}

/* ---------- frame watcher ---------- */

let watchUntil = 0
let last = 0
let running = false

function arm() {
  if (document.visibilityState !== 'visible') return
  watchUntil = performance.now() + WATCH_MS
  if (running) return
  running = true
  last = performance.now()
  requestAnimationFrame(tick)
}

function tick() {
  if (!running) return
  const now = performance.now()
  if (now - last >= FREEZE_MS) recordFreeze(now - last)
  last = now
  if (now < watchUntil) requestAnimationFrame(tick)
  else running = false
}

export function startDiagnostics() {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  diag(`avvio app (${nav?.type === 'reload' ? 'ricaricata' : nav?.type ?? '?'}, versione ${APP_VERSION})`)
  window.addEventListener('pointerdown', arm, { capture: true, passive: true })
  // time spent in a confirm() dialog is the user reading, not a freeze
  const confirmOrig = window.confirm.bind(window)
  window.confirm = (message?: string) => {
    try {
      return confirmOrig(message)
    } finally {
      last = performance.now()
    }
  }
  document.addEventListener('visibilitychange', () => {
    // frames stop while hidden: that is not a freeze
    running = false
    diag(document.visibilityState === 'visible' ? 'app tornata in primo piano' : 'app in background')
  })
  window.addEventListener('error', (e) => diag(`errore: ${e.message}`))
  window.addEventListener('unhandledrejection', (e) => diag(`errore: ${String(e.reason)}`))
}

let route = ''

/** Called by the router on every page change. */
export function diagRoute(to: string) {
  if (route) diag(`pagina ${route} → ${to}`)
  route = to
  arm()
}

/** Plain-text report to paste in a message. */
export function diagReport(): string {
  const fmt = (t: number) => new Date(t).toLocaleString('it-IT')
  const lines = [
    `Liftly ${APP_VERSION} (build ${fmt(Date.parse(BUILD_TIME))})`,
    navigator.userAgent,
    `schermo ${screen.width}×${screen.height} @${devicePixelRatio} · ${matchMedia('(display-mode: standalone)').matches ? 'app installata' : 'browser'}`,
    '',
  ]
  if (!freezes.length) lines.push('Nessun blocco registrato.')
  for (const f of [...freezes].reverse()) {
    lines.push(`■ ${fmt(f.t)} · bloccata ${f.ms} ms su ${f.route}`)
    for (const e of f.before) lines.push(`   ${e.t >= f.t ? '+' : ''}${((e.t - f.t) / 1000).toFixed(1)} s  ${e.msg}`)
  }
  return lines.join('\n')
}
