/**
 * Which trigger Lua scripts the time cap has switched off, and until when. A script is its exact text, so an
 * edited text is a new script. The records live in memory only; `performance.now()` is the only clock, so a
 * change of the wall clock has no effect, and no timer is needed.
 */

/** Minutes a script stays off, by how often it was stopped; the last entry repeats. */
export const LUA_STOP_WAIT_MINUTES = [5, 10, 20, 40, 60]
/** The record count above which records whose wait is over are dropped, oldest first. */
export const LUA_STOP_RECORDS_MAX = 20

export interface LuaStops {
    /** True while the exact text is off. */
    isStopped(code: string): boolean
    /** Records a stop and returns its wait in minutes, or null when the text is already off. */
    recordStop(code: string): number | null
    /** Ends the wait and keeps the count. */
    allow(code: string): void
}

interface LuaStopRecord {
    count: number
    until: number
}

export function createLuaStops(): LuaStops {
    // Insertion order is the age: each stop re-inserts its record as newest.
    const records = new Map<string, LuaStopRecord>()

    const isStopped = (code: string) => {
        const record = records.get(code)
        return record !== undefined && performance.now() < record.until
    }

    // A record still waiting is never dropped, so pruning never switches a script on early.
    const prune = (now: number) => {
        for (const [code, record] of records) {
            if (records.size <= LUA_STOP_RECORDS_MAX) {
                return
            }
            if (now >= record.until) {
                records.delete(code)
            }
        }
    }

    return {
        isStopped,
        recordStop(code) {
            if (isStopped(code)) {
                return null
            }
            const now = performance.now()
            const count = (records.get(code)?.count ?? 0) + 1
            const minutes = LUA_STOP_WAIT_MINUTES[Math.min(count, LUA_STOP_WAIT_MINUTES.length) - 1]
            records.delete(code)
            records.set(code, { count, until: now + minutes * 60000 })
            prune(now)
            return minutes
        },
        allow(code) {
            const record = records.get(code)
            if (record) {
                record.until = 0
            }
        },
    }
}
