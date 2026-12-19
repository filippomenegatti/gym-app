import type { Exercise, RirRange, Template } from './db'
import { muscleRoles } from './db'
import { uid } from './util'

/**
 * Proposed routines, added on request (never automatically) as ordinary, editable templates.
 * Exercises are matched to the user's catalog by name or synonym; missing ones are created.
 * Muscle associations are heuristics, not physiological measurements.
 */
export interface PresetExercise {
  key: string
  name: string
  /** Primary groups (first = main group). */
  primary: string[]
  secondary: string[]
  equipment: string
  /** Multi-joint vs isolation: only drives the effort/rest guidance in the notes. */
  kind: 'multi' | 'iso'
  synonyms: string[]
}

export interface PresetSession {
  name: string
  optional?: boolean
  notes: string
  items: { key: string; sets: number; reps: string; rir?: RirRange; notes?: string }[]
}

export interface Preset {
  id: string
  routine: string
  title: string
  description: string
  exercises: PresetExercise[]
  sessions: PresetSession[]
  /** Changes to apply, on request, to a routine added before them (the routine is never rewritten silently). */
  updates?: RoutineUpdate[]
}

export interface RoutineUpdate {
  id: string
  title: string
  /** Session whose name starts with this (accents/case ignored), e.g. "Giovedì". */
  session: string
  /** Preset exercise key to replace (matched on the user's exercise name/synonyms) and the new one. */
  replace: string
  with: string
  sets: number
  reps: string
  rir: RirRange
  notes: string
}

const GUIDE: Record<PresetExercise['kind'], string> = {
  multi: 'RIR 1–3 · recupero 2–4 min',
  iso: 'RIR 0–2 · recupero 1,5–2 min',
}

const PROGRESSION =
  'Serie allenanti, riscaldamento escluso. Multiarticolari RIR 1–3 (cedimento solo occasionale), isolamento RIR 0–2. ' +
  'Progressione doppia: aumenta il carico quando arrivi al limite alto delle ripetizioni in tutte le serie, con tecnica e RIR coerenti. ' +
  'Proposta iniziale: rivaluta dopo 4–6 settimane.'

