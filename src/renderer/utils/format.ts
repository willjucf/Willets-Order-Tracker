// Shared display formatting. All numbers in the UI go through here so money, counts and
// dates read the same everywhere (and in snapshots).

const money2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const money0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const count = new Intl.NumberFormat('en-US')

export function fmtMoney(n: number | null | undefined, opts: { whole?: boolean } = {}): string {
  const v = n ?? 0
  return opts.whole ? money0.format(Math.round(v)) : money2.format(v)
}

export function fmtCount(n: number | null | undefined): string {
  return count.format(n ?? 0)
}

export function fmtPct(n: number | null | undefined): string {
  return `${Math.round(n ?? 0)}%`
}

/** Parse a backend YYYY-MM-DD as a local calendar date (no timezone shift). */
export function parseDay(s: string | null | undefined): Date | null {
  if (!s) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** SQLite CURRENT_TIMESTAMP values are UTC without a zone ("2026-12-17 03:28:50"). */
export function parseServerTimestamp(s: string | null | undefined): Date | null {
  if (!s) return null
  const iso = s.includes('T') ? s : s.replace(' ', 'T')
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`)
  return isNaN(d.getTime()) ? null : d
}

const sameYear = (a: Date, b: Date) => a.getFullYear() === b.getFullYear()

/** "Dec 9" (current year) or "Dec 9, 2025". */
export function fmtDay(s: string | null | undefined, opts: { year?: boolean } = {}): string {
  const d = parseDay(s)
  if (!d) return '—'
  const showYear = opts.year ?? !sameYear(d, new Date())
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(showYear ? { year: 'numeric' } : {}) })
}

/** "Nov 1 – Dec 16, 2026" / "Dec 20, 2025 – Jan 4, 2026" */
export function fmtRange(start: string | null | undefined, end: string | null | undefined): string {
  const a = parseDay(start)
  const b = parseDay(end)
  if (!a || !b) return '—'
  const md = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  if (sameYear(a, b)) {
    if (a.getTime() === b.getTime()) return `${md(a)}, ${a.getFullYear()}`
    return `${md(a)} – ${md(b)}, ${b.getFullYear()}`
  }
  return `${md(a)}, ${a.getFullYear()} – ${md(b)}, ${b.getFullYear()}`
}

export function fmtDateTime(d: Date | null): string {
  if (!d) return '—'
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: sameYear(d, new Date()) ? undefined : 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

/** Local YYYY-MM-DD for <input type="date"> (toISOString would shift to UTC). */
export function toInputDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function addDays(d: Date, n: number): Date {
  const c = new Date(d)
  c.setDate(c.getDate() + n)
  return c
}

export function maskEmail(email: string): string {
  const [user, domain] = email.split('@')
  if (!domain) return '••••••'
  return `${user.slice(0, 1)}•••••@${domain}`
}
