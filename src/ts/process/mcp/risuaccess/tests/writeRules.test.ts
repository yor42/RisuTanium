/**
 * The pure rules of the 13 write tools: argument shape, caps, entry addressing, character matching, regex
 * merge checks and asset references. Unit tests; nothing here touches the database.
 */
import { describe, test, expect } from 'vitest'
import {
    ASSET_TAGS, MAX_TOTAL_UNITS, addressEntry, assetReferenceNote, assetReferences, checkArgsObject, entryFingerprint,
    loreDisplayName, matchCharacters, parseWriteArgs, regexMergeProblem,
} from '../writeRules'

const ERR = /^Error/

/** The refusal text of a result, or '' when it succeeded (the unions do not narrow on `ok` without strict mode). */
function errorOf(result: { ok: boolean }): string {
    return 'error' in result ? String(result.error) : ''
}

function refused(tool: string, args: unknown): string {
    const result = parseWriteArgs(tool, args)
    expect(result.ok).toBe(false)
    return errorOf(result)
}

describe('parseWriteArgs: shape', () => {
    test('a valid call of each tool family parses', () => {
        expect(parseWriteArgs('risu-set-character-info', { id: '', data: { name: 'N', alternateGreetings: ['a'] } }).ok).toBe(true)
        expect(parseWriteArgs('risu-set-module-info', { id: 'm', data: { enabled: false, customModuleToggle: '' } }).ok).toBe(true)
        expect(parseWriteArgs('risu-set-character-lorebook', { id: 'c', name: 'n', content: '', keys: [], alwaysActive: true, create: true }).ok).toBe(true)
        expect(parseWriteArgs('risu-set-module-regex-script', { id: 'm', name: 'n', in: 'a', out: 'b', type: 'edittrans', index: 0 }).ok).toBe(true)
        expect(parseWriteArgs('risu-delete-character-additional-assets', { id: 'c', assetName: 'a', index: 2 }).ok).toBe(true)
        expect(parseWriteArgs('risu-set-character-lua-script', { id: 'c', code: '' }).ok).toBe(true)
    })

    test.each([
        ['null', null], ['array', []], ['string', 'x'], ['class instance', new (class Foo {})()],
    ])('arguments that are %s are refused', (_label, args) => {
        expect(checkArgsObject(args)).toMatch(ERR)
        expect(refused('risu-set-character-lua-script', args)).toMatch(ERR)
    })

    test('a null-prototype object is plain', () => {
        const args = Object.assign(Object.create(null), { id: 'c', code: 'x' })
        expect(parseWriteArgs('risu-set-character-lua-script', args).ok).toBe(true)
    })

    test('unknown keys are refused, prototype-chain names and undefined-valued ones included', () => {
        for (const key of ['constructor', 'toString', 'bogus']) {
            expect(refused('risu-set-character-lua-script', { id: 'c', code: 'x', [key]: 1 })).toMatch(ERR)
            expect(refused('risu-set-character-info', { id: 'c', data: { name: 'x', [key]: 'v' } })).toMatch(ERR)
        }
        const proto = JSON.parse('{"id":"c","code":"x","__proto__":{"a":1}}')
        expect(refused('risu-set-character-lua-script', proto)).toMatch(ERR)
        expect(refused('risu-set-character-lua-script', { id: 'c', code: 'x', bogus: undefined })).toMatch(ERR)
    })

    test('a known key holding undefined counts as absent', () => {
        expect(refused('risu-set-character-lua-script', { id: 'c', code: undefined })).toMatch(/"code" is required/)
        const ok = parseWriteArgs('risu-set-character-lorebook', { id: 'c', name: 'n', content: undefined })
        expect(ok.ok && 'content' in ok.args).toBe(false)
    })

    test('required fields: id may be empty, the rest may not be missing', () => {
        expect(refused('risu-set-character-lorebook', { name: 'n' })).toMatch(/"id" is required/)
        expect(refused('risu-set-character-lorebook', { id: 'c' })).toMatch(/"name" is required/)
        expect(refused('risu-delete-character-additional-assets', { id: 'c' })).toMatch(/"assetName" is required/)
        expect(refused('risu-set-character-info', { id: 'c' })).toMatch(/"data" is required/)
        expect(refused('risu-set-character-info', { id: 'c', data: {} })).toMatch(/at least one field/)
        expect(refused('risu-set-character-info', { id: 'c', data: { name: undefined } })).toMatch(/at least one field/)
        expect(refused('risu-set-module-lua-script', { id: 'm' })).toMatch(/"code" is required/)
    })

    test('types are strict', () => {
        expect(refused('risu-set-character-info', { id: 'c', data: { alternateGreetings: 'hi' } })).toMatch(/array of strings/)
        expect(refused('risu-set-character-info', { id: 'c', data: { alternateGreetings: ['a', 3] } })).toMatch(/item 1/)
        expect(refused('risu-set-character-info', { id: 'c', data: { alternateGreetings: [, 'a'] } })).toMatch(/item 0/)
        expect(refused('risu-set-module-info', { id: 'm', data: { enabled: 'no' } })).toMatch(/true or false/)
        expect(refused('risu-set-module-info', { id: 'm', data: { enabled: 1 } })).toMatch(/true or false/)
        expect(refused('risu-set-character-lorebook', { id: 'c', name: 'n', keys: 'a' })).toMatch(/array of strings/)
        expect(refused('risu-set-character-lorebook', { id: 'c', name: 'n', alwaysActive: 'yes' })).toMatch(/true or false/)
        expect(refused('risu-set-character-lorebook', { id: 7, name: 'n' })).toMatch(/"id" must be a string/)
        for (const index of [-1, 1.5, NaN, Infinity, '1', Number.MAX_SAFE_INTEGER + 2]) {
            expect(refused('risu-delete-character-lorebook', { id: 'c', name: 'n', index })).toMatch(/"index"/)
        }
    })

    test('lowLevelAccess has its own refusal and the module info fields are an allow-list', () => {
        expect(refused('risu-set-module-info', { id: 'm', data: { lowLevelAccess: true } })).toMatch(/lowLevelAccess cannot be changed through this tool/)
        expect(refused('risu-set-module-info', { id: 'm', data: { bogus: 1, name: 'N' } })).toMatch(ERR)
        expect(refused('risu-set-character-info', { id: 'c', data: { enabled: true } })).toMatch(ERR)
    })

    test('the regex stage is one of the six', () => {
        expect(refused('risu-set-character-regex-scripts', { id: 'c', name: 'n', type: 'bogus' })).toMatch(/"type" must be one of/)
        for (const type of ['editinput', 'editoutput', 'editprocess', 'editdisplay', 'edittrans', 'disabled']) {
            expect(parseWriteArgs('risu-set-character-regex-scripts', { id: 'c', name: 'n', type }).ok).toBe(true)
        }
    })

    test('create with an empty name is refused', () => {
        expect(refused('risu-set-character-lorebook', { id: 'c', name: '', create: true })).toMatch(ERR)
    })

    test('a tool outside the 13 is refused', () => {
        expect(refused('risu-get-character-info', { id: 'c' })).toMatch(ERR)
    })

    test('a throwing getter becomes an error, not a throw', () => {
        const args = { id: 'c', get code(): string { throw new Error('x') } }
        expect(refused('risu-set-character-lua-script', args)).toMatch(/^Error: the call could not be checked: x/)
    })
})

