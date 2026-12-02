/**
 * The character write tools on live data: duplicate and missing entries are refused instead of guessed,
 * every call writes all its fields or none, `alwaysActive` keeps the keys, delete-asset reports what still
 * names the asset, characters are matched by chaId first, a refused call marks nothing for save and stored
 * arrays are copies. Drives the real `CharacterHandler` with a user-call context, as a Playground call does.
 *
 * Titles beginning "guard:" pin behaviour that passes before and after the change.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'

vi.mock(import('katex'), () => ({}))
vi.mock(import('src/ts/lite'), () => ({}))

vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    return {
        DBState: { db: { characters: [], modules: [], enabledModules: [] } },
        selIdState: { selId: 0 },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import { DBState } from 'src/ts/stores.svelte'
import type { character, Database } from 'src/ts/storage/database.svelte'
import type { RPCToolCallContent } from '../../mcplib'
import { CharacterHandler } from '../characters'
import { userWriteContext } from './writeAuthoritySupport'
import { RISUACCESS_WRITE_TOOLS } from '../approvalBinding'

type Entry = Record<string, unknown>

const lore = (comment: string, content: string, extra: Entry = {}): Entry => ({
    comment, content, key: '', alwaysActive: false, secondkey: '', selective: false, insertorder: 100, mode: 'normal', ...extra,
})
const regex = (comment: string, inn: string, extra: Entry = {}): Entry => ({
    comment, in: inn, out: 'out', type: 'editdisplay', flag: '', ableFlag: true, ...extra,
})

function installDb(): void {
    const c1 = {
        chaId: 'c1', name: 'Alice', type: 'character', desc: 'old desc', firstMessage: 'hi', alternateGreetings: ['g1'],
        globalLore: [lore('dup', 'one'), lore('dup', 'two'), lore('solo', 'x', { key: 'a,b' })],
        customscript: [regex('dup', 'one'), regex('dup', 'two'), regex('solo', 'x')],
        additionalAssets: [['dup', 'p1', 'png'], ['dup', 'p2', 'png'], ['pic', 'p3', 'png']],
        chats: [{ id: 'chat', message: [], note: '', name: '', localLore: [] }], chatPage: 0,
        triggerscript: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code: 'print("old")' }] }],
    }
    DBState.db = { characters: [c1], modules: [], enabledModules: [] } as unknown as Database
}

const chars = () => DBState.db.characters as unknown as Array<Record<string, unknown> & { globalLore: Entry[], customscript: Entry[], additionalAssets: string[][] }>
const text = (result: RPCToolCallContent[] | null) => (result ?? []).map((part) => ('text' in part ? part.text : '')).join('\n')
const snapshot = () => JSON.stringify(DBState.db)

async function run(tool: string, args: Record<string, unknown>, ctx = userWriteContext()) {
    return text(await new CharacterHandler().handle(tool, args, ctx))
}

beforeEach(() => {
    installDb()
})

const DUP_ROWS: Array<[string, Record<string, unknown>]> = [
    ['risu-set-character-lorebook', { id: 'c1', name: 'dup', content: 'new' }],
    ['risu-delete-character-lorebook', { id: 'c1', name: 'dup' }],
    ['risu-set-character-regex-scripts', { id: 'c1', name: 'dup', out: 'new' }],
    ['risu-delete-character-regex-scripts', { id: 'c1', name: 'dup' }],
    ['risu-delete-character-additional-assets', { id: 'c1', assetName: 'dup' }],
]

describe('R1: duplicate names are refused, index selects one', () => {
    test.each(DUP_ROWS)('%s: two entries named dup give an Error and change nothing', async (tool, args) => {
        const before = snapshot()
        expect(await run(tool, args)).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('R1b: index 1 edits the second entry only', async () => {
        const result = await run('risu-set-character-lorebook', { id: 'c1', name: 'dup', content: 'new', index: 1 })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0].globalLore.map((e) => e.content)).toEqual(['one', 'new', 'x'])
    })

    test('R1b guard: index 0 of the regex list deletes the first entry only', async () => {
        const result = await run('risu-delete-character-regex-scripts', { id: 'c1', name: 'dup', index: 0 })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0].customscript.map((e) => e.in)).toEqual(['two', 'x'])
    })
})

describe('R2: a typo is refused, create adds', () => {
    test('a lorebook name that does not exist is an Error and adds no entry', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-lorebook', { id: 'c1', name: 'tyop', content: 'new' })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('a regex name that does not exist is an Error and adds no script', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-regex-scripts', { id: 'c1', name: 'tyop', in: 'a' })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('R2b guard: create adds a lorebook entry with the defaults and stores neither create nor index', async () => {
        const result = await run('risu-set-character-lorebook', { id: 'c1', name: 'fresh', content: 'c', keys: ['k1', 'k2'], create: true })

        expect(result).not.toMatch(/^Error/)
        const entry = chars()[0].globalLore[3]
        expect(entry).toEqual({ key: 'k1,k2', content: 'c', comment: 'fresh', alwaysActive: false, secondkey: '', selective: false, insertorder: 100, mode: 'normal' })
    })

    test('G2c guard: an existing unique entry is updated in place', async () => {
        const result = await run('risu-set-character-lorebook', { id: 'c1', name: 'solo', content: 'edited' })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0].globalLore[2].content).toBe('edited')
        expect(chars()[0].globalLore).toHaveLength(3)
    })
})

describe('R3 and T2: info writes are all or none', () => {
    test('a bad field after a good one writes nothing', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-info', { id: 'c1', data: { description: 'changed', bogus: 1 } })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('T2: an invalid LAST field writes nothing', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-info', { id: 'c1', data: { name: 'N', description: 'D', alternateGreetings: 'not an array' } })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('a key named like an Object.prototype member is refused and never stored', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-info', { id: 'c1', data: { constructor: 'x' } })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
        expect(Object.keys(chars()[0])).not.toContain('constructor')
    })

    test('guard: a valid call writes every field', async () => {
        const result = await run('risu-set-character-info', { id: 'c1', data: { name: 'Bob', description: 'D', greeting: 'G', backgroundEmbedding: 'B', replaceGlobalNote: 'R', alternateGreetings: ['x', 'y'] } })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0]).toMatchObject({ name: 'Bob', desc: 'D', firstMessage: 'G', backgroundHTML: 'B', replaceGlobalNote: 'R', alternateGreetings: ['x', 'y'] })
    })
})

describe('R4: alwaysActive keeps the keys', () => {
    test('setting alwaysActive true leaves key as it was', async () => {
        const result = await run('risu-set-character-lorebook', { id: 'c1', name: 'solo', alwaysActive: true })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0].globalLore[2]).toMatchObject({ alwaysActive: true, key: 'a,b' })
    })
})

describe('R5: delete-asset reports what still names the asset', () => {
    test('references in character fields are listed and chats are said not to be checked', async () => {
        chars()[0].desc = 'see {{asset::pic}} here'
        chars()[0].globalLore[0].content = '{{img::PIC}}'

        const result = await run('risu-delete-character-additional-assets', { id: 'c1', assetName: 'pic' })

        expect(result).not.toMatch(/^Error/)
        expect(result).toContain('desc')
        expect(result).toContain('globalLore[0].content')
        expect(result).toContain('Chat messages were not checked')
        expect(chars()[0].additionalAssets.map((a) => a[0])).toEqual(['dup', 'dup'])
    })
})

describe('R7: set-lua needs code', () => {
    test('a call with no code is an Error and the Lua stays', async () => {
        const before = snapshot()
        expect(await run('risu-set-character-lua-script', { id: 'c1' })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('guard: an empty code clears the Lua', async () => {
        const result = await run('risu-set-character-lua-script', { id: 'c1', code: '' })

        expect(result).not.toMatch(/^Error/)
        expect((chars()[0].triggerscript as Array<{ effect: Array<{ code: string }> }>)[0].effect[0].code).toBe('')
    })
})

describe('R8: invalid values are refused before anything is written', () => {
    const rows: Array<[string, string, Record<string, unknown>]> = [
        ['alternateGreetings as a string', 'risu-set-character-info', { id: 'c1', data: { alternateGreetings: 'hi' } }],
        ['regex type outside the six', 'risu-set-character-regex-scripts', { id: 'c1', name: 'solo', type: 'bogus' }],
        ['regex pattern that does not compile', 'risu-set-character-regex-scripts', { id: 'c1', name: 'solo', in: '(' }],
        ['regex flags that cannot combine', 'risu-set-character-regex-scripts', { id: 'c1', name: 'solo', ableFlag: true, flag: 'uv' }],
        ['keys as a string, with content', 'risu-set-character-lorebook', { id: 'c1', name: 'solo', content: 'c', keys: 'a' }],
    ]

    test.each(rows)('%s', async (_label, tool, args) => {
        const before = snapshot()
        expect(await run(tool, args)).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })
})

describe('R9: characters are matched by chaId first and duplicates are refused', () => {
    test('a chaId match wins over another character that carries the same text as its name', async () => {
        DBState.db.characters = [
            { chaId: 'c2', name: 'X', type: 'character', desc: 'first' },
            { chaId: 'X', name: 'A', type: 'character', desc: 'second' },
        ] as unknown as character[]

        const result = await run('risu-set-character-info', { id: 'X', data: { description: 'changed' } })

        expect(result).not.toMatch(/^Error/)
        expect((DBState.db.characters as unknown as Array<{ desc: string }>).map((c) => c.desc)).toEqual(['first', 'changed'])
    })

    test('two characters with the same name are refused', async () => {
        DBState.db.characters = [
            { chaId: 'a', name: 'Bob', type: 'character', desc: 'one' },
            { chaId: 'b', name: 'Bob', type: 'character', desc: 'two' },
        ] as unknown as character[]
        const before = snapshot()

        expect(await run('risu-set-character-info', { id: 'Bob', data: { description: 'changed' } })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })
})

describe('T3: a refused call on a warm character marks nothing for save', () => {
    test('an entry that is not found leaves the per-call touched set empty', async () => {
        const ctx = userWriteContext()

        expect(await run('risu-delete-character-lorebook', { id: 'c1', name: 'missing' }, ctx)).toMatch(/^Error/)
        expect([...ctx.touched]).toEqual([])
    })

    test('guard: a write that applies marks the character', async () => {
        const ctx = userWriteContext()

        expect(await run('risu-set-character-lorebook', { id: 'c1', name: 'solo', content: 'edited' }, ctx)).not.toMatch(/^Error/)
        expect([...ctx.touched]).toEqual(['c1'])
    })
})

describe('T4: stored arrays are copies of the call arguments', () => {
    test('changing the argument array afterwards does not change the character', async () => {
        const greetings = ['a', 'b']

        await run('risu-set-character-info', { id: 'c1', data: { alternateGreetings: greetings } })
        greetings.push('mutated')

        expect(chars()[0].alternateGreetings).toEqual(['a', 'b'])
    })
})

describe('R13-n: a handler called with no write authority refuses (new-rule guard)', () => {
    const validArgs: Record<string, Record<string, unknown>> = {
        'risu-set-character-info': { id: 'c1', data: { name: 'N', description: 'x', greeting: 'G', backgroundEmbedding: 'B', replaceGlobalNote: 'R', alternateGreetings: ['x', 'y'] } },
        'risu-set-character-lorebook': { id: 'c1', name: 'solo', content: 'x' },
        'risu-delete-character-lorebook': { id: 'c1', name: 'solo' },
        'risu-set-character-regex-scripts': { id: 'c1', name: 'solo', out: 'x' },
        'risu-delete-character-regex-scripts': { id: 'c1', name: 'solo' },
        'risu-delete-character-additional-assets': { id: 'c1', assetName: 'pic' },
        'risu-set-character-lua-script': { id: 'c1', code: 'x' },
    }

    test('guard: the table covers every character write tool', async () => {
        const names = new CharacterHandler().getTools().map((tool) => tool.name).filter((name) => RISUACCESS_WRITE_TOOLS.has(name))
        expect(names.sort()).toEqual(Object.keys(validArgs).sort())
    })

    test.each(Object.entries(validArgs))('%s with no authority answers NOT_APPROVED and writes nothing', async (tool, args) => {
        const before = snapshot()
        const ctx = { touched: new Set<string>() }

        const result = text(await new CharacterHandler().handle(tool, args, ctx))

        expect(result).toMatch(/^Error: this change was not approved/)
        expect(snapshot()).toBe(before)
    })
})
