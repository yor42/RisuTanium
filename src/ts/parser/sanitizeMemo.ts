/**
 * Bounded in-memory memo of `trimMarkdown` results, keyed by the full input string. Each entry holds up to four outputs,
 * one per `(deferLargeAssetImages, hideAllImages)` pair, so a stored output is a pure function of its key. Each slot also
 * remembers the theme variant its output was drawn with (the hidden image placeholder follows the color scheme): a lookup
 * hits only on an equal variant and a store overwrites the slot.
 * A caller stores only an output whose sanitize read no other state (see the purity record in `parser.svelte.ts`):
 * a hook that reads external state must mark that record impure or join the key, otherwise a hit could return markup
 * a fresh sanitize would not.
 *
 * Bounds: at most `capacity` inputs and `charBudget` UTF-16 code units (an input counts once, plus each stored output);
 * one entry never exceeds `entryCharLimit`. Eviction is least recently used first. A hit or a successful store makes the
 * entry newest. A store that would exceed `entryCharLimit` changes nothing. The memo is process-local and never persisted.
 */

type Entry = {
    outputs: (string | undefined)[]
    variants: string[]
    size: number
}

export type SanitizeMemo = {
    lookup: (data: string, defer: boolean, hideAll: boolean, variant?: string) => string | undefined
    store: (data: string, defer: boolean, hideAll: boolean, output: string, variant?: string) => void
    clear: () => void
    stats: () => SanitizeMemoStats
}

export type SanitizeMemoStats = {
    entries: number
    chars: number
    hits: number
    stores: number
    impureSkips: number
}

export const SANITIZE_MEMO_CAPACITY = 200
export const SANITIZE_MEMO_CHAR_BUDGET = 4_000_000
export const SANITIZE_MEMO_ENTRY_CHAR_LIMIT = 1_000_000

function slotOf(defer: boolean, hideAll: boolean): number {
    return (defer ? 2 : 0) + (hideAll ? 1 : 0)
}

export function createSanitizeMemo(limits: { capacity: number, charBudget: number, entryCharLimit: number }): {
    memo: SanitizeMemo
    noteImpureSkip: () => void
} {
    const { capacity, charBudget, entryCharLimit } = limits
    // Map insertion order is recency: the first key is the oldest.
    const entries = new Map<string, Entry>()
    let chars = 0
    let hits = 0
    let stores = 0
    let impureSkips = 0

    function touch(data: string, entry: Entry) {
        entries.delete(data)
        entries.set(data, entry)
    }

    function evict(keep: string) {
        while (entries.size > capacity || chars > charBudget) {
            let oldest: string | undefined
            for (const key of entries.keys()) {
                if (key !== keep) {
                    oldest = key
                    break
                }
            }
            if (oldest === undefined) {
                return
            }
            chars -= entries.get(oldest)!.size
            entries.delete(oldest)
        }
    }

    const memo: SanitizeMemo = {
        lookup(data, defer, hideAll, variant = '') {
            const entry = entries.get(data)
            const slot = slotOf(defer, hideAll)
            const output = entry?.outputs[slot]
            if (entry === undefined || output === undefined || entry.variants[slot] !== variant) {
                return undefined
            }
            hits++
            touch(data, entry)
            return output
        },
        store(data, defer, hideAll, output, variant = '') {
            const slot = slotOf(defer, hideAll)
            const entry = entries.get(data)
            if (entry === undefined) {
                const size = data.length + output.length + variant.length
                if (size > entryCharLimit) {
                    return
                }
                const outputs: (string | undefined)[] = [undefined, undefined, undefined, undefined]
                const variants = ['', '', '', '']
                outputs[slot] = output
                variants[slot] = variant
                entries.set(data, { outputs, variants, size })
                chars += size
            } else {
                const previous = entry.outputs[slot]
                const delta = output.length + variant.length - (previous === undefined ? 0 : previous.length + entry.variants[slot].length)
                if (entry.size + delta > entryCharLimit) {
                    return
                }
                entry.outputs[slot] = output
                entry.variants[slot] = variant
                entry.size += delta
                chars += delta
                touch(data, entry)
            }
            stores++
            evict(data)
        },
        clear() {
            entries.clear()
            chars = 0
        },
        stats() {
            return { entries: entries.size, chars, hits, stores, impureSkips }
        },
    }
    return { memo, noteImpureSkip: () => { impureSkips++ } }
}

const singleton = createSanitizeMemo({
    capacity: SANITIZE_MEMO_CAPACITY,
    charBudget: SANITIZE_MEMO_CHAR_BUDGET,
    entryCharLimit: SANITIZE_MEMO_ENTRY_CHAR_LIMIT,
})

export const sanitizeMemoLookup = singleton.memo.lookup
export const sanitizeMemoStore = singleton.memo.store
export const noteSanitizeMemoImpureSkip = singleton.noteImpureSkip

/** Empties the memo. It does not touch the purity record, which lives with the hooks in `parser.svelte.ts`. */
export function clearSanitizeMemo(): void {
    singleton.memo.clear()
}

export function sanitizeMemoStatsForTests(): SanitizeMemoStats {
    return singleton.memo.stats()
}
