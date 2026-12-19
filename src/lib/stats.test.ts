import { describe, expect, it } from 'vitest'
import { fmtRir, muscleRoles, rirRange, type Exercise, type SetEntry, type Template, type Workout } from './db'
import { PRESETS, matchExercise, normName, presetExerciseRecord, presetTemplates } from './presets'
import { calendarWeek, effortStats, inPeriod, muscleVolume, planVsDone, routineAdherence, templateBlocks, windowIndex, windows7, workoutBlocks, workoutSummary } from './stats'
import { addDays, daysBetween } from './util'

let n = 0
const id = () => `id${++n}`

function ex(name: string, primary: string[], secondary: string[] = [], extra: Partial<Exercise> = {}): Exercise {
  const [main = '', ...others] = primary
  return { id: name, updatedAt: 0, name, muscleGroup: main, equipment: '', notes: '', bodyweight: false, compound: others.length > 0 || secondary.length > 0, otherPrimaryGroups: others, secondaryGroups: secondary, ...extra }
}

function set(reps: number | null, flags: Partial<SetEntry> = {}): SetEntry {
  return { id: id(), reps, weight: 50, rpe: null, rir: null, warmup: false, failure: false, dropset: false, notes: '', ...flags }
}

function workout(date: string, items: [string, SetEntry[]][], templateId: string | null = null): Workout {
  return { id: id(), updatedAt: 0, date, name: '', templateId, notes: '', exercises: items.map(([exerciseId, sets]) => ({ id: id(), exerciseId, superset: '', notes: '', sets })) }
}

const sets = (k: number, flags: Partial<SetEntry> = {}) => Array.from({ length: k }, () => set(10, flags))
const mapOf = (...xs: Exercise[]) => new Map(xs.map((e) => [e.id, e]))
const byName = (rows: ReturnType<typeof muscleVolume>) => new Map(rows.map((r) => [r.name, r]))

describe('muscleRoles', () => {
  it('primary wins over secondary, duplicates and case collapse', () => {
    const r = muscleRoles(ex('X', ['Glutei', 'glutei ', 'Femorali'], ['Femorali', 'Erettori spinali', 'erettori spinali', '']))
    expect(r).toEqual({ primary: ['Glutei', 'Femorali'], secondary: ['Erettori spinali'] })
  })
  it('non multi-joint exercises ignore extra groups', () => {
    expect(muscleRoles({ ...ex('X', ['Petto', 'Spalle'], ['Tricipiti']), compound: false })).toEqual({ primary: ['Petto'], secondary: [] })
  })
})

