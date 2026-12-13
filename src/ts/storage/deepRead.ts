/**
 * Reads every reactive source `$state.snapshot(value)` reads, without building the copy. Svelte's snapshot walks arrays by
 * `length` and index, plain objects by `Object.keys`, a `Date` by `getTime()` and any other object with a `toJSON` method
 * through that method's result; the patched proxy registers a source on each of those reads, so an effect that calls this
 * re-runs on exactly the writes the snapshot would have re-run it on. A `Map` or `Set` is iterated and its entries are not
 * entered, as in the snapshot. An object is walked once per call, so a shared node or a cycle ends the walk. The set of
 * visited objects lives for one call only.
 *
 * The one difference from the snapshot: an object of any other class is copied there through `structuredClone` and is not
 * read here at all. Chat data holds only plain objects, arrays and primitives.
 */
export function deepRead(value: unknown): void {
    walk(value, new Set<object>(), null)
}

function walk(value: unknown, seen: Set<object>, original: object | null): void {
    if (typeof value !== 'object' || value === null) {
        return
    }
    if (seen.has(value)) {
        return
    }
    if (value instanceof Map || value instanceof Set) {
        for (const entry of value) {
            void entry
        }
        return
    }
    if (Array.isArray(value)) {
        seen.add(value)
        if (original !== null) {
            seen.add(original)
        }
        for (let i = 0; i < value.length; i++) {
            const element: unknown = value[i]
            if (i in value) {
                walk(element, seen, null)
            }
        }
        return
    }
    if (Object.getPrototypeOf(value) === Object.prototype) {
        seen.add(value)
        if (original !== null) {
            seen.add(original)
        }
        const record = value as Record<string, unknown>
        for (const key of Object.keys(record)) {
            walk(record[key], seen, null)
        }
        return
    }
    if (value instanceof Date) {
        value.getTime()
        return
    }
    const toJSON = (value as { toJSON?: unknown }).toJSON
    if (typeof toJSON === 'function') {
        walk((value as { toJSON(): unknown }).toJSON(), seen, value)
    }
}
