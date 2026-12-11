/**
 * Bookkeeping for the accessor properties wasmoon's Emscripten glue defines on the global object while a
 * `LuaFactory` is built. Each getter closes over the factory's module, so a page that only drops its factory
 * keeps the module alive through them. The target is injected, so the helper never reads `globalThis` itself.
 */

/** One accessor the build added to the target, or put over an earlier property of the same key. */
export interface AccessorRecord {
    key: string | symbol
    getter: () => unknown
    /** The descriptor the build replaced; `undefined` when the key was absent before. */
    previous: PropertyDescriptor | undefined
}

function snapshotDescriptors(target: object): Map<string | symbol, PropertyDescriptor> {
    const descriptors = new Map<string | symbol, PropertyDescriptor>()
    for (const key of Reflect.ownKeys(target)) {
        const descriptor = Object.getOwnPropertyDescriptor(target, key)
        if (descriptor) {
            descriptors.set(key, descriptor)
        }
    }
    return descriptors
}

// Own configurable accessors that are new since `before`, or whose getter differs from the one in `before`.
function diffAccessors(target: object, before: Map<string | symbol, PropertyDescriptor>): AccessorRecord[] {
    const records: AccessorRecord[] = []
    for (const [key, descriptor] of snapshotDescriptors(target)) {
        const getter = descriptor.get
        if (!getter || !descriptor.configurable) {
            continue
        }
        const previous = before.get(key)
        if (previous && previous.get === getter) {
            continue
        }
        records.push({ key, getter, previous })
    }
    return records
}

/**
 * Runs `construct`, awaits `settle`, and returns the accessors the build added to `target`.
 *
 * The glue defines its accessors synchronously inside the constructor in a browser or WebView, and after the
 * build in node. So the set taken right after `construct`, with no await in between, is used when it is not
 * empty; otherwise the set taken after `settle`. A failing `construct` or `settle` restores the set it would
 * have returned, then rethrows.
 */
export async function captureAddedAccessors<T>(
    target: object,
    construct: () => T,
    settle: (value: T) => Promise<unknown>,
): Promise<{ value: T, records: AccessorRecord[] }> {
    const before = snapshotDescriptors(target)
    let value: T
    try {
        value = construct()
    } catch (error) {
        restoreAccessors(target, diffAccessors(target, before))
        throw error
    }
    const syncSet = diffAccessors(target, before)
    try {
        await settle(value)
    } catch (error) {
        restoreAccessors(target, syncSet.length > 0 ? syncSet : diffAccessors(target, before))
        throw error
    }
    return { value, records: syncSet.length > 0 ? syncSet : diffAccessors(target, before) }
}

/**
 * Undoes `records`: a key that was absent is deleted, a replaced one gets its earlier descriptor back. A key whose
 * getter is no longer the recorded one was replaced after the build and is left alone.
 */
export function restoreAccessors(target: object, records: readonly AccessorRecord[]): void {
    for (const record of records) {
        if (Object.getOwnPropertyDescriptor(target, record.key)?.get !== record.getter) {
            continue
        }
        if (record.previous) {
            Object.defineProperty(target, record.key, record.previous)
        } else {
            Reflect.deleteProperty(target, record.key)
        }
    }
}
