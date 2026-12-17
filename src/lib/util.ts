export function uid(): string {
  return crypto.randomUUID()
}

export function todayISO(): string {
  return toISO(new Date())
}

export function toISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseISO(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + days)
  return toISO(d)
}

/** Monday of the week containing `iso`. */
export function weekStart(iso: string): string {
  const d = parseISO(iso)
  const dow = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - dow)
  return toISO(d)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000)
}

const dateFmt = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const shortFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
const shortYearFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: '2-digit' })

export function fmtDate(iso: string): string {
  return dateFmt.format(parseISO(iso))
}

export function fmtShort(iso: string): string {
  return shortFmt.format(parseISO(iso))
}

export function fmtShortYear(iso: string): string {
  return shortYearFmt.format(parseISO(iso))
}

// toLocaleString builds a new formatter on every call (slow in long lists): reuse them.
const numFormats = new Map<number, Intl.NumberFormat>()

export function fmtNum(n: number | null | undefined, digits = 1): string {
  if (n == null || !isFinite(n)) return '–'
  let f = numFormats.get(digits)
  if (!f) numFormats.set(digits, (f = new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits })))
  return f.format(n)
}

export function fmtKg(n: number | null | undefined, digits = 1): string {
  return n == null || !isFinite(n) ? '–' : `${fmtNum(n, digits)} kg`
}

/** Parses user number input, accepting both "," and "." as decimal separator. */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (t === '') return null
  const n = Number(t)
  return isFinite(n) ? n : null
}

export function byName<T extends { name: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name, 'it', { sensitivity: 'base' })
}

/** Compact axis labels: 12000 -> "12k". */
export function fmtAxis(n: number): string {
  return Math.abs(n) >= 1000 ? `${fmtNum(n / 1000, 1)}k` : fmtNum(n, 1)
}

/**
 * Remembers the last result of fn and recomputes only when an argument changes (===).
 * Kept at module level, it also survives remounts: coming back to a page is free.
 */
export function memoLast<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  let lastArgs: A | null = null
  let last!: R
  return (...args) => {
    if (!lastArgs || args.length !== lastArgs.length || args.some((a, i) => a !== lastArgs![i])) {
      lastArgs = args
      last = fn(...args)
    }
    return last
  }
}
