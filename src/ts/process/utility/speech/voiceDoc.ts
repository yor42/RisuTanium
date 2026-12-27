import {
    VOICE_CONTENTS, VOICE_FORMAT_VERSION, VOICE_LEVELS, VOICE_LIMITS,
    type VoiceBinding, type VoiceConnection, type VoiceContent, type VoiceLevel, type VoiceProfile, type VoiceRaw,
} from './voiceTypes'
import { styleChoiceOf } from './voiceStyles'

/**
 * Pure decode, encode and shape reading of the voice file. Nothing here touches a store or the page.
 *
 * The reader never throws and never judges a member it does not know: every level of the file keeps unknown members, a
 * malformed entry reads as malformed but stays in the raw document, and a file this build cannot read (bytes that are not
 * UTF-8 JSON, another shape, a newer `v`) is reported as unreadable so that the caller keeps its bytes. Every map is a
 * prototype-less object, so an id such as `__proto__` is an ordinary key; no code here assigns by `out[key] = value`.
 *
 * The bounds and the secret-name guard judge only what a write adds. A stored file beyond a bound, or one carrying a
 * secret-like member a newer build wrote, still reads and is kept as stored (MC-350).
 */

export type VoiceDecoded =
    | { kind: 'absent' }
    | { kind: 'loaded', raw: VoiceRaw }
    | { kind: 'unreadable', why: 'bytes' | 'shape' | 'version' }

const MAP_MEMBERS = ['connections', 'profiles', 'bindings'] as const
const MAX_DEPTH = 32
const SECRET_FRAGMENTS: readonly string[] = ['key', 'token', 'secret', 'password', 'authoriz', 'bearer', 'cookie']
const CREDENTIAL_REF = /^[A-Za-z0-9._:-]+$/

