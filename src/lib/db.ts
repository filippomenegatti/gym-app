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
  /** Multi-joint: muscleGroup is the primary group, secondaryGroups count half a set each. */
  compound?: boolean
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
}

export interface WorkoutExercise {
  id: string
  exerciseId: string
  /** Exercises with the same letter form a superset. Empty = none. */
  superset: string
  notes: string
  /** Target copied from the template, e.g. "8-10". */
  target?: string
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
}

export interface Template extends Owned {
  name: string
  notes: string
  exercises: TemplateExercise[]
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

/** Secondary muscle groups of an exercise (only for multi-joint ones). */
export function secondaryGroups(ex: Pick<Exercise, 'compound' | 'secondaryGroups' | 'muscleGroup'> | undefined): string[] {
  if (!ex?.compound) return []
  return [...new Set((ex.secondaryGroups ?? []).map((g) => g.trim()).filter((g) => g && g !== ex.muscleGroup.trim()))]
}

/** Weight of one set for the secondary groups ("fractional" set counting). */
export const SECONDARY_SET_WEIGHT = 0.5