export const PRESETS: Preset[] = [
  {
    id: 'lower-upper-full',
    routine: 'Lower / Upper / Full',
    title: 'Lower / Upper / Full + accessori',
    description: 'Martedì, giovedì e sabato obbligatori (57 serie); domenica accessori facoltativa (12 serie). Priorità a gambe e glutei.',
    exercises: [
      { key: 'rdl-bb', name: 'RDL bilanciere', primary: ['Femorali', 'Glutei'], secondary: ['Erettori spinali'], equipment: 'Bilanciere', kind: 'multi', synonyms: ['stacco rumeno', 'stacco rumeno bilanciere', 'romanian deadlift', 'rdl'] },
      { key: 'rdl-db', name: 'RDL manubri', primary: ['Femorali', 'Glutei'], secondary: ['Erettori spinali'], equipment: 'Manubri', kind: 'multi', synonyms: ['stacco rumeno manubri', 'rdl con manubri'] },
      { key: 'pendulum', name: 'Pendulum squat', primary: ['Quadricipiti'], secondary: ['Glutei'], equipment: 'Macchina', kind: 'multi', synonyms: ['pendulum'] },
      { key: 'leg-press', name: 'Leg press 45°', primary: ['Quadricipiti'], secondary: ['Glutei'], equipment: 'Macchina', kind: 'multi', synonyms: ['leg press', 'leg press 45', 'pressa', 'pressa 45'] },
      { key: 'leg-curl', name: 'Leg curl seduto', primary: ['Femorali'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['leg curl', 'seated leg curl'] },
      { key: 'leg-ext', name: 'Leg extension', primary: ['Quadricipiti'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['leg extensions'] },
      { key: 'hip-thrust', name: 'Hip thrust', primary: ['Glutei'], secondary: [], equipment: '', kind: 'multi', synonyms: ['hip thrust bilanciere', 'hip thrust macchina'] },
      { key: 'calf', name: 'Calf raise disteso', primary: ['Polpacci'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['calf raise', 'calf alla pressa', 'calf leg press', 'polpacci'] },
      { key: 'incline-smith', name: 'Panca inclinata multipower', primary: ['Petto'], secondary: ['Tricipiti', 'Deltoidi anteriori'], equipment: 'Multipower', kind: 'multi', synonyms: ['panca inclinata', 'panca inclinata smith', 'incline press'] },
      {
        key: 'incline-db',
        name: 'Spinte manubri panca inclinata',
        primary: ['Petto'],
        secondary: ['Tricipiti', 'Deltoidi anteriori'],
        equipment: 'Manubri',
        kind: 'multi',
        synonyms: ['spinte con manubri su panca inclinata', 'spinte manubri inclinata', 'panca inclinata manubri', 'distensioni manubri panca inclinata', 'incline dumbbell press'],
      },
      { key: 'lat-conv', name: 'Lat machine convergente', primary: ['Dorso'], secondary: ['Bicipiti'], equipment: 'Macchina', kind: 'multi', synonyms: ['convergent lat machine', 'lat machine', 'lat pulldown'] },
      { key: 'pulley', name: 'Pulley stretto', primary: ['Dorso'], secondary: ['Bicipiti'], equipment: 'Cavi', kind: 'multi', synonyms: ['pulley', 'pulley basso', 'seated row'] },
      { key: 'chest-press', name: 'Chest press', primary: ['Petto'], secondary: ['Tricipiti', 'Deltoidi anteriori'], equipment: 'Macchina', kind: 'multi', synonyms: ['panatta chest press', 'chest press panatta'] },
      { key: 'lateral', name: 'Alzate laterali', primary: ['Deltoidi laterali'], secondary: [], equipment: '', kind: 'iso', synonyms: ['alzate laterali manubri', 'alzate laterali cavi', 'lateral raise'] },
      { key: 'biceps-machine', name: 'Bicipiti Panatta', primary: ['Bicipiti'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['curl macchina', 'bicipiti macchina'] },
      { key: 'triceps-cable', name: 'Tricipiti ai cavi', primary: ['Tricipiti'], secondary: [], equipment: 'Cavi', kind: 'iso', synonyms: ['pushdown', 'tricipiti cavi', 'push down'] },
      { key: 'fly-standing', name: 'Standing multi flight petto', primary: ['Petto'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['multi flight', 'standing multi flight', 'croci in piedi'] },
      { key: 'row-smith', name: 'Rematore multipower', primary: ['Dorso'], secondary: ['Bicipiti', 'Deltoidi posteriori'], equipment: 'Multipower', kind: 'multi', synonyms: ['rematore', 'rematore smith'] },
      { key: 'shoulder-press', name: 'Shoulder press', primary: ['Deltoidi anteriori'], secondary: ['Tricipiti', 'Deltoidi laterali'], equipment: 'Macchina', kind: 'multi', synonyms: ['lento avanti', 'military press', 'shoulder press macchina'] },
      { key: 'reverse-fly', name: 'Reverse fly', primary: ['Deltoidi posteriori'], secondary: [], equipment: 'Macchina', kind: 'iso', synonyms: ['reverse pec deck', 'croci inverse', 'alzate posteriori'] },
      { key: 'curl', name: 'Curl bicipiti', primary: ['Bicipiti'], secondary: [], equipment: '', kind: 'iso', synonyms: ['curl', 'curl manubri', 'curl bilanciere'] },
      { key: 'tibialis', name: 'Tibiale anteriore', primary: ['Tibiali'], secondary: [], equipment: '', kind: 'iso', synonyms: ['tibialis raise', 'tibiali'] },
    ],
    updates: [
      {
        id: 'incline-db-2026-12',
        title: 'Giovedì: spinte con manubri su panca inclinata al posto della panca inclinata al multipower',
        session: 'Giovedì',
        replace: 'incline-smith',
        with: 'incline-db',
        sets: 3,
        reps: '6-10',
        rir: { min: 1, max: 2 },
        notes: 'RIR 1–2 · recupero 2–3 min',
      },
    ],
    sessions: [
      {
        name: 'Martedì · Lower body',
        notes: PROGRESSION,
        items: [
          { key: 'rdl-bb', sets: 3, reps: '6-8' },
          { key: 'pendulum', sets: 3, reps: '6-10' },
          { key: 'leg-curl', sets: 3, reps: '8-12' },
          { key: 'leg-ext', sets: 3, reps: '10-15' },
          { key: 'hip-thrust', sets: 2, reps: '8-12' },
          { key: 'calf', sets: 3, reps: '10-15' },
        ],
      },
      {
        name: 'Giovedì · Upper body',
        notes: PROGRESSION,
        items: [
          { key: 'incline-db', sets: 3, reps: '6-10', rir: { min: 1, max: 2 }, notes: 'RIR 1–2 · recupero 2–3 min' },
          { key: 'lat-conv', sets: 3, reps: '8-10' },
          { key: 'pulley', sets: 3, reps: '8-12' },
          { key: 'chest-press', sets: 3, reps: '8-12' },
          { key: 'lateral', sets: 3, reps: '12-20' },
          { key: 'biceps-machine', sets: 2, reps: '8-12' },
          { key: 'triceps-cable', sets: 2, reps: '10-15' },
        ],
      },
      {
        name: 'Sabato · Full body (gambe)',
        notes: PROGRESSION,
        items: [
          { key: 'leg-press', sets: 3, reps: '8-12' },
          { key: 'rdl-db', sets: 3, reps: '8-10' },
          { key: 'leg-ext', sets: 2, reps: '10-15' },
          { key: 'fly-standing', sets: 3, reps: '10-15' },
          { key: 'row-smith', sets: 3, reps: '8-12' },
          { key: 'lat-conv', sets: 2, reps: '8-12' },
          { key: 'shoulder-press', sets: 2, reps: '8-12' },
          { key: 'calf', sets: 3, reps: '10-15' },
        ],
      },
      {
        name: 'Domenica · Accessori',
        optional: true,
        notes: 'Facoltativa: si può saltare o fare in parte, non conta come seduta mancata. ' + PROGRESSION,
        items: [
          { key: 'lateral', sets: 3, reps: '12-20' },
          { key: 'reverse-fly', sets: 3, reps: '12-20' },
          { key: 'curl', sets: 2, reps: '10-15' },
          { key: 'triceps-cable', sets: 2, reps: '10-15' },
          { key: 'tibialis', sets: 2, reps: '15-20' },
        ],
      },
    ],
  },
]

/** Lowercase, no accents, punctuation or extra spaces: "Leg press 45°" → "leg press 45". */
export function normName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** The user's exercise matching a preset exercise by name, then by synonym; null if none. */
export function matchExercise(pe: PresetExercise, exercises: Exercise[]): Exercise | null {
  const live = exercises.filter((e) => !e.deleted)
  const byName = new Map(live.map((e) => [normName(e.name), e]))
  for (const n of [pe.name, ...pe.synonyms]) {
    const hit = byName.get(normName(n))
    if (hit) return hit
  }
  return null
}

/** Group names spelled like the user's existing ones when they differ only in case/accents. */
function groupSpeller(exercises: Exercise[]): (g: string) => string {
  const known = new Map<string, string>()
  for (const e of exercises) {
    if (e.deleted) continue
    const { primary, secondary } = muscleRoles(e)
    for (const g of [...primary, ...secondary]) if (!known.has(normName(g))) known.set(normName(g), g)
  }
  return (g) => known.get(normName(g)) ?? g
}

/** Exercise record a preset exercise would create. */
export function presetExerciseRecord(pe: PresetExercise, exercises: Exercise[] = []): Exercise {
  const spell = groupSpeller(exercises)
  const [main, ...others] = pe.primary.map(spell)
  const secondary = pe.secondary.map(spell)
  const compound = others.length > 0 || secondary.length > 0
  return {
    id: uid(),
    updatedAt: 0,
    name: pe.name,
    muscleGroup: main,
    equipment: pe.equipment,
    notes: '',
    bodyweight: false,
    compound,
    otherPrimaryGroups: compound ? others : [],
    secondaryGroups: compound ? secondary : [],
    baseWeight: null,
  }
}

/** Templates of a preset, given the exercise id chosen for each preset exercise key. */
export function presetTemplates(preset: Preset, idOf: (key: string) => string): Template[] {
  const kind = new Map(preset.exercises.map((e) => [e.key, e.kind]))
  return preset.sessions.map((s) => ({
    id: uid(),
    updatedAt: 0,
    name: s.name,
    notes: s.notes,
    routine: preset.routine,
    optional: !!s.optional,
    exercises: s.items.map((it) => ({ id: uid(), exerciseId: idOf(it.key), sets: it.sets, reps: it.reps, superset: '', notes: it.notes ?? GUIDE[kind.get(it.key)!], rir: it.rir ?? (kind.get(it.key) === 'multi' ? { min: 1, max: 3 } : { min: 0, max: 2 }) })),
  }))
}

/**
 * Where a routine update applies: the routine's session template and its row with the exercise
 * to replace (recognized by name or synonym). Null when there's nothing to do (already applied,
 * routine missing, or the user changed that exercise themselves).
 */
export function findUpdate(preset: Preset, u: RoutineUpdate, templates: Template[], exercises: Exercise[]): { template: Template; rowId: string } | null {
  const pe = preset.exercises.find((e) => e.key === u.replace)
  if (!pe) return null
  const byId = new Map(exercises.map((e) => [e.id, e]))
  for (const t of templates) {
    if (t.deleted || t.routine?.trim() !== preset.routine || !normName(t.name).startsWith(normName(u.session))) continue
    const row = t.exercises.find((r) => {
      const ex = byId.get(r.exerciseId)
      return ex && matchExercise(pe, [ex])
    })
    if (row) return { template: t, rowId: row.id }
  }
  return null
}

/** The template with the update applied: same row position and superset, new exercise and prescription. */
export function applyUpdate(t: Template, rowId: string, u: RoutineUpdate, exerciseId: string): Template {
  return { ...t, exercises: t.exercises.map((r) => (r.id === rowId ? { ...r, exerciseId, sets: u.sets, reps: u.reps, rir: u.rir, notes: u.notes } : r)) }
}
