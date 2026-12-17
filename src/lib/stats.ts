import type { BodyWeight, Exercise, SetEntry, Workout } from './db'
import { addDays, daysBetween, todayISO } from './util'

/** Epley estimate; only reliable up to ~12 reps, so higher-rep sets are ignored. */
export function estimate1RM(weight: number, reps: number): number | null {
  if (weight <= 0 || reps <= 0 || reps > 12) return null
  return reps === 1 ? weight : weight * (1 + reps / 30)
}

/** Body weight on a given day: latest entry on or before it, else the first one after. */
export function bodyWeightAt(bw: BodyWeight[], date: string): number | null {
  if (!bw.length) return null
  // binary search for the last entry on or before `date` (bw is sorted by date)
  let lo = 0
  let hi = bw.length - 1
  let best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (bw[mid].date <= date) {
      best = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return bw[best < 0 ? 0 : best].weight
}

export function isWorking(s: SetEntry): boolean {
  return !s.warmup && (s.reps ?? 0) > 0
}

/**
 * Load actually moved: entered kg (plates), plus the empty bar/machine weight recorded
 * with the workout, plus body weight for body-weight exercises.
 */
export function effectiveLoad(s: SetEntry, ex: Exercise | undefined, bw: number | null, base = 0): number {
  const w = (s.weight ?? 0) + base
  return ex?.bodyweight ? w + (bw ?? 0) : w
}

export interface ExerciseSession {
  date: string
  workoutId: string
  sets: number
  reps: number
  volume: number
  maxLoad: number
  best1RM: number | null
  avgReps: number
  avgLoad: number
  bodyWeight: number | null
}

export function exerciseSessions(
  exerciseId: string,
  workouts: Workout[],
  ex: Exercise | undefined,
  bw: BodyWeight[],
): ExerciseSession[] {
  const out: ExerciseSession[] = []
  for (const w of workouts) {
    const sets = w.exercises
      .filter((e) => e.exerciseId === exerciseId)
      .flatMap((e) => e.sets.filter(isWorking).map((s) => ({ s, base: e.baseWeight ?? 0 })))
    if (!sets.length) continue
    const b = bodyWeightAt(bw, w.date)
    let reps = 0
    let volume = 0
    let maxLoad = 0
    let best1RM: number | null = null
    let loadSum = 0
    for (const { s, base } of sets) {
      const load = effectiveLoad(s, ex, b, base)
      const r = s.reps ?? 0
      reps += r
      volume += r * load
      loadSum += load
      maxLoad = Math.max(maxLoad, load)
      const e = estimate1RM(load, r)
      if (e != null && (best1RM == null || e > best1RM)) best1RM = e
    }
    out.push({
      date: w.date,
      workoutId: w.id,
      sets: sets.length,
      reps,
      volume,
      maxLoad,
      best1RM,
      avgReps: reps / sets.length,
      avgLoad: loadSum / sets.length,
      bodyWeight: b,
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

export interface WorkoutSummary {
  sets: number
  reps: number
  volume: number
  exercises: number
}

export function workoutSummary(w: Workout, exMap: Map<string, Exercise>, bw: BodyWeight[]): WorkoutSummary {
  const b = bodyWeightAt(bw, w.date)
  let sets = 0
  let reps = 0
  let volume = 0
  for (const we of w.exercises) {
    const ex = exMap.get(we.exerciseId)
    for (const s of we.sets) {
      if (!isWorking(s)) continue
      sets++
      reps += s.reps ?? 0
      volume += (s.reps ?? 0) * effectiveLoad(s, ex, b, we.baseWeight)
    }
  }
  return { sets, reps, volume, exercises: w.exercises.length }
}

export type PRKind = 'load' | '1rm' | 'volume'
export interface PR {
  exerciseId: string
  kind: PRKind
  value: number
  date: string
  workoutId: string
}

/** Every time an exercise beat its own previous best (heaviest set, est. 1RM, session volume). */
export function prHistory(workouts: Workout[], exMap: Map<string, Exercise>, bw: BodyWeight[]): PR[] {
  const asc = [...workouts].sort((a, b) => a.date.localeCompare(b.date))
  const bests = new Map<string, Record<PRKind, number>>()
  const out: PR[] = []
  for (const w of asc) {
    const b = bodyWeightAt(bw, w.date)
    const perEx = new Map<string, Record<PRKind, number>>()
    for (const we of w.exercises) {
      const ex = exMap.get(we.exerciseId)
      const cur = perEx.get(we.exerciseId) ?? { load: 0, '1rm': 0, volume: 0 }
      for (const s of we.sets) {
        if (!isWorking(s)) continue
        const load = effectiveLoad(s, ex, b, we.baseWeight)
        cur.load = Math.max(cur.load, load)
        cur['1rm'] = Math.max(cur['1rm'], estimate1RM(load, s.reps ?? 0) ?? 0)
        cur.volume += (s.reps ?? 0) * load
      }
      perEx.set(we.exerciseId, cur)
    }
    for (const [exId, cur] of perEx) {
      const prev = bests.get(exId)
      for (const k of ['load', '1rm', 'volume'] as PRKind[]) {
        if (cur[k] > 0 && prev && cur[k] > prev[k]) {
          out.push({ exerciseId: exId, kind: k, value: cur[k], date: w.date, workoutId: w.id })
        }
      }
      bests.set(exId, {
        load: Math.max(prev?.load ?? 0, cur.load),
        '1rm': Math.max(prev?.['1rm'] ?? 0, cur['1rm']),
        volume: Math.max(prev?.volume ?? 0, cur.volume),
      })
    }
  }
  return out
}

export interface Period {
  from: string
  to: string
}

export type PeriodKey = '4w' | '3m' | '6m' | '1y' | 'all' | 'custom'

export function periodRange(key: PeriodKey, custom: Period, firstDate: string | null): Period {
  const to = todayISO()
  switch (key) {
    case '4w':
      return { from: addDays(to, -27), to }
    case '3m':
      return { from: addDays(to, -90), to }
    case '6m':
      return { from: addDays(to, -181), to }
    case '1y':
      return { from: addDays(to, -364), to }
    case 'all':
      return { from: firstDate ?? addDays(to, -27), to }
    case 'custom':
      return custom
  }
}

export function inPeriod(date: string, p: Period): boolean {
  return date >= p.from && date <= p.to
}

/** Trailing moving average over `days` calendar days. */
export function movingAverage(points: { date: string; value: number }[], days: number): (number | null)[] {
  return points.map((p, i) => {
    let sum = 0
    let n = 0
    for (let j = i; j >= 0 && daysBetween(points[j].date, p.date) < days; j--) {
      sum += points[j].value
      n++
    }
    return n ? sum / n : null
  })
}

/**
 * Consecutive 7-day windows ending on the period's last day, oldest first.
 * Leftover days (< 7) at the start of the period are left out, so every window is complete
 * (unlike Monday–Sunday weeks, whose current and first week are usually partial).
 */
export function windows7(p: Period): Period[] {
  const n = Math.max(1, Math.floor((daysBetween(p.from, p.to) + 1) / 7))
  const out: Period[] = []
  for (let i = n - 1; i >= 0; i--) {
    const to = addDays(p.to, -7 * i)
    const from = addDays(to, -6)
    // Period shorter than 7 days: a single window, clamped to the period.
    out.push({ from: from < p.from ? p.from : from, to })
  }
  return out
}

/** Index in windows7(p) of the window containing `date`, or -1. */
export function windowIndex(date: string, p: Period, count: number): number {
  const ago = daysBetween(date, p.to)
  if (ago < 0) return -1
  const i = count - 1 - Math.floor(ago / 7)
  return i >= 0 ? i : -1
}

/** Consecutive 7-day windows, counting back from today, each with at least one workout. */
export function streak7(workouts: Workout[]): number {
  const today = todayISO()
  const hit = new Set(workouts.map((w) => daysBetween(w.date, today)).filter((d) => d >= 0).map((d) => Math.floor(d / 7)))
  let n = 0
  while (hit.has(n)) n++
  return n
}
