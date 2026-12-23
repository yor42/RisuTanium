// @vitest-environment node
/**
 * The arguments of the delete and create suggestions. The real parse, the real list parse and the real `loreAddValues` run;
 * only the stores are doubles. E5-T19: a seed is accepted only if the lorebook add path accepts the same entry.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import type { character } from 'src/ts/storage/database.svelte'
import { LORE_VALUE_ARGS, parseListArgs } from '../irisListProposal'
import { deleteFactsOf, parseCreateArgs, parseDeleteArgs, TRASH_DAYS } from '../irisLifecycleProposal'
import { partsOf } from 'src/ts/process/utility/conversations/irisCards'

const refusalOf = (args: unknown): string => {
    const parsed = parseCreateArgs(args)
    if (!('error' in parsed)) throw new Error('expected a refusal')
    return parsed.error
}

describe('parseCreateArgs', () => {
    test('a name alone is a create; description, greeting and the seed default to empty', () => {
        expect(parseCreateArgs({ name: 'Mira' })).toEqual({ ok: true, parsed: { name: 'Mira', desc: '', firstMessage: '', lore: [] } })
    })

    test('the name is required, one line, at most 200 characters; any other top-level key is refused', () => {
        for (const bad of [{}, { name: '' }, { name: '  ' }, { name: 'a\nb' }, { name: 'x'.repeat(201) }, { name: 3 }]) {
            expect(parseCreateArgs(bad), JSON.stringify(bad)).toMatchObject({ ok: false })
        }
        for (const key of ['id', 'triggerscript', 'additionalAssets', 'lowLevelAccess', 'nope']) {
            expect(refusalOf({ name: 'M', [key]: 'x' }), key).toContain(`"${key}" cannot be suggested`)
        }
    })

    test('an empty lorebook is no seed (E2); more than ten entries is refused with its own count text', () => {
        expect(parseCreateArgs({ name: 'M', lorebook: [] })).toMatchObject({ ok: true, parsed: { lore: [] } })
        expect(refusalOf({ name: 'M', lorebook: Array.from({ length: 11 }, () => ({ comment: 'c' })) })).toContain('at most 10 lorebook entries')
        expect(refusalOf({ name: 'M', lorebook: 'x' })).toContain('"lorebook" must be a list')
    })

    test('T19 structural and misspelt keys are refused by the seed key text', () => {
        for (const key of ['op', 'index', 'name', 'before', 'ref', 'folder', 'secondkey', 'insertorder']) {
            const error = refusalOf({ name: 'M', lorebook: [{ [key]: key === 'folder' ? null : 'x' }] })
            expect(error, key).toContain(`Lorebook entry 1: "${key}" cannot be set here`)
        }
    })

    test('T19 a seed the lorebook add path refuses is refused with that path\'s coupling and key texts', () => {
        const cases: Array<[Record<string, unknown>, string]> = [
            [{ useRegex: true, selective: true }, 'regex keys cannot also be selective'],
            [{ useRegex: true, alwaysActive: true }, 'regex keys cannot also be always active'],
            [{ useRegex: true, keys: ['/(/'] }, 'does not compile'],
            [{ useRegex: true, secondaryKeys: ['/(/'] }, 'does not compile'],
            [{ keys: ['a,b'] }, 'cannot contain a comma'],
        ]
        for (const [entry, text] of cases) {
            const error = refusalOf({ name: 'M', lorebook: [entry] })
            expect(error, JSON.stringify(entry)).toContain(text)
            expect(error).toContain('Lorebook entry 1')
            // The list parse accepts the entry; the refusal comes from the add path's own `loreAddValues`.
            const added = parseListArgs('globalLore', { changes: [{ op: 'add', ...entry }] }, { chaId: 'x', name: 'x' })
            expect(added.ok).toBe(true)
        }
    })

    test('T19 an accepted seed maps secondaryKeys and insertOrder as the add path does', () => {
        const parsed = parseCreateArgs({ name: 'M', lorebook: [{ comment: 'c', keys: ['a', 'b'], secondaryKeys: ['x'], insertOrder: 5, content: 'body' }] })
        expect(parsed).toEqual({
            ok: true,
            parsed: {
                name: 'M', desc: '', firstMessage: '',
                lore: [{ comment: 'c', key: 'a,b', secondkey: 'x', content: 'body', alwaysActive: false, selective: false, insertorder: 5, useRegex: false }],
            },
        })
    })

    test('the seed argument names are the value names of the lorebook change', () => {
        expect(LORE_VALUE_ARGS).toEqual(['comment', 'keys', 'secondaryKeys', 'content', 'alwaysActive', 'selective', 'insertOrder', 'useRegex'])
    })
})

describe('parseDeleteArgs', () => {
    test('only an optional id is accepted', () => {
        expect(parseDeleteArgs({})).toEqual({ ok: true, id: '' })
        expect(parseDeleteArgs(undefined)).toEqual({ ok: true, id: '' })
        expect(parseDeleteArgs({ id: 'abc' })).toEqual({ ok: true, id: 'abc' })
        expect(parseDeleteArgs({ id: 3 })).toMatchObject({ ok: false })
        expect(parseDeleteArgs({ name: 'x' })).toMatchObject({ ok: false })
    })
})

describe('what a card carries', () => {
    test('parts of a delete are empty and those of a create count the seed', () => {
        expect(partsOf('iris-propose-character-delete', {})).toEqual({})
        expect(partsOf('iris-propose-character-create', { name: 'M', lorebook: [{}, {}] })).toEqual({ lore: 2 })
        expect(partsOf('iris-propose-character-create', { name: 'M' })).toEqual({ lore: 0 })
    })

    test('the delete facts are the live name, the chat count and the referenced assets', async () => {
        const slot = { chaId: 'a', name: 'Ann', chats: [{}, {}], image: 'img.png', additionalAssets: [['a', 'a.png', 'x']] } as unknown as character
        const facts = await deleteFactsOf(slot)
        expect(facts).toMatchObject({ name: 'Ann', chats: 2 })
        expect(facts.assets).toBeGreaterThanOrEqual(1)
    })

    test('T15 hash-named assets, the shape the app\'s asset writer produces, count with the literal ones', async () => {
        const hashed = `assets/${'ab'.repeat(32)}.png`
        const other = `assets/${'cd'.repeat(32)}.webp`
        const slot = { chaId: 'a', name: 'Ann', chats: [], image: hashed, additionalAssets: [['a', other, 'png'], ['b', 'literal.png', 'png']] } as unknown as character
        const facts = await deleteFactsOf(slot)
        expect(facts.assets).toBe(3)
    })
    test('the trash holds a character for 30 days', () => {
        expect(TRASH_DAYS).toBe(30)
    })
})