describe('parseWriteArgs: caps', () => {
    test('one string over 2,000,000 units is refused; exactly 2,000,000 passes', () => {
        expect(parseWriteArgs('risu-set-character-lua-script', { id: 'c', code: 'a'.repeat(2_000_000) }).ok).toBe(true)
        expect(refused('risu-set-character-lua-script', { id: 'c', code: 'a'.repeat(2_000_001) })).toMatch(ERR)
    })

    test('more than 10,000 array items are refused', () => {
        expect(refused('risu-set-character-lorebook', { id: 'c', name: 'n', keys: new Array(10_001).fill('k') })).toMatch(/10,000/)
    })

    test('the aggregate cap counts every string and array item together', () => {
        const big = 'a'.repeat(1_900_000)
        const ok = { id: 'c', data: { description: big, greeting: big, backgroundEmbedding: big, replaceGlobalNote: 'a'.repeat(300_000) } }
        expect(parseWriteArgs('risu-set-character-info', ok).ok).toBe(true)
        const over = { id: 'c', data: { description: big, greeting: big, backgroundEmbedding: big, replaceGlobalNote: big, alternateGreetings: [big, big] } }
        expect(refused('risu-set-character-info', over)).toBe(
            `Error: the call carries ${(1 + 1.9e6 * 6).toLocaleString('en-US')} characters in total; the limit is ${MAX_TOTAL_UNITS.toLocaleString('en-US')}.`)
    })
})

