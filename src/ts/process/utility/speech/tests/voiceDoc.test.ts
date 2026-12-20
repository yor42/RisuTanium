// @vitest-environment node

/**
 * The pure document layer: decode, encode, the own-key copy, the bounds of new values and the secret-name guard. Reproducers
 * T12 (prototype-named ids round trip through bytes) and the decode half of T7 and T13; the mutants "`{}` maps", "`v:2` reads
 * as loaded", "bounds off" and "secret guard off" turn them red.
 */
import { describe, expect, test } from 'vitest'
import {
    cloneOwn, decodeVoiceDoc, emptyVoiceDoc, encodeVoiceDoc, fieldsWithinBounds, introducedSecretLike, isValidId, mapOf, readBinding,
} from '../voiceDoc'
import { VOICE_LIMITS, type VoiceRaw } from '../voiceTypes'

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)

function loaded(text: string): VoiceRaw {
    const decoded = decodeVoiceDoc(bytesOf(text))
    if (decoded.kind !== 'loaded') {
        throw new Error(`fixture is ${decoded.kind}`)
    }
    return decoded.raw
}

describe('decodeVoiceDoc', () => {
    test('no bytes is absent', () => {
        expect(decodeVoiceDoc(null)).toEqual({ kind: 'absent' })
    })

    test.each([
        ['garbage', bytesOf('not json {'), 'bytes'],
        ['bytes that are not UTF-8', new Uint8Array([0xff, 0xfe, 0x7b, 0x7d]), 'bytes'],
        ['an array', bytesOf('[1]'), 'shape'],
        ['a number', bytesOf('5'), 'shape'],
        ['null', bytesOf('null'), 'shape'],
        ['a newer version with data', bytesOf('{"v":2,"connections":{"c":{"adapter":"x"}},"future":true}'), 'version'],
        ['no version', bytesOf('{"connections":{}}'), 'version'],
        ['a map that is not an object', bytesOf('{"v":1,"profiles":[]}'), 'shape'],
    ])('%s is unreadable', (_name, bytes, why) => {
        expect(decodeVoiceDoc(bytes)).toEqual({ kind: 'unreadable', why })
    })

    test('a v1 file without maps reads with empty maps and keeps every unknown member at every level', () => {
        const text = '{"v":1,"newTop":{"a":[1,{"b":2}]},"connections":{"c1":{"adapter":"x","extra":{"k":1},"settings":{"deep":{"n":[1]}}}},'
            + '"profiles":{"p1":{"connectionId":"c1","future":"f"}},"bindings":{"a1":{"mode":"manual","quickChat":"manual","content":"conversation","unk":1}}}'
        const raw = loaded(text)
        expect(JSON.parse(JSON.stringify(raw))).toEqual(JSON.parse(text))
        const bare = loaded('{"v":1}')
        expect(Object.keys(bare)).toEqual(['v', 'connections', 'profiles', 'bindings'])
    })

    test('encode then decode keeps a document byte for byte', () => {
        const text = '{"v":1,"connections":{"c1":{"adapter":"x"}},"profiles":{},"bindings":{}}'
        expect(new TextDecoder().decode(encodeVoiceDoc(loaded(text)))).toBe(text)
    })
})

describe('prototype-named ids (T12)', () => {
    const text = '{"v":1,"connections":{"__proto__":{"adapter":"a"}},"profiles":{"constructor":{"connectionId":"__proto__"},"__proto__":{"connectionId":"c"}},'
        + '"bindings":{"__proto__":{"mode":"manual","quickChat":"manual","content":"conversation"},"toString":{"mode":"off","quickChat":"off","content":"selection"}}}'

    test('own keys named like prototype members survive decode, clone and encode', () => {
        const raw = loaded(text)
        expect(Object.keys(mapOf(raw, 'connections'))).toEqual(['__proto__'])
        expect(Object.keys(mapOf(raw, 'profiles'))).toEqual(['constructor', '__proto__'])
        expect(Object.keys(mapOf(raw, 'bindings'))).toEqual(['__proto__', 'toString'])
        const again = cloneOwn(raw) as VoiceRaw
        expect(new TextDecoder().decode(encodeVoiceDoc(again))).toBe(text)
        expect(Object.getPrototypeOf(mapOf(again, 'bindings'))).toBeNull()
        expect(({} as Record<string, unknown>).adapter).toBeUndefined()
        expect(({} as Record<string, unknown>).connectionId).toBeUndefined()
    })

    test('a naive copy loses the key, which is why the document is copied by own keys', () => {
        const naive: Record<string, unknown> = {}
        naive['__proto__'] = { adapter: 'a' }
        expect(Object.keys(naive)).toEqual([])
    })
})