describe('muscleVolume', () => {
  it('3 primary + 4 secondary sets = 5 equivalent, 4 raw indirect', () => {
    const exMap = mapOf(ex('Hip thrust', ['Glutei']), ex('Pendulum', ['Quadricipiti'], ['Glutei']))
    const w = workout('2026-12-01', [
      ['Hip thrust', sets(3)],
      ['Pendulum', sets(4)],
    ])
    const g = byName(muscleVolume(workoutBlocks([w]), exMap)).get('Glutei')!
    expect([g.direct, g.indirect, g.equivalent]).toEqual([3, 4, 5])
  })

  it('RDL: 3 sets count fully for both primaries, half for the secondary, 3 physical sets', () => {
    const exMap = mapOf(ex('RDL', ['Femorali', 'Glutei'], ['Erettori spinali']))
    const w = workout('2026-12-01', [['RDL', sets(3)]])
    const g = byName(muscleVolume(workoutBlocks([w]), exMap))
    expect(g.get('Femorali')!.equivalent).toBe(3)
    expect(g.get('Glutei')!.equivalent).toBe(3)
    expect(g.get('Erettori spinali')!.equivalent).toBe(1.5)
    expect(workoutSummary(w, exMap, []).sets).toBe(3)
  })

  it('warm-ups and sets without reps are excluded', () => {
    const exMap = mapOf(ex('Panca', ['Petto']))
    const w = workout('2026-12-01', [['Panca', [set(10, { warmup: true }), set(null), set(0), set(8), set(8, { failure: true })]]])
    expect(byName(muscleVolume(workoutBlocks([w]), exMap)).get('Petto')!.direct).toBe(2)
  })

  it('a group both primary and secondary on the same exercise counts once, as primary', () => {
    const exMap = mapOf(ex('X', ['Glutei'], ['Glutei', 'Femorali']))
    const g = byName(muscleVolume(workoutBlocks([workout('2026-12-01', [['X', sets(2)]])]), exMap)).get('Glutei')!
    expect([g.direct, g.indirect]).toEqual([2, 0])
  })

  it('unassigned exercises go to "Senza gruppo"; unused groups are listed at 0', () => {
    const exMap = mapOf(ex('Boh', []), ex('Curl', ['Bicipiti']))
    const g = byName(muscleVolume(workoutBlocks([workout('2026-12-01', [['Boh', sets(2)]])]), exMap))
    expect(g.get('Senza gruppo')!.direct).toBe(2)
    expect(g.get('Bicipiti')!.equivalent).toBe(0)
  })

  it('frequency: distinct days with direct stimulus, and days with indirect stimulus only', () => {
    const exMap = mapOf(ex('Hip thrust', ['Glutei']), ex('Pendulum', ['Quadricipiti'], ['Glutei']))
    const ws = [
      workout('2026-12-01', [['Hip thrust', sets(2)], ['Pendulum', sets(3)]]),
      workout('2026-12-01', [['Hip thrust', sets(1)]]), // same day, second session
      workout('2026-12-03', [['Pendulum', sets(3)]]),
      workout('2026-12-05', [['Hip thrust', sets(2)]]),
    ]
    const g = byName(muscleVolume(workoutBlocks(ws), exMap)).get('Glutei')!
    expect([g.directDays, g.indirectOnlyDays, g.lastDirect]).toEqual([2, 1, '2026-12-05'])
    expect(g.contributors.map((c) => [c.exerciseId, c.direct, c.indirect])).toEqual([
      ['Hip thrust', 5, 0],
      ['Pendulum', 0, 6],
    ])
  })

  it('empty period gives zeros, not errors', () => {
    const rows = muscleVolume([], mapOf(ex('Panca', ['Petto'])))
    expect(rows).toEqual([expect.objectContaining({ name: 'Petto', direct: 0, indirect: 0, equivalent: 0, lastDirect: null })])
    expect(effortStats([])).toEqual({ sets: 0, failure: 0, effortKnown: 0 })
  })
})

describe('effortStats', () => {
  it('failure share and RIR/RPE coverage; missing RIR is not 0', () => {
    const w = workout('2026-12-01', [['X', [set(10, { warmup: true, failure: true }), set(10, { failure: true, rir: 0 }), set(10, { rir: 2 }), set(10), set(10, { rpe: 8 })]]])
    expect(effortStats([w])).toEqual({ sets: 4, failure: 1, effortKnown: 3 })
  })
})

describe('time windows (local dates)', () => {
  it('last 7 days include both ends and nothing before', () => {
    const p = { from: addDays('2026-12-17', -6), to: '2026-12-17' }
    expect(inPeriod('2026-12-11', p)).toBe(true)
    expect(inPeriod('2026-12-17', p)).toBe(true)
    expect(inPeriod('2026-12-10', p)).toBe(false)
  })
  it('28 days = 4 complete blocks ending on the reference date', () => {
    const p = { from: addDays('2026-12-17', -27), to: '2026-12-17' }
    const w = windows7(p)
    expect(w).toHaveLength(4)
    expect(w[0]).toEqual({ from: p.from, to: '2026-11-26' })
    expect(w[3]).toEqual({ from: '2026-12-11', to: '2026-12-17' })
    expect(windowIndex('2026-12-10', p, 4)).toBe(2)
    expect(windowIndex('2026-12-11', p, 4)).toBe(3)
  })
  it('daylight saving changes do not shift days', () => {
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
  })
})

