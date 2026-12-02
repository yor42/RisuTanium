/**
 * The module write tools on live data: the same duplicate, typo, atomicity and alwaysActive rules as the
 * character tools, plus the strict set-module-info (no lowLevelAccess, typed `enabled`) and set-lua needing
 * `code`. Drives the real `ModuleHandler` with a user-call context, as a Playground call does.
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

import { DBState } from 'src/ts/stores.svelte'
import type { Database } from 'src/ts/storage/database.svelte'
import type { RPCToolCallContent } from '../../mcplib'
import { ModuleHandler } from '../modules'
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
    DBState.db = {
        characters: [],
        enabledModules: [],
        modules: [{
            id: 'm1', name: 'Module', description: 'old', lowLevelAccess: false, backgroundEmbedding: 'bg', customModuleToggle: 'a=b',
            lorebook: [lore('dup', 'one'), lore('dup', 'two'), lore('solo', 'x', { key: 'a,b' })],
            regex: [regex('dup', 'one'), regex('dup', 'two'), regex('solo', 'x')],
            trigger: [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code: 'print("old")' }] }],
        }],
    } as unknown as Database
}

type Mod = { lorebook: Entry[], regex: Entry[], lowLevelAccess: boolean, description: string, name: string, trigger: Array<{ effect: Array<{ code: string }> }> }
const mod = () => (DBState.db.modules as unknown as Mod[])[0]
const text = (result: RPCToolCallContent[] | null) => (result ?? []).map((part) => ('text' in part ? part.text : '')).join('\n')
const snapshot = () => JSON.stringify(DBState.db)

async function run(tool: string, args: Record<string, unknown>) {
    return text(await new ModuleHandler().handle(tool, args, userWriteContext()))
}

beforeEach(() => {
    installDb()
})

describe('R1: duplicate names are refused, index selects one', () => {
    const rows: Array<[string, Record<string, unknown>]> = [
        ['risu-set-module-lorebook', { id: 'm1', name: 'dup', content: 'new' }],
        ['risu-delete-module-lorebook', { id: 'm1', name: 'dup' }],
        ['risu-set-module-regex-script', { id: 'm1', name: 'dup', out: 'new' }],
        ['risu-delete-module-regex-script', { id: 'm1', name: 'dup' }],
    ]

    test.each(rows)('%s: two entries named dup give an Error and change nothing', async (tool, args) => {
        const before = snapshot()
        expect(await run(tool, args)).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('R1b: index 1 edits the second entry only', async () => {
        expect(await run('risu-set-module-lorebook', { id: 'm1', name: 'dup', content: 'new', index: 1 })).not.toMatch(/^Error/)
        expect(mod().lorebook.map((e) => e.content)).toEqual(['one', 'new', 'x'])
    })
})

describe('R2: a typo is refused, create adds', () => {
    test('an unknown lorebook name is an Error and adds nothing', async () => {
        const before = snapshot()
        expect(await run('risu-set-module-lorebook', { id: 'm1', name: 'tyop', content: 'c' })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })

    test('R2b guard: create adds a regex script with the defaults', async () => {
        expect(await run('risu-set-module-regex-script', { id: 'm1', name: 'fresh', in: 'a', out: 'b', create: true })).not.toMatch(/^Error/)
        expect(mod().regex[3]).toEqual({ comment: 'fresh', in: 'a', out: 'b', type: 'editdisplay', flag: '', ableFlag: true })
    })

    test('G2c guard: an existing unique regex script is updated in place', async () => {
        expect(await run('risu-set-module-regex-script', { id: 'm1', name: 'solo', out: 'edited' })).not.toMatch(/^Error/)
        expect(mod().regex[2].out).toBe('edited')
        expect(mod().regex).toHaveLength(3)
    })
})

describe('R4: alwaysActive keeps the keys', () => {
    test('setting alwaysActive true leaves key as it was', async () => {
        expect(await run('risu-set-module-lorebook', { id: 'm1', name: 'solo', alwaysActive: true })).not.toMatch(/^Error/)
        expect(mod().lorebook[2]).toMatchObject({ alwaysActive: true, key: 'a,b' })
    })
})

describe('R6 and R3: set-module-info is strict and all or none', () => {
    test.each([
        ['lowLevelAccess true', { lowLevelAccess: true }],
        ['enabled as a string', { enabled: 'no' }],
        ['an unknown field with a valid one', { bogus: 1, name: 'N' }],
    ])('%s is an Error and changes nothing', async (_label, data) => {
        const before = snapshot()
        expect(await run('risu-set-module-info', { id: 'm1', data })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
        expect(mod().lowLevelAccess).toBe(false)
    })

    test('the schema no longer offers lowLevelAccess', () => {
        const tool = new ModuleHandler().getTools().find((t) => t.name === 'risu-set-module-info')
        const data = (tool?.inputSchema.properties as { data: { properties: Record<string, unknown> } }).data
        expect(Object.keys(data.properties)).not.toContain('lowLevelAccess')
    })

    test('guard: valid fields are all written and enabled controls the enabled list', async () => {
        expect(await run('risu-set-module-info', { id: 'm1', data: { name: 'N', description: 'D', enabled: true } })).not.toMatch(/^Error/)
        expect(mod()).toMatchObject({ name: 'N', description: 'D' })
        expect(DBState.db.enabledModules).toEqual(['m1'])
    })
})

describe('R7: set-lua needs code', () => {
    test('a call with no code is an Error and the Lua stays', async () => {
        const before = snapshot()
        expect(await run('risu-set-module-lua-script', { id: 'm1' })).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })
})

describe('R8: invalid values are refused before anything is written', () => {
    const rows: Array<[string, string, Record<string, unknown>]> = [
        ['regex type outside the six', 'risu-set-module-regex-script', { id: 'm1', name: 'solo', type: 'bogus' }],
        ['regex pattern that does not compile', 'risu-set-module-regex-script', { id: 'm1', name: 'solo', in: '(' }],
        ['regex flags that cannot combine', 'risu-set-module-regex-script', { id: 'm1', name: 'solo', ableFlag: true, flag: 'uv' }],
        ['keys as a string, with content', 'risu-set-module-lorebook', { id: 'm1', name: 'solo', content: 'c', keys: 'a' }],
    ]

    test.each(rows)('%s', async (_label, tool, args) => {
        const before = snapshot()
        expect(await run(tool, args)).toMatch(/^Error/)
        expect(snapshot()).toBe(before)
    })
})

describe('R13-n: a handler called with no write authority refuses (new-rule guard)', () => {
    const validArgs: Record<string, Record<string, unknown>> = {
        'risu-set-module-info': { id: 'm1', data: { name: 'N', description: 'x', backgroundEmbedding: 'B', customModuleToggle: 'c=d', enabled: true } },
        'risu-set-module-lorebook': { id: 'm1', name: 'solo', content: 'x' },
        'risu-delete-module-lorebook': { id: 'm1', name: 'solo' },
        'risu-set-module-regex-script': { id: 'm1', name: 'solo', out: 'x' },
        'risu-delete-module-regex-script': { id: 'm1', name: 'solo' },
        'risu-set-module-lua-script': { id: 'm1', code: 'x' },
    }

    test('guard: the table covers every module write tool', () => {
        const names = new ModuleHandler().getTools().map((tool) => tool.name).filter((name) => RISUACCESS_WRITE_TOOLS.has(name))
        expect(names.sort()).toEqual(Object.keys(validArgs).sort())
    })

    test.each(Object.entries(validArgs))('%s with no authority answers NOT_APPROVED and writes nothing', async (tool, args) => {
        const before = snapshot()

        const result = text(await new ModuleHandler().handle(tool, args, { touched: new Set<string>() }))

        expect(result).toMatch(/^Error: this change was not approved/)
        expect(snapshot()).toBe(before)
    })
})
