import type { JsonObject } from 'src/ts/storage/blockFrame'
import { buildRemindItem } from '../remindRule'

/**
 * Shared test fixtures of the reminder commands and timer: a recording `localStorage`, an item builder and the ledger entry a
 * delivery leaves. Synthetic data only.
 */

/** A localStorage that records its writes and can refuse them (the browser's own object cannot be spied on reliably). */
export class FakeStorage {
    private map = new Map<string, string>()
    sets: string[] = []
    failSet: Error | null = null
    get length(): number {
        return this.map.size
    }
    key(index: number): string | null {
        return [...this.map.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.map.get(key) ?? null
    }
    setItem(key: string, value: string): void {
        if (this.failSet !== null) {
            throw this.failSet
        }
        this.sets.push(key)
        this.map.set(key, value)
    }
    removeItem(key: string): void {
        this.map.delete(key)
    }
    clear(): void {
        this.map.clear()
    }
}

export const utc = (iso: string): number => Date.parse(iso)

export const DAY_MS = 24 * 60 * 60 * 1000

/** A readable raw reminder entry for a conversation, created at `made`. */
export function remindRaw(
    id: string, date: string, h: number, m: number, options: { made?: number, zone?: string, text?: string } = {},
): JsonObject {
    return buildRemindItem({
        id, conversationId: 'conv-1', date, h, m, zone: options.zone ?? 'UTC', text: options.text ?? `text ${id}`,
        now: options.made ?? utc('2026-12-18T00:00:00Z'),
    })
}

/** A ledger entry that names the given raw reminder's own version. */
export function ledgerFor(
    raw: JsonObject, state: 'notified' | 'missed', at: number, reason?: string,
): Record<string, unknown> {
    const trigger = raw.trigger as { time: { h: number, m: number }, repeat: { date: string } }
    const { h, m } = trigger.time
    const slot = `${trigger.repeat.date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    const entry: Record<string, unknown> = { slot, slotAt: at, state, at, rev: raw.updatedAt }
    if (reason !== undefined) {
        entry.reason = reason
    }
    return entry
}