describe('routineAdherence', () => {
  const tpl = (name: string, optional = false): Template => ({ id: name, updatedAt: 0, name, notes: '', routine: 'R', optional, exercises: [{ id: id(), exerciseId: 'X', sets: 3, reps: '', superset: '', notes: '' }] })
  const ts = [tpl('Lower'), tpl('Upper'), tpl('Full'), tpl('Accessori', true)]
  const done = (date: string, t: string, k = 3) => workout(date, [['X', sets(k)]], t)

  it('skipped optional session is not missing; extras are counted apart', () => {
    // Tue 1, Thu 3, Sat 5 Dec; Sunday skipped. Next week also Sunday done.
    const ws = [done('2026-12-01', 'Lower'), done('2026-12-03', 'Upper'), done('2026-12-05', 'Full'), done('2026-12-08', 'Lower'), done('2026-12-10', 'Upper'), done('2026-12-12', 'Full'), done('2026-12-13', 'Accessori')]
    const [r] = routineAdherence(ts, ws, { from: '2026-11-01', to: '2026-12-14' })
    expect(r.start).toBe('2026-12-01')
    // calendar weeks (Monday–Sunday) from the week of the first session
    expect(r.blocks.map((b) => [b.from, b.to, b.done, b.extra])).toEqual([
      ['2026-11-30', '2026-12-06', 3, 0],
      ['2026-12-07', '2026-12-13', 3, 1],
    ])
    expect(r.partial).toEqual({ from: '2026-12-14', to: '2026-12-20', done: 0, extra: 0, doneSets: 0 })
    expect(r.plannedSets).toBe(9)
  })

  it('a moved or partial session still counts once; a repeated one does not replace a missing one', () => {
    const ws = [done('2026-12-02', 'Lower', 1), done('2026-12-04', 'Lower'), done('2026-12-06', 'Full')]
    const [r] = routineAdherence(ts, ws, { from: '2026-12-01', to: '2026-12-06' })
    expect(r.blocks).toEqual([{ from: '2026-11-30', to: '2026-12-06', done: 2, extra: 0, doneSets: 7 }])
    expect(r.partial).toBeNull()
  })

  it('first week in progress is reported as partial; empty workouts are ignored', () => {
    const ws = [done('2026-12-15', 'Lower'), workout('2026-12-16', [['X', [set(null)]]], 'Upper')]
    const [r] = routineAdherence(ts, ws, { from: '2026-11-20', to: '2026-12-17' })
    expect(r.blocks).toEqual([])
    expect(r.partial).toEqual({ from: '2026-12-14', to: '2026-12-20', done: 1, extra: 0, doneSets: 3 })
  })

  it('blocks ending before the period are left out', () => {
    const ws = [done('2026-11-03', 'Lower'), done('2026-12-01', 'Lower')]
    const [r] = routineAdherence(ts, ws, { from: '2026-11-24', to: '2026-12-07' })
    expect(r.blocks.map((b) => b.from)).toEqual(['2026-11-23', '2026-11-30'])
  })

  it('routines never started are not shown', () => {
    expect(routineAdherence(ts, [], { from: '2026-12-01', to: '2026-12-07' })).toEqual([])
  })
})

