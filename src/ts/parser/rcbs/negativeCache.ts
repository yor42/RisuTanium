// The negative cache: templates the engine path refused for a reason that does not change between two parses, so the
// next parse of the same text for the same owner goes straight to the fork. It is module memory only and bounded; it
// lasts until reload or the test-only reset in `parser/rapidcbs.ts`, and nothing about it is persisted.
import { CACHEABLE_KINDS, type RefusalKind } from './refusal'

const CAPACITY = 256

const entries = new Map<string, true>()

// FNV-1a over UTF-16 code units, kept to 53 bits so the value is an exact double. The 64-bit state is two 32-bit lanes
// and the prime 2^40 + 0x1b3 is applied lane by lane.
export function fnv1a53(text: string): number {
    let hi = 0xcbf29ce4
    let lo = 0x84222325
    for (let i = 0; i < text.length; i++) {
        lo = (lo ^ text.charCodeAt(i)) >>> 0
        const loProduct = lo * 0x1b3
        const hiProduct = hi * 0x1b3 + Math.floor(loProduct / 4294967296) + (lo & 0xffffff) * 256
        lo = loProduct % 4294967296
        hi = hiProduct % 4294967296
    }
    return (hi & 0x1fffff) * 4294967296 + lo
}

// `flags` is the four bits `flagsOf` in `parser/rapidcbs.ts` passes (`rmVar`, `runVar`, `visualize`, `tokenizeAccurate`),
// so renders of one text under different options never share an entry.
export function cacheKey(group: string, flags: string, text: string, ownerId: string): string {
    return `${group}|${flags}|${fnv1a53(text).toString(36)}|${text.length}|${ownerId}`
}

export function isCached(key: string): boolean {
    if (!entries.has(key)) {
        return false
    }
    entries.delete(key)
    entries.set(key, true)
    return true
}

export function remember(key: string, kind: RefusalKind): void {
    if (!CACHEABLE_KINDS.has(kind)) {
        return
    }
    entries.delete(key)
    entries.set(key, true)
    if (entries.size > CAPACITY) {
        const oldest = entries.keys().next()
        if (!oldest.done) {
            entries.delete(oldest.value)
        }
    }
}

export function clearCache(): void {
    entries.clear()
}

export function cacheSize(): number {
    return entries.size
}
