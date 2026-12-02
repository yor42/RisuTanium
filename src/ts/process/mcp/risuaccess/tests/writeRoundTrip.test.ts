/**
 * Every write tool's result survives the real save encoder and decoder with exactly the keys upstream stores:
 * an entry the tool creates carries today's default shape, and `create`, `index` and `data` never reach the
 * stored character or module. Drives the real handlers with a user-call context and `RisuSaveEncoder`.
 *
 * Every row is a compatibility guard: it passes before and after the change.
 */
import { describe, test, expect, vi } from 'vitest'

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
import type { Database } from 'src/ts/storage/database.svelte'
import { decodeRisuSave, type toSaveType } from 'src/ts/storage/risuSave'
import { RisuSaveEncoder } from 'src/ts/storage/tests/risuSaveEncoder'
import { CharacterHandler } from '../characters'
import { ModuleHandler } from '../modules'
import { userWriteContext } from './writeAuthoritySupport'

type Entry = Record<string, unknown>
type Stored = { characters?: Entry[], modules?: Entry[] }

const LORE_KEYS = ['alwaysActive', 'comment', 'content', 'insertorder', 'key', 'mode', 'secondkey', 'selective']
const REGEX_KEYS = ['ableFlag', 'comment', 'flag', 'in', 'out', 'type']

const lore = (comment: string): Entry => ({
    comment, content: 'old', key: '', alwaysActive: false, secondkey: '', selective: false, insertorder: 100, mode: 'normal',
})
const regex = (comment: string): Entry => ({ comment, in: 'old', out: 'old', type: 'editdisplay', flag: '', ableFlag: true })
const lua = () => [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code: 'print("old")' }] }]

function installDb(): Database {
    const db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        enabledModules: [],
        characterOrder: ['c1'],
        characters: [{
            chaId: 'c1', name: 'Alice', type: 'character', chatPage: 0, desc: 'old desc', firstMessage: 'hi',
            chats: [{ id: 'chat', message: [], note: '', name: '', localLore: [] }],
            globalLore: [lore('keep')], customscript: [regex('keep')], additionalAssets: [['pic', 'p', 'png']], triggerscript: lua(),
        }],
        modules: [{
            id: 'm1', name: 'Module', description: 'old desc', lorebook: [lore('keep')], regex: [regex('keep')], trigger: lua(),
        }],
    } as unknown as Database
    DBState.db = db
    return db
}

type Row = { tool: string, args: Entry, check: (stored: Stored) => void }

const storedChar = (stored: Stored): Entry => (stored.characters ?? []).find((c) => c.chaId === 'c1') as Entry
const storedModule = (stored: Stored): Entry => (stored.modules ?? []).find((m) => m.id === 'm1') as Entry
const sortedKeys = (entry: unknown): string[] => Object.keys(entry as Entry).sort()

const CHARACTER_ROWS: Row[] = [
    {
        tool: 'risu-set-character-info',
        args: { id: 'c1', data: { name: 'Renamed', description: 'new desc' } },
        check: (stored) => {
            expect(storedChar(stored)).toMatchObject({ name: 'Renamed', desc: 'new desc' })
            expect(storedChar(stored)).not.toHaveProperty('data')
        },
    },
    {
        tool: 'risu-set-character-lorebook',
        args: { id: 'c1', name: 'fresh', content: 'c', keys: ['k1', 'k2'], create: true },
        check: (stored) => {
            const list = storedChar(stored).globalLore as Entry[]
            expect(sortedKeys(list[1])).toEqual(LORE_KEYS)
            expect(list[1]).toMatchObject({ comment: 'fresh', content: 'c', key: 'k1,k2' })
        },
    },
    {
        tool: 'risu-set-character-lorebook',
        args: { id: 'c1', name: 'keep', content: 'edited', index: 0 },
        check: (stored) => {
            const list = storedChar(stored).globalLore as Entry[]
            expect(list).toHaveLength(1)
            expect(sortedKeys(list[0])).toEqual(LORE_KEYS)
            expect(list[0].content).toBe('edited')
        },
    },
    {
        tool: 'risu-delete-character-lorebook',
        args: { id: 'c1', name: 'keep' },
        check: (stored) => expect(storedChar(stored).globalLore).toEqual([]),
    },
    {
        tool: 'risu-set-character-regex-scripts',
        args: { id: 'c1', name: 'fresh', in: 'a', out: 'b', create: true },
        check: (stored) => {
            const list = storedChar(stored).customscript as Entry[]
            expect(sortedKeys(list[1])).toEqual(REGEX_KEYS)
            expect(list[1]).toMatchObject({ comment: 'fresh', in: 'a', out: 'b' })
        },
    },
    {
        tool: 'risu-delete-character-regex-scripts',
        args: { id: 'c1', name: 'keep' },
        check: (stored) => expect(storedChar(stored).customscript).toEqual([]),
    },
    {
        tool: 'risu-delete-character-additional-assets',
        args: { id: 'c1', assetName: 'pic' },
        check: (stored) => expect(storedChar(stored).additionalAssets).toEqual([]),
    },
    {
        tool: 'risu-set-character-lua-script',
        args: { id: 'c1', code: 'print("new")' },
        check: (stored) => {
            const trigger = (storedChar(stored).triggerscript as Array<{ effect: Entry[] }>)[0]
            expect(trigger.effect[0]).toEqual({ type: 'triggerlua', code: 'print("new")' })
        },
    },
]