describe('preset Lower / Upper / Full', () => {
  const preset = PRESETS[0]
  const exercises = new Map(preset.exercises.map((pe) => [pe.key, { ...presetExerciseRecord(pe), id: pe.key }]))
  const templates = presetTemplates(preset, (k) => k)
  const total = (t: Template[]) => t.reduce((a, x) => a + x.exercises.reduce((m, e) => m + e.sets, 0), 0)

  it('3 mandatory sessions = 57 sets, optional Sunday = 12, 69 in all', () => {
    const mandatory = templates.filter((t) => !t.optional)
    expect(mandatory.map((t) => total([t]))).toEqual([17, 19, 21])
    expect(total(mandatory)).toBe(57)
    expect(total(templates.filter((t) => t.optional))).toBe(12)
    expect(total(templates)).toBe(69)
    expect(templates.every((t) => t.routine === preset.routine)).toBe(true)
  })

  it('every session item refers to a defined exercise', () => {
    for (const s of preset.sessions) for (const i of s.items) expect(exercises.has(i.key)).toBe(true)
  })

  it('matches existing exercises by name or synonym, ignoring case and accents', () => {
    const mine = [ex('Stacco rumeno', ['Femorali']), ex('LEG PRESS 45', ['Quadricipiti']), ex('Panca piana', ['Petto'])]
    const pe = (k: string) => preset.exercises.find((e) => e.key === k)!
    expect(matchExercise(pe('rdl-bb'), mine)?.name).toBe('Stacco rumeno')
    expect(matchExercise(pe('leg-press'), mine)?.name).toBe('LEG PRESS 45')
    expect(matchExercise(pe('pendulum'), mine)).toBeNull()
    expect(normName('Leg press 45°')).toBe('leg press 45')
  })

  it('reuses the spelling of existing muscle groups', () => {
    const r = presetExerciseRecord(preset.exercises.find((e) => e.key === 'rdl-bb')!, [ex('A', ['femorali'], ['erettori spinali'])])
    expect(muscleRoles(r)).toEqual({ primary: ['femorali', 'Glutei'], secondary: ['erettori spinali'] })
  })

  it('planned volume per muscle (real algorithm)', () => {
    const table = (ts: Template[]) =>
      Object.fromEntries(
        muscleVolume(templateBlocks(ts), exercises, false)
          .sort((a, b) => b.equivalent - a.equivalent || a.name.localeCompare(b.name))
          .map((r) => [r.name, { diretto: r.direct, indiretto: r.indirect, equivalenti: r.equivalent }]),
      )
    const without = table(templates.filter((t) => !t.optional))
    const withSunday = table(templates)
    console.log('SENZA DOMENICA', JSON.stringify(without))
    console.log('CON DOMENICA', JSON.stringify(withSunday))
    expect(without.Glutei).toEqual({ diretto: 8, indiretto: 6, equivalenti: 11 })
    expect(without.Femorali).toEqual({ diretto: 9, indiretto: 0, equivalenti: 9 })
    expect(withSunday['Deltoidi laterali'].diretto).toBe(6)
  })
})

describe('drop set sequences', () => {
  const exMap = mapOf(ex('Leg press', ['Quadricipiti'], ['Glutei']))
  const seq = (weights: [number, number][], chain: string | undefined, flags: Partial<SetEntry>[] = []) =>
    weights.map(([weight, reps], i) => ({ ...set(reps, { weight, dropset: i > 0, ...flags[i] }), chain }))

  it('80×8 → 60×6 → 40×7: 1 series, 3 segments, 21 reps, 1280 kg', () => {
    const w = workout('2026-12-01', [['Leg press', seq([[80, 8], [60, 6], [40, 7]], 'head')]])
    expect(workoutSummary(w, exMap, [])).toEqual({ sets: 1, reps: 21, volume: 1280, exercises: 1 })
    const g = byName(muscleVolume(workoutBlocks([w]), exMap))
    expect([g.get('Quadricipiti')!.equivalent, g.get('Glutei')!.equivalent]).toEqual([1, 0.5])
  })

  it('distinct sequences stay distinct; legacy D rows without a link count one by one', () => {
    const w = workout('2026-12-01', [['Leg press', [...seq([[80, 8], [60, 6]], 'a'), ...seq([[80, 7], [60, 5]], 'b'), ...seq([[70, 8], [50, 6]], undefined)]]])
    expect(workoutSummary(w, exMap, []).sets).toBe(4)
  })

  it('failure counted once per sequence, only when flagged, never inferred from D', () => {
    const w = workout('2026-12-01', [
      ['Leg press', [...seq([[80, 8], [60, 6], [40, 7]], 'a', [{}, { failure: true }, { failure: true, rir: 0 }]), ...seq([[80, 8], [60, 6]], 'b')]],
    ])
    expect(effortStats([w])).toEqual({ sets: 2, failure: 1, effortKnown: 1 })
  })
})