describe('addressEntry', () => {
    const named = (comment: string, content = 'x') => ({ comment, content })
    const label = 'Lorebook entry'

    test('a unique name resolves; an index selects among duplicates', () => {
        const list = [named('a'), named('dup'), named('dup')]
        expect(addressEntry(list, loreDisplayName, label, { name: 'a', canCreate: true })).toEqual({ ok: true, kind: 'existing', index: 0 })
        const many = addressEntry(list, loreDisplayName, label, { name: 'dup', canCreate: true })
        expect(many).toMatchObject({ ok: false })
        expect(errorOf(many)).toMatch(/^Error: 2 entries are named "dup" \(indices 1, 2\); pass index/)
        expect(addressEntry(list, loreDisplayName, label, { name: 'dup', index: 2, canCreate: true })).toEqual({ ok: true, kind: 'existing', index: 2 })
    })

    test('an index must exist and carry the name', () => {
        const list = [named('a'), named('b')]
        const out = addressEntry(list, loreDisplayName, label, { name: 'a', index: 5, canCreate: true })
        expect(errorOf(out)).toMatch(/index 5 does not exist/)
        const wrong = addressEntry(list, loreDisplayName, label, { name: 'a', index: 1, canCreate: true })
        expect(errorOf(wrong)).toMatch(/at index 1 is "b", not "a"/)
    })

    test('not found asks for create where the tool can create, and says nothing about it for a delete', () => {
        const set = addressEntry([named('a')], loreDisplayName, label, { name: 'typo', canCreate: true })
        expect(errorOf(set)).toMatch(/not found; pass create: true to add one/)
        const del = addressEntry([named('a')], loreDisplayName, label, { name: 'typo', canCreate: false })
        expect(errorOf(del)).toMatch(/not found\./)
    })

    test('create adds only when the name is free and carries neither index nor newName', () => {
        const list = [named('a')]
        expect(addressEntry(list, loreDisplayName, label, { name: 'fresh', create: true, canCreate: true })).toEqual({ ok: true, kind: 'create' })
        for (const bad of [{ name: 'a' }, { name: '' }, { name: 'z', index: 0 }, { name: 'z', newName: 'q' }]) {
            const out = addressEntry(list, loreDisplayName, label, { ...bad, create: true, canCreate: true })
            expect(out.ok).toBe(false)
            expect(errorOf(out)).toMatch(ERR)
        }
        const exists = addressEntry(list, loreDisplayName, label, { name: 'a', create: true, canCreate: true })
        expect(errorOf(exists)).toMatch(/already exists at index 0; omit create to update it/)
    })

    test('a newName that collides with another entry is refused', () => {
        const list = [named('a'), named('b')]
        const out = addressEntry(list, loreDisplayName, label, { name: 'a', newName: 'b', canCreate: true })
        expect(errorOf(out)).toMatch(/"b" already exists at index 1/)
        expect(addressEntry(list, loreDisplayName, label, { name: 'a', newName: 'a', canCreate: true })).toEqual({ ok: true, kind: 'existing', index: 0 })
    })

    test('N5: an entry whose display name throws never matches and does not block the list', () => {
        const broken = { comment: '', content: null } as unknown as { comment: string, content: string }
        const noContent = { comment: '' } as unknown as { comment: string, content: string }
        const list = [broken, noContent, named('target')]
        expect(addressEntry(list, loreDisplayName, label, { name: 'target', canCreate: true })).toEqual({ ok: true, kind: 'existing', index: 2 })
        const missing = addressEntry(list, loreDisplayName, label, { name: 'missing', canCreate: true })
        expect(errorOf(missing)).toMatch(/the entries at indices 0, 1 could not be read/)
        const single = addressEntry([broken, named('target')], loreDisplayName, label, { name: 'missing', canCreate: true })
        expect(errorOf(single)).toMatch(/index 0 could not be read/)
        const there = addressEntry([broken], loreDisplayName, label, { name: 'x', index: 0, canCreate: true })
        expect(errorOf(there)).toMatch(/an entry that could not be read/)
    })

    test('a numeric content does not throw: unnamed entries with the same hashed name are duplicates', () => {
        const a = { comment: '', content: 5 } as unknown as { comment: string, content: string }
        const b = { comment: '', content: 6 } as unknown as { comment: string, content: string }
        const name = loreDisplayName(a)
        expect(loreDisplayName(b)).toBe(name)
        const out = addressEntry([a, b], loreDisplayName, label, { name, canCreate: true })
        expect(errorOf(out)).toMatch(/2 entries are named/)
    })

    test('the fingerprint changes with any stored field', () => {
        const entry = { comment: 'a', content: 'x' }
        const before = entryFingerprint(entry)
        expect(entryFingerprint({ ...entry, content: 'y' })).not.toBe(before)
        expect(entryFingerprint({ ...entry })).toBe(before)
    })
})