export function isPlain(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

export function hasOwn(target: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(target, key)
}

export function emptyMap(): Record<string, unknown> {
    return Object.create(null) as Record<string, unknown>
}

/**
 * A deep copy with prototype-less objects, so a parsed `__proto__` member stays a plain own key. The copy has no depth bound
 * and uses no recursion (an explicit stack), so a stored member of any depth is carried in full and a deep file cannot
 * overflow the call stack; the copy never truncates. The input is JSON-shaped (a parsed file or a validated patch), so it has
 * no cycles.
 */
export function cloneOwn(value: unknown): unknown {
    const make = (source: unknown): unknown => Array.isArray(source) ? [] : isPlain(source) ? emptyMap() : source
    const root = make(value)
    if (root === value) {
        return value
    }
    const stack: Array<{ from: unknown, to: unknown }> = [{ from: value, to: root }]
    for (let top = stack.pop(); top !== undefined; top = stack.pop()) {
        const { from, to } = top
        if (Array.isArray(from)) {
            const target = to as unknown[]
            for (const item of from) {
                const copy = make(item)
                target.push(copy)
                if (copy !== item) {
                    stack.push({ from: item, to: copy })
                }
            }
        } else {
            const source = from as Record<string, unknown>
            const target = to as Record<string, unknown>
            for (const key of Object.keys(source)) {
                const copy = make(source[key])
                setOwn(target, key, copy)
                if (copy !== source[key]) {
                    stack.push({ from: source[key], to: copy })
                }
            }
        }
    }
    return root
}

/** A new empty v1 document. */
export function emptyVoiceDoc(): VoiceRaw {
    const doc = emptyMap()
    setOwn(doc, 'v', VOICE_FORMAT_VERSION)
    for (const member of MAP_MEMBERS) {
        setOwn(doc, member, emptyMap())
    }
    return doc
}

export function decodeVoiceDoc(bytes: Uint8Array | null): VoiceDecoded {
    if (bytes === null) {
        return { kind: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { kind: 'unreadable', why: 'bytes' }
    }
    if (!isPlain(data)) {
        return { kind: 'unreadable', why: 'shape' }
    }
    if (data.v !== VOICE_FORMAT_VERSION) {
        return { kind: 'unreadable', why: 'version' }
    }
    for (const member of MAP_MEMBERS) {
        if (hasOwn(data, member) && !isPlain(data[member])) {
            return { kind: 'unreadable', why: 'shape' }
        }
    }
    const raw = cloneOwn(data) as VoiceRaw
    for (const member of MAP_MEMBERS) {
        if (!hasOwn(raw, member)) {
            setOwn(raw, member, emptyMap())
        }
    }
    return { kind: 'loaded', raw }
}

export function encodeVoiceDoc(raw: VoiceRaw): Uint8Array {
    return new TextEncoder().encode(JSON.stringify(raw))
}

/** The id map `member` of a loaded raw document; a missing or malformed member reads as an empty map. */
export function mapOf(raw: VoiceRaw, member: typeof MAP_MEMBERS[number]): Record<string, unknown> {
    const map = hasOwn(raw, member) ? raw[member] : undefined
    return isPlain(map) ? map : emptyMap()
}

/** The entry stored under exactly `id`, or undefined; an inherited name never counts. */
export function entryOf(map: Record<string, unknown>, id: string): unknown {
    return hasOwn(map, id) ? map[id] : undefined
}

export function defaultProfileOf(raw: VoiceRaw): string | null {
    const stored = hasOwn(raw, 'defaultProfileId') ? raw.defaultProfileId : undefined
    return typeof stored === 'string' && stored !== '' ? stored : null
}

function nonEmpty(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

/** A connection that names an adapter; anything else reads as malformed. The stored object is returned, unknown members included. */
export function readConnection(value: unknown): VoiceConnection | null {
    return isPlain(value) && nonEmpty(value.adapter) ? value as VoiceConnection : null
}

export function readProfile(value: unknown): VoiceProfile | null {
    return isPlain(value) && nonEmpty(value.connectionId) ? value as VoiceProfile : null
}

function isLevel(value: unknown): value is VoiceLevel {
    return typeof value === 'string' && (VOICE_LEVELS as readonly string[]).includes(value)
}

function isContent(value: unknown): value is VoiceContent {
    return typeof value === 'string' && (VOICE_CONTENTS as readonly string[]).includes(value)
}

/** A binding whose three enums are valid. `selection` and `profileId` are judged by the resolver, in order. */
export function readBinding(value: unknown): VoiceBinding | null {
    if (!isPlain(value) || !isLevel(value.mode) || !isLevel(value.quickChat) || !isContent(value.content)) {
        return null
    }
    return value as VoiceBinding
}

export function levelRank(level: VoiceLevel): number {
    return VOICE_LEVELS.indexOf(level)
}

// ---- bounds of what a write adds ----

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function wellFormed(text: string): boolean {
    return !LONE_SURROGATE.test(text)
}

/** 1 to 128 UTF-16 units, well-formed, no control characters. */
export function isValidId(id: unknown): id is string {
    return typeof id === 'string' && id.length >= 1 && id.length <= VOICE_LIMITS.idUnits
        && wellFormed(id) && !/[\u0000-\u001f\u007f]/.test(id)
}

function isJson(value: unknown, depth = 0): boolean {
    if (depth > MAX_DEPTH) {
        return false
    }
    if (value === null || typeof value === 'string' || typeof value === 'boolean') {
        return true
    }
    if (typeof value === 'number') {
        return Number.isFinite(value)
    }
    if (Array.isArray(value)) {
        return value.every((item) => isJson(item, depth + 1))
    }
    return isPlain(value) && Object.keys(value).every((key) => isJson(value[key], depth + 1))
}

function boundedString(value: unknown, max: number): boolean {
    return typeof value === 'string' && value.length <= max && wellFormed(value)
}

function settingsOk(value: unknown): boolean {
    return isJson(value) && new TextEncoder().encode(JSON.stringify(value)).length <= VOICE_LIMITS.settingsBytes
}

/**
 * Whether the fields a write sets are within bounds; fields set to `undefined` or `null` (keep, remove) are not judged.
 * `kind` names the entry the fields belong to.
 */
export function fieldsWithinBounds(kind: 'connection' | 'profile' | 'binding', fields: Record<string, unknown>): boolean {
    for (const name of Object.keys(fields)) {
        const value = fields[name]
        if (value === undefined || value === null) {
            continue
        }
        if (name === 'settings') {
            if (kind !== 'binding' && !settingsOk(value)) {
                return false
            }
        } else if (name === 'label') {
            if (!boundedString(value, VOICE_LIMITS.label)) {
                return false
            }
        } else if (name === 'voice' && kind === 'profile') {
            if (!boundedString(value, VOICE_LIMITS.voice)) {
                return false
            }
        } else if (name === 'language' && kind === 'profile') {
            if (!boundedString(value, VOICE_LIMITS.language)) {
                return false
            }
        } else if (name === 'credentialRef' && kind === 'connection') {
            if (typeof value !== 'string' || value.length < 1 || value.length > VOICE_LIMITS.credentialRef || !CREDENTIAL_REF.test(value)) {
                return false
            }
        } else if (name === 'adapter' && kind === 'connection') {
            if (!isValidId(value)) {
                return false
            }
        } else if ((name === 'connectionId' && kind === 'profile') || (name === 'profileId' && kind === 'binding')) {
            if (!isValidId(value)) {
                return false
            }
        } else if (kind === 'binding' && (name === 'mode' || name === 'quickChat')) {
            if (!isLevel(value)) {
                return false
            }
        } else if (kind === 'binding' && name === 'content') {
            if (!isContent(value)) {
                return false
            }
        } else if (kind === 'binding' && name === 'selection') {
            if (value !== 'off' && value !== 'device-default' && value !== 'profile') {
                return false
            }
        } else if (kind === 'binding' && name === 'style') {
            if (styleChoiceOf(value) === null) {
                return false
            }
        } else if (kind === 'binding' && name === 'styleText') {
            if (!boundedString(value, VOICE_LIMITS.styleText)) {
                return false
            }
        } else if (kind === 'binding' && name === 'speakingMotion') {
            if (typeof value !== 'boolean') {
                return false
            }
        } else if (!isJson(value)) {
            return false
        }
    }
    return true
}

// ---- secret-name guard ----

export function isSecretLikeName(name: string): boolean {
    if (name === 'credentialRef') {
        return false
    }
    const flat = name.toLowerCase().replace(/[^a-z0-9]/g, '')
    return SECRET_FRAGMENTS.some((fragment) => flat.includes(fragment))
}

function walkSecret(value: unknown, path: string, out: string[], depth: number, idKeys: boolean): void {
    if (depth > MAX_DEPTH) {
        out.push(`${path}/<too-deep>`)
        return
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => walkSecret(item, `${path}/${index}`, out, depth + 1, false))
        return
    }
    if (!isPlain(value)) {
        return
    }
    for (const key of Object.keys(value)) {
        const here = `${path}/${key}`
        if (!idKeys && isSecretLikeName(key)) {
            out.push(here)
        }
        const top = depth === 0 && (MAP_MEMBERS as readonly string[]).includes(key)
        walkSecret(value[key], here, out, depth + 1, top)
    }
}

/**
 * The secret-like member paths `after` has that `before` did not. The keys of `connections`, `profiles` and `bindings` are ids
 * and are not judged. A member the stored file already had at the same path stays (MC-350); only names are judged, never values.
 */
export function introducedSecretLike(before: VoiceRaw | null, after: VoiceRaw): string[] {
    const stored = new Set<string>()
    if (before !== null) {
        const paths: string[] = []
        walkSecret(before, '', paths, 0, false)
        paths.forEach((path) => stored.add(path))
    }
    const added: string[] = []
    walkSecret(after, '', added, 0, false)
    return added.filter((path) => !stored.has(path))
}
