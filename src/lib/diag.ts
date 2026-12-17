import { useSyncExternalStore } from 'react'

/*
 * Local performance diagnostics. After each tap or page change, frames are watched for a few
 * seconds: a pause of half a second or more (the app "stuck") is recorded together with the
 * events around it (page changes, sync, updates, restarts, errors, long frames, slow taps).
 * A heartbeat timer tells whether the code was blocked or free during the pause (a free main
 * thread with no frames means the browser is stuck drawing). Nothing leaves the device:
 * the user can copy the report from Settings.
 */

export const APP_VERSION = __APP_VERSION__
export const BUILD_TIME = __BUILD_TIME__

const KEY = 'gym.diag'
const FREEZE_MS = 500
const WATCH_MS = 4000
/** Events this long before a freeze are kept as its context. */
const CONTEXT_MS = 3000

type Event = { t: number; msg: string }
export type Freeze = {
  t: number
  ms: number
  route: string
  before: Event[]
  /** Longest stretch without heartbeat during the freeze, and heartbeats that ran. */
  beat?: { maxGap: number; n: number }
  mode?: 'app' | 'browser'
  heapMB?: number
}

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

/** The freeze just recorded: browser timing entries about it arrive a moment later. */
let open: { f: Freeze; until: number } | null = null

const byTime = (a: Event, b: Event) => a.t - b.t

/** Notes an event (at time t, default now); kept in memory as context for a freeze. */
export function diag(msg: string, t = Date.now()) {
  const e = { t: Math.round(t), msg }
  recent.push(e)
  recent.sort(byTime)
  if (recent.length > 30) recent.shift()
  // late browser timing entries are stamped with their start time: keep those inside the freeze
  if (open && Date.now() < open.until && e.t >= open.f.t - CONTEXT_MS && e.t <= open.f.t + open.f.ms + 500) {
    open.f.before = [...open.f.before, e].sort(byTime).slice(-24)
    freezes = [...freezes] // new reference for subscribers
    persist()
  }
}

function heapMB(): number | undefined {
  const m = (performance as { memory?: { usedJSHeapSize: number } }).memory
  return m ? Math.round(m.usedJSHeapSize / 1e6) : undefined
}

function recordFreeze(ms: number, start: number, end: number) {
  const t = Date.now() - Math.round(ms)
  const f: Freeze = {
    t,
    ms: Math.round(ms),
    route: location.hash || '#/',
    before: recent.filter((e) => e.t >= t - CONTEXT_MS).slice(-24),
    beat: beatsBetween(start, end),
    mode: matchMedia('(display-mode: standalone)').matches ? 'app' : 'browser',
    heapMB: heapMB(),
  }
  freezes = [...freezes, f].slice(-20)
  open = { f, until: Date.now() + 4000 }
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

/* ---------- heartbeat: is the code running? ---------- */

const beats: number[] = []
let beatTimer: ReturnType<typeof setInterval> | undefined

function startBeat() {
  if (beatTimer) return
  beatTimer = setInterval(() => {
    beats.push(performance.now())
    if (beats.length > 600) beats.splice(0, 200)
  }, 50)
}

function stopBeat() {
  clearInterval(beatTimer)
  beatTimer = undefined
}

function beatsBetween(start: number, end: number) {
  const inside = beats.filter((b) => b > start && b < end)
  let maxGap = 0
  let prev = start
  for (const b of [...inside, end]) {
    maxGap = Math.max(maxGap, b - prev)
    prev = b
  }
  return { maxGap: Math.round(maxGap), n: inside.length }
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
  startBeat()
  requestAnimationFrame(tick)
}

function tick() {
  if (!running) return
  const now = performance.now()
  if (now - last >= FREEZE_MS) recordFreeze(now - last, last, now)
  last = now
  if (now < watchUntil) requestAnimationFrame(tick)
  else {
    running = false
    stopBeat()
  }
}

/* ---------- browser timing entries (Chrome) ---------- */

const ms = (n: number) => Math.round(n)
const shortUrl = (u: string) => u.replace(/^.*\//, '')

type ScriptTiming = {
  invoker: string
  invokerType: string
  sourceURL: string
  sourceFunctionName: string
  sourceCharPosition: number
  duration: number
  forcedStyleAndLayoutDuration: number
}
type LoAF = PerformanceEntry & { renderStart: number; styleAndLayoutStart: number; blockingDuration: number; scripts: ScriptTiming[] }
type EventTiming = PerformanceEntry & { processingStart: number; processingEnd: number }

function observe(type: string, fn: (e: PerformanceEntry) => void, extra: Record<string, unknown> = {}) {
  if (!PerformanceObserver.supportedEntryTypes?.includes(type)) return
  try {
    new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, ...extra } as PerformanceObserverInit)
  } catch {
    // unsupported option: skip
  }
}