const MODULE_ROWS: Row[] = [
    {
        tool: 'risu-set-module-info',
        args: { id: 'm1', data: { name: 'Renamed', description: 'new desc' } },
        check: (stored) => {
            expect(storedModule(stored)).toMatchObject({ name: 'Renamed', description: 'new desc' })
            expect(storedModule(stored)).not.toHaveProperty('data')
        },
    },
    {
        tool: 'risu-set-module-lorebook',
        args: { id: 'm1', name: 'fresh', content: 'c', keys: ['k1'], create: true },
        check: (stored) => {
            const list = storedModule(stored).lorebook as Entry[]
            expect(sortedKeys(list[1])).toEqual(LORE_KEYS)
            expect(list[1]).toMatchObject({ comment: 'fresh', content: 'c', key: 'k1' })
        },
    },
    {
        tool: 'risu-delete-module-lorebook',
        args: { id: 'm1', name: 'keep' },
        check: (stored) => expect(storedModule(stored).lorebook).toEqual([]),
    },
    {
        tool: 'risu-set-module-regex-script',
        args: { id: 'm1', name: 'fresh', in: 'a', out: 'b', create: true },
        check: (stored) => {
            const list = storedModule(stored).regex as Entry[]
            expect(sortedKeys(list[1])).toEqual(REGEX_KEYS)
            expect(list[1]).toMatchObject({ comment: 'fresh', in: 'a', out: 'b' })
        },
    },
    {
        tool: 'risu-delete-module-regex-script',
        args: { id: 'm1', name: 'keep' },
        check: (stored) => expect(storedModule(stored).regex).toEqual([]),
    },
    {
        tool: 'risu-set-module-lua-script',
        args: { id: 'm1', code: 'print("new")' },
        check: (stored) => {
            const trigger = (storedModule(stored).trigger as Array<{ effect: Entry[] }>)[0]
            expect(trigger.effect[0]).toEqual({ type: 'triggerlua', code: 'print("new")' })
        },
    },
]

/** Runs `tool` on the installed data, saves it the way the app does and decodes what was stored. */
async function writeAndReload(handler: CharacterHandler | ModuleHandler, tool: string, args: Entry): Promise<Stored> {
    const db = installDb()
    const encoder = new RisuSaveEncoder()
    await encoder.init(structuredClone(db) as Database, { compression: false })

    const result = await handler.handle(tool, structuredClone(args), userWriteContext())
    expect((result as Array<{ text?: string }>)[0].text).toMatch(/^Successfully/)

    const tracker: toSaveType = {
        character: ['c1'], chat: [], botPreset: false, modules: true, loadouts: false, plugins: false, pluginCustomStorage: false,
    }
    await encoder.set(structuredClone(DBState.db) as Database, tracker)
    return await decodeRisuSave(new Uint8Array(encoder.encode()!)) as unknown as Stored
}

describe('G3: each write tool stores exactly the upstream shape through the save round trip', () => {
    test.each(CHARACTER_ROWS)('$tool $args.name', async ({ tool, args, check }) => {
        check(await writeAndReload(new CharacterHandler(), tool, args))
    })

    test.each(MODULE_ROWS)('$tool $args.name', async ({ tool, args, check }) => {
        check(await writeAndReload(new ModuleHandler(), tool, args))
    })

    test.each([...CHARACTER_ROWS, ...MODULE_ROWS])('$tool never stores create or index on any entry', async ({ tool, args }) => {
        const stored = await writeAndReload(tool.includes('module') ? new ModuleHandler() : new CharacterHandler(), tool, args)

        const text = JSON.stringify(stored)
        expect(text).not.toContain('"create"')
        expect(text).not.toContain('"index"')
    })
})