describe('matchCharacters', () => {
    test('a sole chaId match wins over a name match elsewhere', () => {
        const list = [{ chaId: 'c2', name: 'X' }, { chaId: 'X', name: 'A' }]
        expect(matchCharacters(list, 'X')).toEqual({ ok: true, index: 1 })
    })

    test('with no chaId match a sole name match wins', () => {
        expect(matchCharacters([{ chaId: 'a', name: 'Bob' }, { chaId: 'b', name: 'Ann' }], 'Ann')).toEqual({ ok: true, index: 1 })
    })

    test('several matches in either pass are refused with their chaIds', () => {
        const byName = matchCharacters([{ chaId: 'a', name: 'Bob' }, { chaId: 'b', name: 'Bob' }], 'Bob')
        expect(byName).toEqual({ ok: false, error: 'Error: Several characters match "Bob": "Bob" (chaId a), "Bob" (chaId b). Use the chaId.' })
        const byId = matchCharacters([{ chaId: 'same', name: 'A' }, { chaId: 'same', name: 'B' }], 'same')
        expect(byId.ok).toBe(false)
    })

    test('nothing matched is an error-less miss', () => {
        expect(matchCharacters([{ chaId: 'a', name: 'A' }], 'z')).toEqual({ ok: false, error: null })
    })
})

describe('regexMergeProblem', () => {
    test('a call that sets no pattern field does not recheck a stored bad pattern', () => {
        expect(regexMergeProblem({ in: '(', flag: '', ableFlag: true }, { })).toBeNull()
    })

    test('a new pattern that does not compile is refused', () => {
        expect(regexMergeProblem(null, { in: '(', create: true })).toMatch(/^Error: The pattern "\(" does not compile/)
    })

    test('flags that cannot combine are refused on the merged entry', () => {
        expect(regexMergeProblem({ in: 'a', flag: '', ableFlag: false }, { flag: 'uv', ableFlag: true })).toMatch(ERR)
    })

    test('a stored pattern that breaks the merge is named as stored', () => {
        expect(regexMergeProblem({ in: '(', flag: '', ableFlag: true }, { ableFlag: false })).toMatch(/^Error: The stored pattern "\("/)
    })

    test('empty find and cbs-first pass', () => {
        expect(regexMergeProblem(null, { in: '', create: true })).toBeNull()
        expect(regexMergeProblem(null, { in: '(', flag: '<cbs>', ableFlag: true })).toBeNull()
    })
})

describe('asset references', () => {
    test('G4: the tag list is pinned', () => {
        expect([...ASSET_TAGS]).toEqual(['raw', 'path', 'img', 'image', 'video', 'audio', 'bgm', 'bg', 'asset', 'video-img'])
    })

    test('every scanned field and tag is found, case-insensitively, and other names are not', () => {
        const char = {
            desc: 'a {{asset::pic}} b',
            firstMessage: '{{IMG::PIC}}',
            backgroundHTML: '{{video-img::pic}}',
            alternateGreetings: ['none', '{{raw::pic}}'],
            globalLore: [{ content: '{{bgm::other}}' }, { content: '{{path::pic}}' }],
            customscript: [{ out: '{{audio::Pic}}' }],
            systemPrompt: '{{bg::picture}}',
        }
        expect(assetReferences(char, 'pic')).toEqual([
            'desc', 'firstMessage', 'backgroundHTML', 'alternateGreetings[1]', 'globalLore[1].content', 'customscript[0].out',
        ])
    })

    test('the note lists the fields and always says chats were not checked', () => {
        expect(assetReferenceNote([])).toBe('No references to it were found in the character fields. Chat messages were not checked.')
        expect(assetReferenceNote(['desc'])).toBe('It is still referenced in: desc. Chat messages were not checked.')
    })
})