describe('bounds of new values (T13)', () => {
    test('an id is 1 to 128 well-formed units without control characters', () => {
        expect(isValidId('a')).toBe(true)
        expect(isValidId('x'.repeat(128))).toBe(true)
        expect(isValidId('x'.repeat(129))).toBe(false)
        expect(isValidId('')).toBe(false)
        expect(isValidId('a\u0000')).toBe(false)
        expect(isValidId('a\u007f')).toBe(false)
        expect(isValidId('\ud800')).toBe(false)
        expect(isValidId('😀')).toBe(true)
        expect(isValidId(5)).toBe(false)
    })

    test.each([
        ['label', { label: 'x'.repeat(80) }, { label: 'x'.repeat(81) }],
        ['voice', { voice: 'x'.repeat(200) }, { voice: 'x'.repeat(201) }],
        ['language', { language: 'x'.repeat(35) }, { language: 'x'.repeat(36) }],
    ])('profile %s is bounded', (_name, within, beyond) => {
        expect(fieldsWithinBounds('profile', within)).toBe(true)
        expect(fieldsWithinBounds('profile', beyond)).toBe(false)
    })

    test('credentialRef is 64 units of letters, digits and . _ : -', () => {
        expect(fieldsWithinBounds('connection', { credentialRef: 'a'.repeat(64) })).toBe(true)
        expect(fieldsWithinBounds('connection', { credentialRef: 'a'.repeat(65) })).toBe(false)
        expect(fieldsWithinBounds('connection', { credentialRef: 'has space' })).toBe(false)
        expect(fieldsWithinBounds('connection', { credentialRef: '' })).toBe(false)
        expect(fieldsWithinBounds('connection', { credentialRef: 'vault:key-1.a_b' })).toBe(true)
    })

    test('settings are JSON of at most 4 KB serialized', () => {
        const filler = (size: number) => ({ text: 'x'.repeat(size) })
        const exact = VOICE_LIMITS.settingsBytes - '{"text":""}'.length
        expect(fieldsWithinBounds('profile', { settings: filler(exact) })).toBe(true)
        expect(fieldsWithinBounds('profile', { settings: filler(exact + 1) })).toBe(false)
        expect(fieldsWithinBounds('profile', { settings: { n: Number.NaN } })).toBe(false)
    })

    test('a binding takes only its enums, and null or undefined fields are not judged', () => {
        expect(fieldsWithinBounds('binding', { mode: 'loud' })).toBe(false)
        expect(fieldsWithinBounds('binding', { selection: 'x' })).toBe(false)
        expect(fieldsWithinBounds('binding', { content: 'selection', selection: 'off', mode: 'streaming' })).toBe(true)
        expect(fieldsWithinBounds('binding', { profileId: null, selection: undefined })).toBe(true)
    })

    test('a stored binding with a bad enum reads malformed and stays in the document', () => {
        const raw = loaded('{"v":1,"bindings":{"a":{"mode":"loud","quickChat":"manual","content":"conversation"}}}')
        expect(readBinding(mapOf(raw, 'bindings').a)).toBeNull()
        expect(JSON.stringify(raw)).toContain('"loud"')
    })
})

describe('secret-name guard (T13)', () => {
    const before = loaded('{"v":1,"connections":{"c1":{"adapter":"x","apiKey":"stored"}},"profiles":{},"bindings":{}}')

    test.each(['apiKey', 'token', 'Secret', 'pass_word', 'Authorization', 'bearer', 'cookie', 'X-API-KEY'])('a newly added %s member is refused', (name) => {
        const after = cloneOwn(before) as VoiceRaw
        const connection = mapOf(after, 'connections').c1 as Record<string, unknown>
        connection[name] = 'v'
        expect(introducedSecretLike(null, after).length).toBeGreaterThan(0)
    })

    test('a member nested in settings counts, an id that looks like a secret does not, and credentialRef is allowed', () => {
        const added = loaded('{"v":1,"connections":{"api-key-1":{"adapter":"x","credentialRef":"vault:1","settings":{"nested":{"authToken":"v"}}}},"profiles":{},"bindings":{}}')
        expect(introducedSecretLike(null, added)).toEqual(['/connections/api-key-1/settings/nested/authToken'])
        const plain = loaded('{"v":1,"connections":{"api-key-1":{"adapter":"x","credentialRef":"vault:1"}},"profiles":{},"bindings":{"token":{}}}')
        expect(introducedSecretLike(null, plain)).toEqual([])
    })

    test('a member the stored file already carried at the same path is kept', () => {
        const after = cloneOwn(before) as VoiceRaw
        expect(introducedSecretLike(before, after)).toEqual([])
        expect(introducedSecretLike(emptyVoiceDoc(), after)).toEqual(['/connections/c1/apiKey'])
    })
})
