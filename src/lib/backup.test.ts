import { describe, expect, it } from 'vitest'
import { isCompleteBackup, planRestore, type Tables } from './backup'
import { LEGACY_USER, TABLES, type Base } from './db'

const NOW = 1000
const DEFAULT_USER = { id: LEGACY_USER, name: '', updatedAt: 0 } as Base
const rec = (id: string, updatedAt: number, extra: object = {}): Base => ({ id, updatedAt, ...extra })
const tables = (t: Partial<Tables> = {}): Tables => ({ profile: [], exercises: [], bodyWeights: [], workouts: [], templates: [], ...t })
/** Applies a plan the way the app does, then merges a synced copy with the "newest wins" rule. */
const apply = (local: Tables, put: Tables) =>
  Object.fromEntries(TABLES.map((t) => [t, [...new Map([...local[t], ...put[t]].map((r) => [r.id, r])).values()]])) as Tables

describe('planRestore', () => {
  it('brings back records deleted after the backup, and beats the deletion at the next sync', () => {
    const backup = tables({ workouts: [rec('w', 10, { name: 'Petto' })] })
    const local = tables({ workouts: [rec('w', 500, { name: 'Petto', deleted: 1 })] })
    const plan = planRestore(local, backup, NOW, DEFAULT_USER)
    const [w] = apply(local, plan.put).workouts
    expect(w).toEqual({ id: 'w', name: 'Petto', updatedAt: NOW })
    expect(w.updatedAt).toBeGreaterThan(500)
    expect(plan).toMatchObject({ restored: 1, removed: 0 })
  })

  it('undoes later edits and deletes records created after the backup', () => {
    const backup = tables({ exercises: [rec('a', 10, { name: 'Panca' })] })
    const local = tables({ exercises: [rec('a', 20, { name: 'Sbagliato' }), rec('b', 30, { name: 'Nuovo' })] })
    const plan = planRestore(local, backup, NOW, DEFAULT_USER)
    expect(plan.put.exercises).toEqual([
      { id: 'a', name: 'Panca', updatedAt: NOW },
      { id: 'b', name: 'Nuovo', deleted: 1, updatedAt: NOW },
    ])
    expect(plan).toMatchObject({ restored: 1, removed: 1 })
  })

  it('leaves identical records alone, whatever their key order or timestamp', () => {
    const backup = tables({ bodyWeights: [{ weight: 80, date: '2026-01-01', updatedAt: 1, id: 'p' } as Base] })
    const local = tables({ bodyWeights: [rec('p', 99, { date: '2026-01-01', weight: 80, deleted: 0 })] })
    expect(planRestore(local, backup, NOW, DEFAULT_USER)).toMatchObject({ put: tables(), restored: 0, removed: 0 })
  })

  it('wins over records saved by a device whose clock is ahead', () => {
    const plan = planRestore(tables({ templates: [rec('t', 5000, { name: 'B' })] }), tables({ templates: [rec('t', 1, { name: 'A' })] }), NOW, DEFAULT_USER)
    expect(plan.put.templates[0].updatedAt).toBe(5001)
  })

  it('keeps deletions already in the backup', () => {
    const backup = tables({ workouts: [rec('w', 10, { deleted: 1 }), rec('old', 5, { deleted: 1 })] })
    const local = tables({ workouts: [rec('w', 20), rec('old', 5, { deleted: 1 })] })
    const plan = planRestore(local, backup, NOW, DEFAULT_USER)
    expect(plan.put.workouts).toEqual([{ id: 'w', deleted: 1, updatedAt: NOW }])
    expect(plan).toMatchObject({ restored: 0, removed: 1 })
  })

  it('revives the original user, who has no record in backups made before editing the profile', () => {
    const local = tables({ profile: [rec(LEGACY_USER, 50, { name: '', deleted: 1 }), rec('u2', 60, { name: 'Dopo' })] })
    const plan = planRestore(local, tables(), NOW, DEFAULT_USER)
    expect(plan.put.profile.find((u) => u.id === LEGACY_USER)?.deleted).toBeUndefined()
    expect(plan.put.profile.find((u) => u.id === 'u2')?.deleted).toBe(1)
  })
})

describe('isCompleteBackup', () => {
  it('accepts a full export, also after the JSON round trip', () => {
    expect(isCompleteBackup(JSON.parse(JSON.stringify(tables({ workouts: [rec('w', 1, { exercises: [{ id: 'e', sets: [] }] }), rec('x', 2, { deleted: 1 })], templates: [rec('t', 1, { exercises: [{ id: 'e', sets: 3 }] })] }))))).toBe(true)
  })
  it('refuses missing tables and damaged records', () => {
    const { templates: _, ...partial } = tables()
    expect(isCompleteBackup(partial)).toBe(false)
    expect(isCompleteBackup(tables({ workouts: [{ updatedAt: 1 } as Base] }))).toBe(false)
    expect(isCompleteBackup(tables({ workouts: [{ id: 'w' } as Base] }))).toBe(false)
    expect(isCompleteBackup(tables({ workouts: [rec('w', 1)] }))).toBe(false)
    expect(isCompleteBackup(tables({ workouts: [rec('w', 1, { exercises: [{ id: 'e' }] })] }))).toBe(false)
    expect(isCompleteBackup(null)).toBe(false)
  })
})
