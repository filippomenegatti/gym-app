import type { BodyWeight, Exercise, SetEntry, Workout } from './db'
import { addDays, daysBetween, todayISO, weekStart } from './util'

/** Epley estimate; only reliable up to ~12 reps, so higher-rep sets are ignored. */
export function estimate1RM(weight: number, reps: number): number | null {
  if (weight <= 0 || reps <= 0 || reps > 12) return null
  return reps === 1 ? weight : weight * (1 + reps / 30)
}

/** Body weight on a given day: latest entry on or before it, else the first one after. */
export function bodyWeightAt(bw: BodyWeight[], date: string): number | null {
  if (!bw.length) return null
  let best: BodyWeight | null = null
  for (const b of bw) {
    if (b.date <= date) best = b
    else break
  }
  return (best ?? bw[0]).weight
}

export function isWorking(s: SetEntry): boolean {
  return !s.warmup && (s.reps ?? 0) > 0
}

/** Load actually moved: entered kg, plus body weight for body-weight exercises. */
export function effectiveLoad(s: SetEntry, ex: Exercise | undefined, bw: number | null): number {
  const w = s.weight ?? 0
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
    const sets = w.exercises.filter((e) => e.exerciseId === exerciseId).flatMap((e) => e.sets.filter(isWorking))
    if (!sets.length) continue
    const b = bodyWeightAt(bw, w.date)
    let reps = 0
    let volume = 0
    let maxLoad = 0
    let best1RM: number | null = null
    let loadSum = 0
    for (const s of sets) {
      const load = effectiveLoad(s, ex, b)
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
      volume += (s.reps ?? 0) * effectiveLoad(s, ex, b)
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
        const load = effectiveLoad(s, ex, b)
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

/** Week-start dates (Mondays) covering the period. */
export function weeksIn(p: Period): string[] {
  const out: string[] = []
  for (let w = weekStart(p.from); w <= p.to; w = addDays(w, 7)) out.push(w)
  return out
}

/** Consecutive weeks (ending this week or last) with at least one workout. */
export function weekStreak(workouts: Workout[]): number {
  const weeks = new Set(workouts.map((w) => weekStart(w.date)))
  let cur = weekStart(todayISO())
  if (!weeks.has(cur)) cur = addDays(cur, -7)
  let n = 0
  while (weeks.has(cur)) {
    n++
    cur = addDays(cur, -7)
  }
  return n
}
