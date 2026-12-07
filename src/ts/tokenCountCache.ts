// Count-only cache in front of a tokenizer: text -> token count, for one tokenizer
// configuration at a time. Pure: it imports nothing from the app.

export const TOKEN_COUNT_CACHE_MAX_CHARS = 8_000_000
export const TOKEN_COUNT_CACHE_MAX_ENTRIES = 50_000
export const TOKEN_COUNT_CACHE_MAX_TEXT_CHARS = 1_000_000

export type TokenCountCacheLimits = {
    maxChars: number
    maxEntries: number
    maxTextChars: number
}

type Bucket = {
    configKey: string
    map: Map<string, number>
    chars: number
}

// On a hit, count is the cached count and put does nothing. On a miss, count is 0
// and put stores the computed count in the bucket that was current at lookup time.
export type TokenCountLookup = {
    hit: boolean
    count: number
    put: (count: number) => void
}

export type TokenCountCache = {
    lookup: (configKey: string, text: string) => TokenCountLookup
    stats: () => { entries: number, chars: number }
}

// The tuple is serialised as JSON of a fixed-order array, so no field value can
// shift into a neighbouring field. null and undefined fold together, which is
// safe because the tokenizer routing treats them the same.
export function tokenCountConfigKey(fields: ReadonlyArray<string | number | boolean | null | undefined>): string {
    return JSON.stringify(fields)
}

export function createTokenCountCache(limits: Partial<TokenCountCacheLimits> = {}): TokenCountCache {
    const maxChars = limits.maxChars ?? TOKEN_COUNT_CACHE_MAX_CHARS
    const maxEntries = limits.maxEntries ?? TOKEN_COUNT_CACHE_MAX_ENTRIES
    const maxTextChars = limits.maxTextChars ?? TOKEN_COUNT_CACHE_MAX_TEXT_CHARS

    let bucket: Bucket = { configKey: '', map: new Map(), chars: 0 }
    let bucketUsed = false

    function store(target: Bucket, text: string, count: number) {
        if (text.length > maxTextChars) {
            return
        }
        const previous = target.map.get(text)
        if (previous !== undefined) {
            target.map.delete(text)
            target.chars -= text.length
        }
        target.map.set(text, count)
        target.chars += text.length
        // Map insertion order is the recency order: the first key is the oldest.
        for (const oldest of target.map.keys()) {
            if (target.chars <= maxChars && target.map.size <= maxEntries) {
                break
            }
            target.map.delete(oldest)
            target.chars -= oldest.length
        }
    }

    return {
        lookup(configKey, text) {
            if (!bucketUsed || bucket.configKey !== configKey) {
                // A configuration change drops the old bucket so it can be freed.
                bucket = { configKey, map: new Map(), chars: 0 }
                bucketUsed = true
            }
            // A miss handle writes only into the bucket current at lookup time, so a
            // count computed under an older configuration can never be filed under a newer one.
            const captured = bucket
            const found = captured.map.get(text)
            if (found !== undefined) {
                captured.map.delete(text)
                captured.map.set(text, found)
                return { hit: true, count: found, put: () => { } }
            }
            return {
                hit: false,
                count: 0,
                put(count) {
                    store(captured, text, count)
                },
            }
        },
        stats() {
            return { entries: bucket.map.size, chars: bucket.chars }
        },
    }
}
