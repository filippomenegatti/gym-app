import { muscleRoles, SET_WEIGHTS, type BodyWeight, type Exercise, type SetEntry, type Template, type Workout } from './db'
import { addDays, daysBetween, todayISO, weekStart } from './util'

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
 * Working sets grouped into series: a drop-set sequence (sets sharing `chain`) is one series,
 * any other working set is a series of its own. Segments keep their own load and reps.
 */
export function workingSeries(sets: SetEntry[]): SetEntry[][] {
  const groups = new Map<string, SetEntry[]>()
  for (const s of sets) {
    if (!isWorking(s)) continue
    const k = s.chain ?? s.id
    const g = groups.get(k)
    if (g) g.push(s)
    else groups.set(k, [s])
  }
  return [...groups.values()]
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
    sets += workingSeries(we.sets).length
    for (const s of we.sets) {
      if (!isWorking(s)) continue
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

/** Unassigned exercises (no primary group) are grouped under this name. */
export const NO_GROUP = 'Senza gruppo'

/** Working sets of one exercise on one day: the unit muscle volume is built from. */
export interface SetBlock {
  date: string
  exerciseId: string
  sets: number
}

export interface MuscleVolume {
  name: string
  /** Working sets where the group is primary. */
  direct: number
  /** Raw working sets where the group is secondary (unweighted). */
  indirect: number
  /** direct × 1 + indirect × 0.5 (SET_WEIGHTS). */
  equivalent: number
  /** Distinct days with at least one direct set. */
  directDays: number
  /** Distinct days with indirect sets only. */
  indirectOnlyDays: number
  lastDirect: string | null
  /** Per exercise, sorted by contribution. */
  contributors: { exerciseId: string; direct: number; indirect: number }[]
}

/** Working-set blocks of a list of workouts (warm-ups and sets without reps left out). */
export function workoutBlocks(workouts: Workout[]): SetBlock[] {
  const out: SetBlock[] = []
  for (const w of workouts)
    for (const we of w.exercises) {
      const sets = workingSeries(we.sets).length
      if (sets) out.push({ date: w.date, exerciseId: we.exerciseId, sets })
    }
  return out
}

/**
 * Sets per muscle group. Each working set counts once in the physical total, but contributes
 * to every group of the exercise: SET_WEIGHTS.primary for each primary group, SET_WEIGHTS.secondary
 * for each secondary one. Groups of live exercises with no sets are listed at 0.
 */
export function muscleVolume(blocks: SetBlock[], exMap: Map<string, Exercise>, listAll = true): MuscleVolume[] {
  type Acc = { direct: number; indirect: number; dDays: Set<string>; iDays: Set<string>; last: string | null; by: Map<string, { direct: number; indirect: number }> }
  const acc = new Map<string, Acc>()
  const get = (g: string) => {
    let a = acc.get(g)
    if (!a) acc.set(g, (a = { direct: 0, indirect: 0, dDays: new Set(), iDays: new Set(), last: null, by: new Map() }))
    return a
  }
  for (const b of blocks) {
    const ex = exMap.get(b.exerciseId)
    const { primary, secondary } = muscleRoles(ex)
    for (const [groups, role] of [
      [primary.length ? primary : [NO_GROUP], 'direct'],
      [secondary, 'indirect'],
    ] as const)
      for (const g of groups) {
        const a = get(g)
        a[role] += b.sets
        ;(role === 'direct' ? a.dDays : a.iDays).add(b.date)
        if (role === 'direct' && (!a.last || b.date > a.last)) a.last = b.date
        const c = a.by.get(b.exerciseId) ?? { direct: 0, indirect: 0 }
        c[role] += b.sets
        a.by.set(b.exerciseId, c)
      }
  }
  if (listAll)
    for (const e of exMap.values()) {
      if (e.deleted) continue
      const { primary, secondary } = muscleRoles(e)
      for (const g of [...primary, ...secondary]) get(g)
    }
  return [...acc].map(([name, a]) => ({
    name,
    direct: a.direct,
    indirect: a.indirect,
    equivalent: a.direct * SET_WEIGHTS.primary + a.indirect * SET_WEIGHTS.secondary,
    directDays: a.dDays.size,
    indirectOnlyDays: [...a.iDays].filter((d) => !a.dDays.has(d)).length,
    lastDirect: a.last,
    contributors: [...a.by]
      .map(([exerciseId, c]) => ({ exerciseId, ...c }))
      .sort((x, y) => y.direct + y.indirect * SET_WEIGHTS.secondary - (x.direct + x.indirect * SET_WEIGHTS.secondary)),
  }))
}

/** Counted per series (a drop-set sequence is one series, see workingSeries). */
export interface EffortStats {
  /** Working series. */
  sets: number
  /** Series with at least one segment explicitly flagged as failure (never inferred from D). */
  failure: number
  /** Series with RIR or RPE entered on at least one segment (missing ≠ 0). */
  effortKnown: number
}

export function effortStats(workouts: Workout[]): EffortStats {
  const r: EffortStats = { sets: 0, failure: 0, effortKnown: 0 }
  for (const w of workouts)
    for (const we of w.exercises)
      for (const series of workingSeries(we.sets)) {
        r.sets++
        if (series.some((s) => s.failure)) r.failure++
        if (series.some((s) => s.rir != null || s.rpe != null)) r.effortKnown++
      }
  return r
}

/** Planned working sets of templates, as set blocks (no date). */
export function templateBlocks(templates: Template[]): SetBlock[] {
  return templates.flatMap((t) => t.exercises.filter((e) => e.sets > 0).map((e) => ({ date: t.id, exerciseId: e.exerciseId, sets: e.sets })))
}

export interface RoutineAdherence {
  routine: string
  mandatory: Template[]
  optional: Template[]
  /** First day a workout of the routine was logged. */
  start: string
  /** Complete Monday–Sunday weeks from the start, ending inside the period, oldest first. */
  blocks: { from: string; to: string; done: number; extra: number; doneSets: number }[]
  /** Week in progress (it ends after the period's last day), counted so far. */
  partial: { from: string; to: string; done: number; extra: number; doneSets: number } | null
  plannedSets: number
}

/** Workouts with at least one working set: an empty workout isn't a session. */
function hasWork(w: Workout): boolean {
  return w.exercises.some((e) => e.sets.some(isWorking))
}

/**
 * Adherence per routine over calendar weeks (Monday–Sunday, local time), from the week of the
 * routine's first logged session. The week containing the period's last day, if not over, is partial.
 * A block is complete when each mandatory template was done at least once (on any day: moving
 * a session doesn't matter); optional sessions are counted as extras, never as missing.
 */
export function routineAdherence(templates: Template[], workouts: Workout[], p: Period): RoutineAdherence[] {
  const byRoutine = new Map<string, Template[]>()
  for (const t of templates) {
    const r = t.routine?.trim()
    if (!r || t.deleted) continue
    byRoutine.set(r, [...(byRoutine.get(r) ?? []), t])
  }
  const out: RoutineAdherence[] = []
  for (const [routine, ts] of byRoutine) {
    const mandatory = ts.filter((t) => !t.optional)
    const optional = ts.filter((t) => t.optional)
    const ids = new Set(ts.map((t) => t.id))
    const mine = workouts.filter((w) => w.templateId && ids.has(w.templateId) && hasWork(w) && w.date <= p.to)
    if (!mine.length) continue
    const start = mine.reduce((a, w) => (w.date < a ? w.date : a), mine[0].date)
    const isMandatory = (w: Workout) => mandatory.some((t) => t.id === w.templateId)
    const count = (a: string, b: string) => {
      const inB = mine.filter((w) => w.date >= a && w.date <= b)
      const req = inB.filter(isMandatory)
      return {
        done: new Set(req.map((w) => w.templateId)).size,
        extra: inB.length - req.length,
        doneSets: workoutBlocks(req).reduce((m, x) => m + x.sets, 0),
      }
    }
    const blocks: RoutineAdherence['blocks'] = []
    let partial: RoutineAdherence['partial'] = null
    for (let f = weekStart(start); f <= p.to; f = addDays(f, 7)) {
      const to = addDays(f, 6)
      if (to < p.from) continue
      if (to <= p.to) blocks.push({ from: f, to, ...count(f, to) })
      else partial = { from: f, to, ...count(f, p.to) }
    }
    const plannedSets = mandatory.reduce((a, t) => a + t.exercises.reduce((m, e) => m + e.sets, 0), 0)
    out.push({ routine, mandatory, optional, start, blocks, partial, plannedSets })
  }
  return out.sort((a, b) => a.routine.localeCompare(b.routine, 'it'))
}

export interface PlanVsDone {
  name: string
  /** Equivalent sets done (all working sets of the week, any template or none). */
  done: number
  /** Equivalent sets planned by the routine's templates for one week. */
  planned: number
  volume: MuscleVolume
}

/**
 * Planned vs done per muscle group for one calendar week, with the same attribution rules
 * (muscleVolume) on both sides. Done includes every workout of the week; planned comes from
 * the given templates. No ratio is computed, so a zero target needs no special case.
 */
export function planVsDone(planTemplates: Template[], weekWorkouts: Workout[], exMap: Map<string, Exercise>): PlanVsDone[] {
  const planned = new Map(muscleVolume(templateBlocks(planTemplates), exMap, false).map((r) => [r.name, r.equivalent]))
  const done = muscleVolume(workoutBlocks(weekWorkouts), exMap)
  const names = new Set(done.map((r) => r.name))
  const empty = (name: string): MuscleVolume => ({ name, direct: 0, indirect: 0, equivalent: 0, directDays: 0, indirectOnlyDays: 0, lastDirect: null, contributors: [] })
  const rows = done.map((v) => ({ name: v.name, done: v.equivalent, planned: planned.get(v.name) ?? 0, volume: v }))
  for (const [name, eq] of planned) if (!names.has(name)) rows.push({ name, done: 0, planned: eq, volume: empty(name) })
  return rows.sort((a, b) => b.planned - a.planned || b.done - a.done || a.name.localeCompare(b.name, 'it'))
}

/** Monday–Sunday week (local dates) containing `date`. */
export function calendarWeek(date: string): Period {
  const from = weekStart(date)
  return { from, to: addDays(from, 6) }
}
