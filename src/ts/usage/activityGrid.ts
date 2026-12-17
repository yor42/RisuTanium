import { localDay, readDailyTokens } from './usageDaily'

/** A cell's intensity: 0 is no tokens that day, 1 to 4 rank the days that have some. */
export type ActivityLevel = 0 | 1 | 2 | 3 | 4

export interface ActivityCell {
    /** Local `YYYY-MM-DD`. */
    day: string
    tokens: number
    level: ActivityLevel
}

export interface ActivityGridModel {
    /** Columns of seven rows (Sunday first). The last column ends at today; the days after it are `null`. */
    weeks: (ActivityCell | null)[][]
    /** First and last day shown, local `YYYY-MM-DD`. */
    from: string
    to: string
    totalTokens: number
    activeDays: number
    /** The day with the most tokens, or null when no day has any. */
    busiest: { day: string, tokens: number } | null
    /** For each column, the 1-based month number when the column holds the 1st of a month or is the first column, else null. */
    monthStarts: (number | null)[]
}

/** The most columns a grid shows: a year of weeks plus the partial one holding today. */
export const ACTIVITY_MAX_WEEKS = 53

function parseDay(day: string): Date {
    const [year, month, date] = day.split('-').map(Number)
    return new Date(year, month - 1, date)
}

function addDays(date: Date, days: number): Date {
    // Calendar arithmetic on the local date, so a 23 or 25 hour day never shifts a cell.
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

/**
 * Levels by rank among the days that have tokens: the days are sorted by tokens and cut into four equal groups, with equal
 * totals sharing the highest group of their tie. One heavy day therefore cannot flatten the rest to the faintest level, and
 * a single active day reads as the strongest.
 */
export function levelsByRank(tokens: readonly number[]): Map<number, ActivityLevel> {
    const sorted = tokens.filter((value) => value > 0).sort((a, b) => a - b)
    const levels = new Map<number, ActivityLevel>()
    sorted.forEach((value, index) => {
        // The last index of a tie decides, so equal totals get one level.
        const rank = index + 1
        levels.set(value, Math.min(4, Math.max(1, Math.ceil((4 * rank) / sorted.length))) as ActivityLevel)
    })
    return levels
}

/**
 * The grid of the `weekCount` weeks that end with the week of `now`, from the daily token readout of `statics`. Read-only;
 * `statics` is only passed to `readDailyTokens`, which reads the day keys inside the window.
 */
export function buildActivityGrid(statics: unknown, now: Date, weekCount: number): ActivityGridModel {
    const columns = Math.min(ACTIVITY_MAX_WEEKS, Math.max(1, Math.floor(weekCount)))
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const lastColumnStart = addDays(today, -today.getDay())
    const firstDay = addDays(lastColumnStart, -7 * (columns - 1))
    const from = localDay(firstDay)
    const to = localDay(today)
    const readout = readDailyTokens(statics, { from, to })
    const byDay = new Map<string, number>()
    for (const entry of readout.days) {
        byDay.set(entry.day, entry.total.tokens)
    }
    const levels = levelsByRank([...byDay.values()])
    const weeks: (ActivityCell | null)[][] = []
    const monthStarts: (number | null)[] = []
    let totalTokens = 0
    let activeDays = 0
    let busiest: { day: string, tokens: number } | null = null
    for (let column = 0; column < columns; column++) {
        const start = addDays(firstDay, 7 * column)
        const cells: (ActivityCell | null)[] = []
        let month: number | null = column === 0 ? start.getMonth() + 1 : null
        for (let row = 0; row < 7; row++) {
            const date = addDays(start, row)
            const day = localDay(date)
            if (day > to) {
                cells.push(null)
                continue
            }
            if (date.getDate() === 1) {
                month = date.getMonth() + 1
            }
            const tokens = byDay.get(day) ?? 0
            cells.push({ day, tokens, level: tokens > 0 ? (levels.get(tokens) ?? 1) : 0 })
            totalTokens += tokens
            if (tokens > 0) {
                activeDays++
                if (busiest === null || tokens > busiest.tokens) {
                    busiest = { day, tokens }
                }
            }
        }
        weeks.push(cells)
        monthStarts.push(month)
    }
    // A first-column label that the next month's label would overlap is dropped.
    if (monthStarts[0] !== null && monthStarts.slice(1, 3).some((value) => value !== null)) {
        monthStarts[0] = null
    }
    return { weeks, from, to, totalTokens, activeDays, busiest, monthStarts }
}

/** Whole weeks that fit `width` pixels at `cell` plus `gap` pixels each, at least 1 and at most a full year. */
export function weeksThatFit(width: number, cell: number, gap: number): number {
    if (!Number.isFinite(width) || width <= 0) {
        return ACTIVITY_MAX_WEEKS
    }
    return Math.min(ACTIVITY_MAX_WEEKS, Math.max(1, Math.floor((width + gap) / (cell + gap))))
}

/**
 * The cell side that makes a full year of weeks span `width` pixels, whole pixels between `base` and `max`. Narrower widths,
 * where fewer than a year of weeks fit at `base`, keep `base`; an unmeasured width keeps it too.
 */
export function cellSizeFor(width: number, base: number, gap: number, max: number): number {
    if (!Number.isFinite(width) || width <= 0) {
        return base
    }
    const fitted = Math.floor((width + gap) / ACTIVITY_MAX_WEEKS - gap)
    return Math.min(max, Math.max(base, fitted))
}

/** `date` of a local `YYYY-MM-DD`, for the formatters. */
export function activityDayDate(day: string): Date {
    return parseDay(day)
}
