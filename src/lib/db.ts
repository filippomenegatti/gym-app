import Dexie, { type EntityTable } from 'dexie'

/** Every stored record carries these fields so devices can be merged record by record. */
export interface Base {
  id: string
  updatedAt: number
  deleted?: 0 | 1
}

export type EffortScale = 'rpe' | 'rir' | 'none'

/** One record per user (the table keeps its historical name "profile"). */
export interface Profile extends Base {
  name: string
  effortScale: EffortScale
  /** Avatar color index. */
  color?: number
}

/**
 * Records created before multi-user support have no userId:
 * they belong to the original user, whose profile id is "profile".
 */
export const LEGACY_USER = 'profile'

export interface Owned extends Base {
  userId?: string
}

export interface Exercise extends Owned {
  name: string
  muscleGroup: string
  equipment: string
  notes: string
  /** Body weight is added to the load (pull-ups, dips…). */
  bodyweight: boolean
  /** Empty bar / machine weight, added to the kg entered (which are then just the plates). */
  baseWeight?: number | null
  /**
   * Multi-joint: muscleGroup is the main primary group; otherPrimaryGroups are further primary
   * groups (a full set each, e.g. RDL: hamstrings + glutes); secondaryGroups count half a set each.
   * Only read when compound is true.
   */
  compound?: boolean
  otherPrimaryGroups?: string[]
  secondaryGroups?: string[]
}

export interface BodyWeight extends Owned {
  date: string // YYYY-MM-DD
  weight: number
}

export interface SetEntry {
  id: string
  reps: number | null
  weight: number | null
  rpe: number | null
  rir: number | null
  warmup: boolean
  failure: boolean
  dropset: boolean
  notes: string
  /**
   * Drop-set sequence: the starting set and its D segments share this value (the starting set's id).
   * Set when D is toggled in the editor; older records have none and count set by set.
   */
  chain?: string
}

/** Target effort range of a prescription (reps in reserve), e.g. 1–3. */
export interface RirRange {
  min: number
  max: number
}

export interface WorkoutExercise {
  id: string
  exerciseId: string
  /** Exercises with the same letter form a superset. Empty = none. */
  superset: string
  notes: string
  /** Target copied from the template, e.g. "8-10". */
  target?: string
  /** Planned exercise this one replaced for this workout only (temporary substitution). */
  substituteFor?: string
  /** Target RIR copied from the template; it never fills in the actual RIR of a set. */
  rirTarget?: RirRange | null
  /**
   * Exercise's empty weight when this workout was logged (snapshot), so changing it later
   * on the exercise doesn't silently rewrite history. Missing = 0.
   */
  baseWeight?: number
  sets: SetEntry[]
}

export interface Workout extends Owned {
  date: string // YYYY-MM-DD
  name: string
  templateId: string | null
  notes: string
  exercises: WorkoutExercise[]
}

export interface TemplateExercise {
  id: string
  exerciseId: string
  sets: number
  reps: string
  superset: string
  notes: string
  /** Optional target RIR range; missing = none (notes are never parsed into it). */
  rir?: RirRange | null
}

export interface Template extends Owned {
  name: string
  notes: string
  exercises: TemplateExercise[]
  /** Templates with the same routine name form a weekly routine (used for adherence). */
  routine?: string
  /** Optional session of the routine: shown as an extra, never as a missed session. */
  optional?: boolean
}

export const TABLES = ['profile', 'exercises', 'bodyWeights', 'workouts', 'templates'] as const
export type TableName = (typeof TABLES)[number]

export class GymDB extends Dexie {
  profile!: EntityTable<Profile, 'id'>
  exercises!: EntityTable<Exercise, 'id'>
  bodyWeights!: EntityTable<BodyWeight, 'id'>
  workouts!: EntityTable<Workout, 'id'>
  templates!: EntityTable<Template, 'id'>

  constructor() {
    super('gym-app')
    this.version(1).stores({
      profile: 'id',
      exercises: 'id, name',
      bodyWeights: 'id, date',
      workouts: 'id, date',
      templates: 'id, name',
    })
  }
}

export const db = new GymDB()

/**
 * Weight of one working set for each role of a muscle group ("fractional" set counting).
 * Weights are not normalized: one set of RDL counts fully for both hamstrings and glutes.
 */
export const SET_WEIGHTS = { primary: 1, secondary: 0.5 } as const

/** Weight of one set for the secondary groups. */
export const SECONDARY_SET_WEIGHT = SET_WEIGHTS.secondary

type RoleSource = Pick<Exercise, 'compound' | 'muscleGroup'> & Partial<Pick<Exercise, 'otherPrimaryGroups' | 'secondaryGroups'>>

/** Trimmed, without blanks and case-insensitive duplicates (first spelling wins), minus `exclude`. */
function cleanGroups(list: (string | undefined)[], exclude: string[] = []): string[] {
  const seen = new Set(exclude.map((g) => g.toLowerCase()))
  const out: string[] = []
  for (const raw of list) {
    const g = raw?.trim()
    if (!g || seen.has(g.toLowerCase())) continue
    seen.add(g.toLowerCase())
    out.push(g)
  }
  return out
}

/**
 * Muscle groups of an exercise by role. A group listed as both primary and secondary counts
 * as primary only; a group listed twice counts once. No primary group = unassigned exercise.
 */
export function muscleRoles(ex: RoleSource | undefined): { primary: string[]; secondary: string[] } {
  if (!ex) return { primary: [], secondary: [] }
  const primary = cleanGroups([ex.muscleGroup, ...(ex.compound ? (ex.otherPrimaryGroups ?? []) : [])])
  const secondary = ex.compound ? cleanGroups(ex.secondaryGroups ?? [], primary) : []
  return { primary, secondary }
}

/** Primary groups besides muscleGroup (only for multi-joint ones). */
export function otherPrimaryGroups(ex: RoleSource | undefined): string[] {
  return muscleRoles(ex).primary.slice(ex?.muscleGroup.trim() ? 1 : 0)
}

/** Secondary muscle groups of an exercise (only for multi-joint ones). */
export function secondaryGroups(ex: RoleSource | undefined): string[] {
  return muscleRoles(ex).secondary
}

/** Valid RIR range from two optional inputs: one value = exact target, swapped if reversed, 0–10. */
export function rirRange(min: number | null | undefined, max: number | null | undefined): RirRange | null {
  const clamp = (v: number) => Math.min(10, Math.max(0, Math.round(v)))
  const a = min == null ? null : clamp(min)
  const b = max == null ? null : clamp(max)
  if (a == null && b == null) return null
  const lo = a ?? b!
  const hi = b ?? a!
  return { min: Math.min(lo, hi), max: Math.max(lo, hi) }
}

export function fmtRir(r: RirRange | null | undefined): string {
  return !r ? '' : r.min === r.max ? `RIR ${r.min}` : `RIR ${r.min}–${r.max}`
}
