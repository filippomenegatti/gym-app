import Dexie, { type EntityTable } from 'dexie'

/** Every stored record carries these fields so devices can be merged record by record. */
export interface Base {
  id: string
  updatedAt: number
  deleted?: 0 | 1
}

export type EffortScale = 'rpe' | 'rir' | 'none'

export interface Profile extends Base {
  name: string
  effortScale: EffortScale
}

export interface Exercise extends Base {
  name: string
  muscleGroup: string
  equipment: string
  notes: string
  /** Body weight is added to the load (pull-ups, dips…). */
  bodyweight: boolean
}

export interface BodyWeight extends Base {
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
  sets: SetEntry[]
}

export interface Workout extends Base {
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

export interface Template extends Base {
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