function watchBrowserTimings() {
  const at = (e: PerformanceEntry) => performance.timeOrigin + e.startTime
  // Long frames: how the time was split, and the scripts that took it.
  observe('long-animation-frame', (entry) => {
    const e = entry as LoAF
    if (e.duration < 150) return
    const end = e.startTime + e.duration
    const scriptTotal = e.scripts.reduce((a, s) => a + s.duration, 0)
    const parts = [`script ${ms(scriptTotal)}`]
    if (e.renderStart) parts.push(`rAF/osservatori ${ms((e.styleAndLayoutStart || end) - e.renderStart)}`)
    if (e.styleAndLayoutStart) parts.push(`stile/layout/disegno ${ms(end - e.styleAndLayoutStart)}`)
    const top = [...e.scripts]
      .sort((a, b) => b.duration - a.duration)
      .slice(0, 3)
      .map((s) => {
        const forced = s.forcedStyleAndLayoutDuration > 20 ? `, layout forzato ${ms(s.forcedStyleAndLayoutDuration)}` : ''
        return `${s.invoker || s.invokerType} → ${s.sourceFunctionName || '?'} (${shortUrl(s.sourceURL)}:${s.sourceCharPosition}) ${ms(s.duration)} ms${forced}`
      })
    diag(`frame lungo ${ms(e.duration)} ms: ${parts.join(', ')}${top.length ? ' · ' + top.join(' · ') : ''}`, at(e))
  })
  // Slow taps: waiting for the code, the code itself, then waiting for the screen to update.
  observe(
    'event',
    (entry) => {
      const e = entry as EventTiming
      if (e.name !== 'click' || e.duration < 300) return
      diag(`tocco lento ${ms(e.duration)} ms: attesa ${ms(e.processingStart - e.startTime)}, codice ${ms(e.processingEnd - e.processingStart)}, aggiornamento schermo ${ms(e.startTime + e.duration - e.processingEnd)}`, at(e))
    },
    { durationThreshold: 104 },
  )
}

export function startDiagnostics() {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  diag(`avvio app (${nav?.type === 'reload' ? 'ricaricata' : (nav?.type ?? '?')}, versione ${APP_VERSION})`)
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
    stopBeat()
    diag(document.visibilityState === 'visible' ? 'app tornata in primo piano' : 'app in background')
  })
  window.addEventListener('error', (e) => diag(`errore: ${e.message}`))
  window.addEventListener('unhandledrejection', (e) => diag(`errore: ${String(e.reason)}`))
  watchBrowserTimings()
}

let route = ''

/** Called by the router on every page change. */
export function diagRoute(to: string) {
  if (route) diag(`pagina ${route} → ${to}`)
  route = to
  arm()
}

/* ---------- report ---------- */

async function deviceInfo(): Promise<string[]> {
  const lines: string[] = []
  const uad = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<Record<string, string>> } }).userAgentData
  try {
    const v = await uad?.getHighEntropyValues(['model', 'platformVersion'])
    if (v) lines.push(`modello ${v.model || '?'} · sistema ${v.platform ?? ''} ${v.platformVersion ?? ''}`)
  } catch {
    // not available
  }
  const n = navigator as { deviceMemory?: number }
  lines.push(`RAM ${n.deviceMemory ?? '?'} GB · ${navigator.hardwareConcurrency ?? '?'} core`)
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      lines.push(`GPU ${gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)}`)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch {
    // no WebGL
  }
  return lines
}

function verdict(f: Freeze): string {
  if (!f.beat) return ''
  if (f.beat.maxGap < Math.min(400, f.ms * 0.5)) return ' · codice libero, schermo fermo (disegno bloccato)'
  return ` · codice bloccato ${f.beat.maxGap} ms`
}

/** Plain-text report to paste in a message. */
export async function diagReport(): Promise<string> {
  const fmt = (t: number) => new Date(t).toLocaleString('it-IT')
  const lines = [
    `Liftly ${APP_VERSION} (build ${fmt(Date.parse(BUILD_TIME))})`,
    navigator.userAgent,
    ...(await deviceInfo()),
    `schermo ${screen.width}×${screen.height} @${devicePixelRatio} · ${matchMedia('(display-mode: standalone)').matches ? 'app installata' : 'browser'}`,
    '',
  ]
  if (!freezes.length) lines.push('Nessun blocco registrato.')
  for (const f of [...freezes].reverse()) {
    const extra = [f.mode, f.heapMB != null ? `heap ${f.heapMB} MB` : ''].filter(Boolean).join(', ')
    lines.push(`■ ${fmt(f.t)} · bloccata ${f.ms} ms su ${f.route}${verdict(f)}${extra ? ` (${extra})` : ''}`)
    for (const e of f.before) lines.push(`   ${e.t >= f.t ? '+' : ''}${((e.t - f.t) / 1000).toFixed(1)} s  ${e.msg}`)
  }
  return lines.join('\n')
}
