// The asset-path walk and the character-id carriage predicate of `risutaniumCharMeta`. A leaf: it imports nothing, so the
// keep-list collectors, the `.bin` export, the avatar keep-set and the pure fast-forward delta can all share it.
//
// `isUsableCharacterId` is a copy of the one in `storage/characterIds.ts`, which imports the key rules and, through them,
// the atomic-write module; the fast-forward delta must stay free of both. `characterMetaRefs.test.ts` pins the copy to the
// original on a table of ids, so a change to the original fails that test until this copy follows.

/**
 * `assets/` + one segment of 1-128 [A-Za-z0-9_-] + `.` + 1-16 [A-Za-z0-9]: every key `saveAsset` makes for a content-hash or
 * plain id. No `g` or `y` flag: a stateful `lastIndex` would skip matches.
 *
 * A later format may place asset paths anywhere in the value, but in this form only: older builds' sweeps keep nothing else.
 */
export const CHAR_META_ASSET_PATH: RegExp = /^assets\/[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9]{1,16}$/

/**
 * Adds every string found anywhere in `value` that is in `CHAR_META_ASSET_PATH` form, whatever the value's version or shape
 * (a value this build cannot read still keeps its files). Iterative, so no depth limit applies; a node already seen is not
 * walked again, so a cyclic value ends. A value that is not an object or an array adds nothing and never throws.
 */
export function collectCharMetaAssetRefs(value: unknown, add: (path: string) => void): void {
    if (typeof value !== 'object' || value === null) {
        return
    }
    const visited = new Set<object>()
    const pending: object[] = [value]
    while (pending.length > 0) {
        const node = pending.pop() as object
        if (visited.has(node)) {
            continue
        }
        visited.add(node)
        const children: unknown[] = Array.isArray(node) ? node : Object.values(node)
        for (const child of children) {
            if (typeof child === 'string') {
                if (CHAR_META_ASSET_PATH.test(child)) {
                    add(child)
                }
            } else if (typeof child === 'object' && child !== null) {
                pending.push(child)
            }
        }
    }
}

const MAX_CHARACTER_ID_BYTES = 255

const RESERVED_BLOCK_NAMES: ReadonlySet<string> = new Set(['root', 'config', 'preset', 'modules', 'loadouts', 'plugins', 'pluginStorage', '__proto__'])

const PLAIN_ID = /^[A-Za-z0-9_-]{1,80}$/

const textEncoder = new TextEncoder()

function isWellFormedUtf16(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i)
        if (unit >= 0xD800 && unit <= 0xDBFF) {
            const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0
            if (next < 0xDC00 || next > 0xDFFF) {
                return false
            }
            i++
        } else if (unit >= 0xDC00 && unit <= 0xDFFF) {
            return false
        }
    }
    return true
}

/**
 * An id that can key a block: a non-empty string or a finite non-zero number whose text form fits the block name field, is
 * well-formed UTF-16, and is not a reserved block name. Equal to `storage/characterIds.ts`'s predicate on every input.
 */
export function isUsableCharacterId(id: unknown): id is string | number {
    if (typeof id === 'string' && PLAIN_ID.test(id)) {
        return !RESERVED_BLOCK_NAMES.has(id)
    }
    if (typeof id === 'number') {
        if (!Number.isFinite(id) || id === 0) {
            return false
        }
    } else if (typeof id !== 'string' || id === '') {
        return false
    }
    const key = String(id)
    if (!isWellFormedUtf16(key) || RESERVED_BLOCK_NAMES.has(key)) {
        return false
    }
    return textEncoder.encode(key).length <= MAX_CHARACTER_ID_BYTES
}

/**
 * The text form under which a slot's id carries a meta entry: `String(id)` for a usable id, null otherwise. Writers, the
 * `gone` check, the reconcile and the fast-forward slot sets all use this one predicate, on the raw `chaId` of the slot.
 */
export function carriedCharId(id: unknown): string | null {
    return isUsableCharacterId(id) ? String(id) : null
}