describe('planned vs done (calendar week)', () => {
  const exMap = mapOf(ex('Hip thrust', ['Glutei']), ex('Pendulum', ['Quadricipiti'], ['Glutei']), ex('Curl', ['Bicipiti']), ex('RDL', ['Femorali', 'Glutei'], ['Erettori spinali']))
  const tpl = (id: string, items: [string, number][], optional = false): Template => ({ id, updatedAt: 0, name: id, notes: '', routine: 'R', optional, exercises: items.map(([exerciseId, sets]) => ({ id: id + exerciseId, exerciseId, sets, reps: '', superset: '', notes: '' })) })
  const lower = tpl('Lower', [['Hip thrust', 3], ['Pendulum', 4]])
  const sunday = tpl('Domenica', [['Curl', 2]], true)
  const row = (rows: ReturnType<typeof planVsDone>, n: string) => rows.find((r) => r.name === n)!

  it('same attribution on both sides: 3 primary + 4 secondary = 5 planned and 5 done', () => {
    const done = workout('2026-12-15', [['Hip thrust', sets(3)], ['Pendulum', [set(10, { warmup: true }), ...sets(4)]]], 'Lower')
    const g = row(planVsDone([lower], [done], exMap), 'Glutei')
    expect([g.done, g.planned]).toEqual([5, 5])
  })

  it('optional Sunday is outside the target but its sets count as done, like sets outside any routine', () => {
    const ws = [workout('2026-12-20', [['Curl', sets(2)]], 'Domenica'), workout('2026-12-16', [['RDL', sets(3)]])]
    const rows = planVsDone([lower, sunday].filter((t) => !t.optional), ws, exMap)
    expect([row(rows, 'Bicipiti').done, row(rows, 'Bicipiti').planned]).toEqual([2, 0])
    expect([row(rows, 'Femorali').done, row(rows, 'Glutei').done, row(rows, 'Glutei').planned]).toEqual([3, 3, 5])
    expect(row(planVsDone([lower, sunday], ws, exMap), 'Bicipiti').planned).toBe(2)
  })

  it('a moved session counts in its week; an incomplete week just shows what is done; extra above target is not capped', () => {
    const moved = workout('2026-12-17', [['Hip thrust', sets(6)]], 'Lower') // Lower done on Thursday, twice the planned
    const g = row(planVsDone([lower], [moved], exMap), 'Glutei')
    expect([g.done, g.planned]).toEqual([6, 5])
    expect(row(planVsDone([lower], [], exMap), 'Quadricipiti')).toMatchObject({ done: 0, planned: 4 })
  })

  it('zero target and no templates: no division, done still shown', () => {
    const rows = planVsDone([], [workout('2026-12-15', [['Curl', sets(3)]])], exMap)
    expect(row(rows, 'Bicipiti')).toMatchObject({ done: 3, planned: 0 })
  })

  it('local calendar weeks run Monday–Sunday, also across DST changes', () => {
    expect(calendarWeek('2026-12-20')).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    expect(calendarWeek('2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(calendarWeek('2026-03-29')).toEqual({ from: '2026-03-23', to: '2026-03-29' })
    expect(calendarWeek('2026-10-26')).toEqual({ from: '2026-10-26', to: '2026-11-01' })
  })
})

describe('target RIR range', () => {
  it('valid ranges, reversed or single values, missing kept missing', () => {
    expect(rirRange(1, 3)).toEqual({ min: 1, max: 3 })
    expect(rirRange(3, 1)).toEqual({ min: 1, max: 3 })
    expect(rirRange(2, null)).toEqual({ min: 2, max: 2 })
    expect(rirRange(null, undefined)).toBeNull()
    expect(rirRange(-1, 12)).toEqual({ min: 0, max: 10 })
    expect(fmtRir({ min: 0, max: 2 })).toBe('RIR 0–2')
    expect(fmtRir(undefined)).toBe('') // templates saved before the field existed
  })
})
