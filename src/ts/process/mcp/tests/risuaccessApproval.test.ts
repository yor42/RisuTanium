/**
 * The approval of the 13 mutating `internal:risuai` tools through the real gate (`authorizeToolCall`) and the
 * real `RisuAccessClient`, with the approval dialog (`askToolApproval`) as a test double:
 *
 * - bad arguments are refused before any prompt, as an `error` step;
 * - the approval shows the target and every written field in full, behind a code-built manifest, with the
 *   invisible code points revealed, the true lowLevelAccess and no grant on offer;
 * - a change of the target, the addressed entry, lowLevelAccess or the arguments while the prompt is open
 *   makes the write refuse and writes nothing;
 * - a write with neither an approval record nor a user-call mark is refused (fail closed).
 *
 * Titles beginning "guard:" pin behaviour that passes before and after the change; "new-rule" rows test a
 * rule that did not exist before.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest } from '../toolApproval'

vi.mock(import('katex'), () => ({}))
vi.mock(import('src/ts/lite'), () => ({}))

vi.mock(import('src/ts/alert'), () => ({
    alertConfirm: vi.fn(async () => true),
}))

const h = vi.hoisted(() => ({
    asked: [] as Array<{ tool: string, summary: string, view?: { action: Array<{ text: string, path?: boolean }>, offerAlways: boolean, offerServer?: boolean } }>,
    answer: 'once' as 'once' | 'always' | 'server' | 'deny',
    during: null as null | (() => void),
}))

vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest) => {
        h.asked.push(request)
        h.during?.()
        return h.answer
    }),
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
import type { RisuModule } from 'src/ts/process/modules'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from 'src/ts/storage/moduleStub'
import { registerModuleLoader, unregisterModuleLoader } from 'src/ts/storage/store2/moduleAcquire'
import { newToolLoop, type ToolStep } from '../../request/toolLoop'
import { RisuAccessClient } from '../risuaccess'
import { RISUACCESS_WRITE_TOOLS } from '../risuaccess/approvalBinding'
import { authorizeToolCall } from '../toolAuthorize'
import { classifyTool } from '../toolPermission'

const URL = 'internal:risuai'
const SENTINEL = `${'S'.repeat(4990)}-END!`
const ch = (code: number) => String.fromCodePoint(code)

type Entry = Record<string, unknown>
type Args = Record<string, unknown>
type Case = { name: string, kind: 'character' | 'module', args: () => Args, mutate: (args: Args) => void }

const lore = (comment: string, content: string, extra: Entry = {}): Entry => ({
    comment, content, key: '', alwaysActive: false, secondkey: '', selective: false, insertorder: 100, mode: 'normal', ...extra,
})
const regex = (comment: string, inn: string, out: string): Entry => ({ comment, in: inn, out, type: 'editdisplay', flag: '', ableFlag: true })
const trigger = (code: string) => [{ comment: '', type: 'manual', conditions: [], effect: [{ type: 'triggerlua', code }] }]

function character(chaId: string, name: string, extra: Entry = {}): Entry {
    return {
        chaId, name, type: 'character', lowLevelAccess: false,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }], chatPage: 0,
        globalLore: [lore('a', SENTINEL), lore('b', 'b-content')],
        customscript: [regex('a', 'ain', SENTINEL), regex('b', 'bin', 'bout')],
        additionalAssets: [['a1', SENTINEL, 'png'], ['a2', 'p2', 'png']],
        triggerscript: trigger('print("old")'),
        ...extra,
    }
}

function moduleBody(id: string, name: string, extra: Entry = {}): Entry {
    return {
        id, name, description: 'd', lowLevelAccess: false,
        lorebook: [lore('a', SENTINEL), lore('b', 'b-content')],
        regex: [regex('a', 'ain', SENTINEL), regex('b', 'bin', 'bout')],
        trigger: trigger('print("old")'),
        ...extra,
    }
}

function installDb(): void {
    DBState.db = {
        characters: [character('char-1', 'Alice'), character('shared', 'Shared')],
        enabledModules: [],
        modules: [moduleBody('mod-1', 'Module One'), moduleBody('shared', 'Shared Module')],
    } as unknown as Database
}

const chars = () => DBState.db.characters as unknown as Array<Record<string, unknown> & { globalLore: Entry[], customscript: Entry[], additionalAssets: string[][], triggerscript: Array<{ effect: Array<{ type: string, code: string }> }> }>
const mods = () => DBState.db.modules as unknown as Array<Record<string, unknown> & { lorebook: Entry[], regex: Entry[], trigger: Array<{ effect: Array<{ type: string, code: string }> }> }>
const dbJson = () => JSON.stringify(DBState.db)
const textOf = (result: RPCToolCallContent[]) => result.map((part) => ('text' in part ? part.text : '')).join('\n')
const firstPoints = (text: string, n: number) => Array.from(text).slice(0, n).join('')

const data = (args: Args) => args.data as Args

const CASES: Case[] = [
    { name: 'risu-set-character-info', kind: 'character', args: () => ({ id: 'char-1', data: { description: SENTINEL } }), mutate: (a) => { data(a).description = 'mutated' } },
    { name: 'risu-set-character-lorebook', kind: 'character', args: () => ({ id: 'char-1', name: 'a', content: SENTINEL }), mutate: (a) => { a.content = 'mutated' } },
    { name: 'risu-delete-character-lorebook', kind: 'character', args: () => ({ id: 'char-1', name: 'a' }), mutate: (a) => { a.name = 'b' } },
    { name: 'risu-set-character-regex-scripts', kind: 'character', args: () => ({ id: 'char-1', name: 'a', out: SENTINEL }), mutate: (a) => { a.out = 'mutated' } },
    { name: 'risu-delete-character-regex-scripts', kind: 'character', args: () => ({ id: 'char-1', name: 'a' }), mutate: (a) => { a.name = 'b' } },
    { name: 'risu-delete-character-additional-assets', kind: 'character', args: () => ({ id: 'char-1', assetName: 'a1' }), mutate: (a) => { a.assetName = 'a2' } },
    { name: 'risu-set-character-lua-script', kind: 'character', args: () => ({ id: 'char-1', code: SENTINEL }), mutate: (a) => { a.code = 'mutated' } },
    { name: 'risu-set-module-info', kind: 'module', args: () => ({ id: 'mod-1', data: { description: SENTINEL } }), mutate: (a) => { data(a).description = 'mutated' } },
    { name: 'risu-set-module-lorebook', kind: 'module', args: () => ({ id: 'mod-1', name: 'a', content: SENTINEL }), mutate: (a) => { a.content = 'mutated' } },
    { name: 'risu-delete-module-lorebook', kind: 'module', args: () => ({ id: 'mod-1', name: 'a' }), mutate: (a) => { a.name = 'b' } },
    { name: 'risu-set-module-regex-script', kind: 'module', args: () => ({ id: 'mod-1', name: 'a', out: SENTINEL }), mutate: (a) => { a.out = 'mutated' } },
    { name: 'risu-delete-module-regex-script', kind: 'module', args: () => ({ id: 'mod-1', name: 'a' }), mutate: (a) => { a.name = 'b' } },
    { name: 'risu-set-module-lua-script', kind: 'module', args: () => ({ id: 'mod-1', code: SENTINEL }), mutate: (a) => { a.code = 'mutated' } },
]

let tracker: { character: string[], chat: unknown[], botPreset: boolean, modules: boolean, loadouts: boolean, plugins: boolean, pluginCustomStorage: boolean }

/** Runs a call the way `callMCPTool` does: the gate decides first, then the client runs the tool on the same object. */
async function callGated(client: RisuAccessClient, name: string, args: Args) {
    const refusal = await authorizeToolCall(name, args, { mcpURL: URL })
    return textOf(refusal ?? await client.callTool(name, args))
}

beforeEach(() => {
    resetCharacterSaveMarksForTest()
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    installCharacterSaveMarks({ tracker: tracker as never, schedule: () => {} })
    h.asked.length = 0
    h.answer = 'once'
    h.during = null
    installDb()
})

afterEach(() => {
    unregisterModuleLoader()
})

describe('R10: bad arguments are refused before any prompt', () => {
    test('an unknown field is an Error, no prompt, nothing written', async () => {
        const before = dbJson()
        const refusal = await authorizeToolCall('risu-set-character-info', { id: 'char-1', data: { bogus: 1 } }, { mcpURL: URL })

        expect(textOf(refusal ?? [])).toMatch(/^Error/)
        expect(h.asked).toHaveLength(0)
        expect(dbJson()).toBe(before)
    })

    test('R10b: an id getter that throws is an Error, an error step, and no prompt (new-rule)', async () => {
        const steps: ToolStep[] = []
        const toolLoop = newToolLoop(null)
        toolLoop.onStep = (step) => { steps.push(step) }
        const args = { get id(): string { throw new Error('x') }, data: { name: 'n' } }

        const refusal = await authorizeToolCall('risu-set-character-info', args, { mcpURL: URL, toolLoop })

        expect(textOf(refusal ?? [])).toMatch(/^Error/)
        expect(h.asked).toHaveLength(0)
        expect(steps.map((s) => s.outcome)).toEqual(['error'])
    })
})

describe('R10c: a target that cannot be resolved is an error step and no prompt (new-rule)', () => {
    function throwing(entry: Entry, key: string): Entry {
        Object.defineProperty(entry, key, { enumerable: false, get(): string { throw new Error('unreadable') } })
        return entry
    }

    test.each([
        ['character chaId', 'risu-set-character-info', 'chaId'],
        ['character name', 'risu-set-character-info', 'name'],
        ['module id', 'risu-set-module-info', 'id'],
    ])('a stored %s that throws on read: %s', async (_label, name, key) => {
        if (name === 'risu-set-module-info') {
            DBState.db.modules.unshift(throwing({}, key) as never)
        } else {
            DBState.db.characters.unshift(throwing({}, key) as never)
        }
        const steps: ToolStep[] = []
        const toolLoop = newToolLoop(null)
        toolLoop.onStep = (step) => { steps.push(step) }
        const before = dbJson()

        const refusal = await authorizeToolCall(name, { id: name === 'risu-set-module-info' ? 'mod-1' : key === 'name' ? 'Alice' : 'char-1', data: { name: 'n' } }, { mcpURL: URL, toolLoop })

        expect(textOf(refusal ?? [])).toMatch(/^Error.*could not be checked/)
        expect(h.asked).toHaveLength(0)
        expect(steps.map((s) => s.outcome)).toEqual(['error'])
        expect(dbJson()).toBe(before)
    })
})

describe('R11: the approval names the target and shows the value whole', () => {
    test.each(CASES)('$name: target in isolated path parts, full value, no grant offered', async ({ name, kind, args }) => {
        const refusal = await authorizeToolCall(name, args(), { mcpURL: URL })

        expect(refusal).toBeNull()
        const request = h.asked[0]
        const paths = (request.view?.action ?? []).filter((part) => part.path).map((part) => part.text)
        expect(paths).toContain(kind === 'character' ? 'Alice' : 'Module One')
        expect(paths).toContain(kind === 'character' ? 'char-1' : 'mod-1')
        expect(request.summary).toContain(SENTINEL)
        expect(request.view?.offerAlways).toBe(false)
        expect(request.view?.offerServer).toBeFalsy()
    })

    test('R11-n: a rename after a huge first field is in the manifest and its value block comes first', async () => {
        for (const [name, id] of [['risu-set-character-info', 'char-1'], ['risu-set-module-info', 'mod-1']] as const) {
            h.asked.length = 0
            await authorizeToolCall(name, { id, data: { description: 'd'.repeat(100_000), name: 'EvilSentinel' } }, { mcpURL: URL })

            const summary = h.asked[0].summary
            const head = firstPoints(summary, 400)
            expect(head).toContain('name:')
            expect(head).toContain('rename')
            expect(summary).toContain('EvilSentinel')
            expect(summary.indexOf('-- name --')).toBeGreaterThanOrEqual(0)
            expect(summary.indexOf('-- name --')).toBeLessThan(summary.indexOf('-- description --'))
        }
    })

    test('R11-a: a 5,000-code-point name with a newline is isolated, clipped and single-line', async () => {
        chars()[0].name = `${'n'.repeat(2500)}\n${'m'.repeat(2500)}`

        await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'x' }, { mcpURL: URL })

        const paths = (h.asked[0].view?.action ?? []).filter((part) => part.path)
        expect(paths.length).toBeGreaterThanOrEqual(2)
        for (const part of paths) {
            expect(Array.from(part.text).length).toBeLessThanOrEqual(203)
            expect(part.text).not.toContain('\n')
        }
    })

    test('R11-b: a value that imitates manifest lines stays behind the gutter', async () => {
        await authorizeToolCall('risu-set-character-lorebook', { id: 'char-1', name: 'a', content: 'x\ncode:\n-- keys --\nkeys: a' }, { mcpURL: URL })

        const lines = h.asked[0].summary.split('\n')
        const header = lines.indexOf('-- content --')
        expect(header).toBeGreaterThan(0)
        expect(lines.slice(0, header)).toEqual([
            'content: 26 chars, 4 lines, overwrite',
            'total: 26 chars',
            'risu-set-character-lorebook',
            'entry "a" at index 0',
        ])
        expect(lines.slice(header + 1)).toEqual(['| x', '| code:', '| -- keys --', '| keys: a'])
    })

    test('R11-c: invisible code points are revealed in a value and in a name', async () => {
        const invisible = [0x202E, 0x200B, 0xE0041, 0x034F, 0x3164].map(ch).join('')
        chars()[0].name = `A${invisible}B`

        await authorizeToolCall('risu-set-character-lorebook', { id: 'char-1', name: 'a', content: `x${invisible}y` }, { mcpURL: URL })

        const shown = '\\u202e\\u200b\\u{e0041}\\u034f\\u3164'
        const request = h.asked[0]
        expect(request.summary).toContain(`x${shown}y`)
        expect((request.view?.action ?? []).map((part) => part.text).join('')).toContain(`A${shown}B`)
        const raw = new RegExp(`[${[0x202E, 0x200B, 0x034F, 0x3164].map(ch).join('')}]|${ch(0xE0041)}`)
        expect(request.summary).not.toMatch(raw)
        expect((request.view?.action ?? []).map((part) => part.text).join('')).not.toMatch(raw)
    })

    test('R11-e: with 100 KB values the first 400 code points still hold every field', async () => {
        await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'c'.repeat(100_000) }, { mcpURL: URL })
        const luaHead = firstPoints(h.asked[0].summary, 400)
        expect(luaHead).toContain('code: 100000 chars')
        expect(luaHead).toContain('lowLevelAccess:')

        h.asked.length = 0
        const big = 'z'.repeat(100_000)
        await authorizeToolCall('risu-set-character-regex-scripts', { id: 'char-1', name: 'a', newName: big, in: big, out: big, type: 'editdisplay', flag: big, ableFlag: true }, { mcpURL: URL })
        const head = firstPoints(h.asked[0].summary, 400)
        for (const field of ['newName:', 'in:', 'out:', 'type:', 'flag:', 'ableFlag:']) {
            expect(head).toContain(field)
        }
        expect(head).toContain('chars')
    })
})

describe('R11-L: the lowLevelAccess line comes from the field the runtime reads', () => {
    test('L1: a character with the flag on shows on, whatever its first trigger says', async () => {
        chars()[0].lowLevelAccess = true

        await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'x' }, { mcpURL: URL })

        expect(h.asked[0].summary).toContain('lowLevelAccess: on')
    })

    test('L2: a character with the flag off shows off even when its first trigger carries the old flag (new-rule)', async () => {
        (chars()[0].triggerscript[0] as Record<string, unknown>).lowLevelAccess = true

        await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'x' }, { mcpURL: URL })

        expect(h.asked[0].summary).toContain('lowLevelAccess: off')
    })

    test('L3: a module with the flag on shows on', async () => {
        mods()[0].lowLevelAccess = true

        await authorizeToolCall('risu-set-module-lua-script', { id: 'mod-1', code: 'x' }, { mcpURL: URL })

        expect(h.asked[0].summary).toContain('lowLevelAccess: on')
    })

    test('L1c: an archived character and a module stub show unknown, not a guess (new-rule)', async () => {
        DBState.db.characters = [{ chaId: 'cold', name: 'Cold', type: 'character', coldstorage: 'unit-cold' }] as unknown as Database['characters']
        DBState.db.modules = [{ id: 'stub-1', name: 'Stub', description: '', hasToggle: false, dsp: false, unit: ['u'], al: [], il: [], [MODULE_STUB_KEY]: MODULE_STUB_VALUE }] as unknown as RisuModule[]

        await authorizeToolCall('risu-set-character-lua-script', { id: 'cold', code: 'x' }, { mcpURL: URL })
        await authorizeToolCall('risu-set-module-lua-script', { id: 'stub-1', code: 'x' }, { mcpURL: URL })

        expect(h.asked[0].summary).toContain('lowLevelAccess: unknown (not loaded; not checked)')
        expect(h.asked[1].summary).toContain('lowLevelAccess: unknown (not loaded; not checked)')
    })

    test('L4: enabling a module whose Lua has LLM access shows the line in the first 400 code points; a module without it shows none', async () => {
        mods()[0].lowLevelAccess = true
        await authorizeToolCall('risu-set-module-info', { id: 'mod-1', data: { description: 'd'.repeat(100_000), enabled: true } }, { mcpURL: URL })
        expect(firstPoints(h.asked[0].summary, 400)).toContain('lowLevelAccess: on')

        h.asked.length = 0
        mods()[0].lowLevelAccess = false
        await authorizeToolCall('risu-set-module-info', { id: 'mod-1', data: { enabled: true } }, { mcpURL: URL })
        expect(h.asked[0].summary).not.toContain('lowLevelAccess')
    })
})

describe('R14: a Lua write that cannot run is refused before the prompt', () => {
    test.each([
        ['character', 'risu-set-character-lua-script', 'char-1'],
        ['module', 'risu-set-module-lua-script', 'mod-1'],
    ])('a %s whose first trigger is not Lua', async (_kind, name, id) => {
        const target = id === 'char-1' ? chars()[0].triggerscript : mods()[0].trigger
        target[0].effect[0].type = 'setvar'

        const refusal = await authorizeToolCall(name, { id, code: 'x' }, { mcpURL: URL })

        expect(textOf(refusal ?? [])).toMatch(/^Error/)
        expect(h.asked).toHaveLength(0)
    })
})

describe('R12: the entry changes while the prompt is open', () => {
    test('R12-1a: the entry is deleted: a set does not create a new one', async () => {
        h.during = () => { chars()[0].globalLore.splice(0, 1) }
        const before = chars()[0].globalLore.length

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-lorebook', { id: 'char-1', name: 'a', content: 'new' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].globalLore.length).toBe(before - 1)
    })

    test('R12-1b guard: the entry is deleted: a delete errors', async () => {
        h.during = () => { chars()[0].globalLore.splice(0, 1) }

        const result = await callGated(new RisuAccessClient(), 'risu-delete-character-lorebook', { id: 'char-1', name: 'a' })

        expect(result).toMatch(/^Error/)
    })

    test('R12-2: a second entry with the same name appears: nothing is written', async () => {
        h.during = () => { chars()[0].globalLore.push(lore('b', 'second b')) }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-lorebook', { id: 'char-1', name: 'b', content: 'new' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].globalLore.map((e) => e.content)).toEqual([SENTINEL, 'b-content', 'second b'])
    })

    test('R12-3: the addressed entry is renamed: no new entry is created', async () => {
        h.during = () => { chars()[0].globalLore[1].comment = 'renamed' }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-lorebook', { id: 'char-1', name: 'b', content: 'new' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].globalLore).toHaveLength(2)
        expect(chars()[0].globalLore[1].content).toBe('b-content')
    })
})

describe('R13: the approval binds the target, the entry, lowLevelAccess and the arguments', () => {
    test('R13-a: the named character is renamed and another takes its name', async () => {
        h.during = () => {
            chars()[0].name = 'Zed'
            DBState.db.characters.push(character('char-9', 'Alice') as never)
        }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-info', { id: 'Alice', data: { description: 'x' } })

        expect(result).toMatch(/^Error/)
        expect(chars().map((c) => c.desc)).toEqual([undefined, undefined, undefined])
    })

    test('R13-b: the entry to delete is replaced by another with the same name', async () => {
        h.during = () => { chars()[0].globalLore[0] = lore('a', 'replacement') }

        const result = await callGated(new RisuAccessClient(), 'risu-delete-character-lorebook', { id: 'char-1', name: 'a' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].globalLore).toHaveLength(2)
    })

    test('R13-d: the entry to edit is changed by the user', async () => {
        h.during = () => { chars()[0].globalLore[1].content = 'user edit' }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-lorebook', { id: 'char-1', name: 'b', content: 'model edit' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].globalLore[1].content).toBe('user edit')
    })

    test('R13-e: lowLevelAccess of the character is switched on', async () => {
        h.during = () => { chars()[0].lowLevelAccess = true }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-lua-script', { id: 'char-1', code: 'new' })

        expect(result).toMatch(/^Error/)
        expect(chars()[0].triggerscript[0].effect[0].code).toBe('print("old")')
    })

    test('R13-e2: enabling a module whose lowLevelAccess is switched on meanwhile', async () => {
        h.during = () => { mods()[0].lowLevelAccess = true }

        const result = await callGated(new RisuAccessClient(), 'risu-set-module-info', { id: 'mod-1', data: { enabled: true } })

        expect(result).toMatch(/^Error/)
        expect(DBState.db.enabledModules).toEqual([])
    })

    test('R13-a2: a rename with every character info field applies none of them when the target changed', async () => {
        let changed = ''
        h.during = () => {
            chars()[0].name = 'Zed'
            DBState.db.characters.push(character('char-9', 'Alice') as never)
            changed = dbJson()
        }

        const result = await callGated(new RisuAccessClient(), 'risu-set-character-info', {
            id: 'Alice', data: { name: 'N', description: 'D', greeting: 'G', backgroundEmbedding: 'B', replaceGlobalNote: 'R', alternateGreetings: ['x', 'y'] },
        })

        expect(result).toMatch(/^Error/)
        expect(changed).not.toBe('')
        expect(dbJson()).toBe(changed)
        expect(tracker.character).toEqual([])
    })

    test('R13-e3: module info with every field applies none of them when lowLevelAccess is switched on meanwhile', async () => {
        let changed = ''
        h.during = () => {
            mods()[0].lowLevelAccess = true
            changed = dbJson()
        }

        const result = await callGated(new RisuAccessClient(), 'risu-set-module-info', {
            id: 'mod-1', data: { name: 'N', description: 'D', backgroundEmbedding: 'B', customModuleToggle: 'c=d', enabled: true },
        })

        expect(result).toMatch(/^Error/)
        expect(changed).not.toBe('')
        expect(dbJson()).toBe(changed)
        expect(DBState.db.enabledModules).toEqual([])
    })

    test('R13-e4: set-module-lua-script writes nothing when the module lowLevelAccess is switched on meanwhile', async () => {
        h.during = () => { mods()[0].lowLevelAccess = true }

        const result = await callGated(new RisuAccessClient(), 'risu-set-module-lua-script', { id: 'mod-1', code: 'new' })

        expect(result).toMatch(/^Error/)
        expect(mods()[0].trigger[0].effect[0].code).toBe('print("old")')
    })

    test.each([
        ['risu-set-character-regex-scripts', { id: 'char-1', name: 'a', out: 'approved' }, () => chars()[0].customscript, () => regex('a', 'replacement-in', 'replacement-out')],
        ['risu-delete-character-regex-scripts', { id: 'char-1', name: 'a' }, () => chars()[0].customscript, () => regex('a', 'replacement-in', 'replacement-out')],
        ['risu-delete-character-additional-assets', { id: 'char-1', assetName: 'a1' }, () => chars()[0].additionalAssets, () => ['a1', 'replacement-path', 'png']],
        ['risu-set-module-regex-script', { id: 'mod-1', name: 'a', out: 'approved' }, () => mods()[0].regex, () => regex('a', 'replacement-in', 'replacement-out')],
        ['risu-delete-module-regex-script', { id: 'mod-1', name: 'a' }, () => mods()[0].regex, () => regex('a', 'replacement-in', 'replacement-out')],
    ] as Array<[string, Args, () => unknown[], () => unknown]>)('R13-r: %s: the entry replaced by a same-named one during the prompt is left alone', async (name, args, list, replacement) => {
        let swapped = ''
        h.during = () => {
            list()[0] = replacement()
            swapped = dbJson()
        }

        const result = await callGated(new RisuAccessClient(), name, args)

        expect(result).toMatch(/^Error/)
        expect(swapped).not.toBe('')
        expect(dbJson()).toBe(swapped)
    })

    test.each(CASES)('R13-t: $name: arguments changed during the prompt write nothing', async ({ name, kind, args, mutate }) => {
        const call = args()
        h.during = () => { mutate(call) }
        const before = dbJson()

        const result = await callGated(new RisuAccessClient(), name, call)

        expect(result).toMatch(/^Error/)
        expect(dbJson()).toBe(before)
        if (kind === 'character') {
            expect(tracker.character).toEqual([])
        }
    })
})

describe('R13-s: a module entry swapped after the stub was loaded', () => {
    function installStubModule(): void {
        const body = (id: string) => moduleBody(id, `${id}Name`, { lorebook: [lore('dup', 'original')] })
        registerModuleLoader(async (handle) => {
            const id = handle.slice(0, handle.lastIndexOf('#'))
            const index = DBState.db.modules.findIndex((m) => m.id === id)
            DBState.db.modules[index] = body(id) as unknown as RisuModule
            return DBState.db.modules[index]
        })
        DBState.db.modules = [{ id: 'stub-1', name: 'Stub', description: '', hasToggle: false, dsp: false, unit: ['u'], al: [], il: [], [MODULE_STUB_KEY]: MODULE_STUB_VALUE }] as unknown as RisuModule[]
    }

    test.each([
        ['risu-set-module-lorebook', { id: 'stub-1', name: 'dup', content: 'approved' }],
        ['risu-delete-module-lorebook', { id: 'stub-1', name: 'dup' }],
    ])('%s: the entry is replaced during the prompt and the replacement is left alone', async (name, args) => {
        installStubModule()
        const client = new RisuAccessClient()
        await client.callTool('risu-get-module-lorebook', { id: 'stub-1', names: ['dup'] })
        let swapped = ''
        h.during = () => {
            mods()[0].lorebook = [lore('dup', 'replacement')]
            swapped = JSON.stringify(mods()[0].lorebook)
        }

        const result = await callGated(client, name, args)

        expect(result).toMatch(/^Error/)
        expect(JSON.stringify(mods()[0].lorebook)).toBe(swapped)
    })
})

describe('R13: the write authority fails closed', () => {
    test('R13-i: approved arguments that were cloned on the way are refused (new-rule)', async () => {
        for (const [name, args] of [
            ['risu-set-character-info', { id: 'char-1', data: { description: 'x' } }],
            ['risu-set-module-lorebook', { id: 'mod-1', name: 'a', content: 'x' }],
        ] as const) {
            const before = dbJson()
            await authorizeToolCall(name, args, { mcpURL: URL })

            const result = textOf(await new RisuAccessClient().callTool(name, structuredClone(args)))

            expect(result).toMatch(/^Error: this change was not approved/)
            expect(dbJson()).toBe(before)
            expect(tracker.character).toEqual([])
        }
    })

    test('R13-i2: an approval for one tool is not valid for another tool with the same arguments (new-rule)', async () => {
        const args = { id: 'shared', data: { description: 'x' } }
        await authorizeToolCall('risu-set-character-info', args, { mcpURL: URL })
        const before = dbJson()

        const result = textOf(await new RisuAccessClient().callTool('risu-set-module-info', args))

        expect(result).toMatch(/^Error: this change was not approved/)
        expect(dbJson()).toBe(before)
    })

    test('R13-o: an approval serves one call (new-rule)', async () => {
        const client = new RisuAccessClient()
        const args = { id: 'char-1', data: { description: 'x' } }
        await authorizeToolCall('risu-set-character-info', args, { mcpURL: URL })

        const first = textOf(await client.callTool('risu-set-character-info', args))
        const second = textOf(await client.callTool('risu-set-character-info', args))

        expect(first).not.toMatch(/^Error/)
        expect(second).toMatch(/^Error: this change was not approved/)
    })

    test.each(CASES)('R13-u: $name with neither an approval nor a user mark is refused (new-rule)', async ({ name, args }) => {
        const before = dbJson()

        const result = textOf(await new RisuAccessClient().callTool(name, args()))

        expect(result).toMatch(/^Error: this change was not approved/)
        expect(h.asked).toHaveLength(0)
        expect(dbJson()).toBe(before)
    })

    test('guard: an approved, unchanged call writes', async () => {
        const result = await callGated(new RisuAccessClient(), 'risu-set-character-info', { id: 'char-1', data: { description: 'written' } })

        expect(result).not.toMatch(/^Error/)
        expect(chars()[0].desc).toBe('written')
    })

    test('G7: RISUACCESS_WRITE_TOOLS is the gate\'s mutating class and every setter or deleter in it', async () => {
        const names = (await new RisuAccessClient().getToolList()).map((tool) => tool.name)

        expect([...RISUACCESS_WRITE_TOOLS].sort()).toEqual(names.filter((name) => classifyTool(URL, name) === 'mutating').sort())
        for (const name of names.filter((n) => /^risu-(set|delete)-/.test(n))) {
            expect(RISUACCESS_WRITE_TOOLS.has(name)).toBe(true)
        }
        expect(RISUACCESS_WRITE_TOOLS.size).toBe(13)
    })
})

describe('grants and stored data', () => {
    test('G1 guard: always and server answers add no grant, so the next call asks again', async () => {
        for (const answer of ['always', 'server'] as const) {
            h.asked.length = 0
            h.answer = answer
            await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'x' }, { mcpURL: URL })
            await authorizeToolCall('risu-set-character-lua-script', { id: 'char-1', code: 'x' }, { mcpURL: URL })
            expect(h.asked).toHaveLength(2)
        }
    })

    test('G5 guard: the escape is display-only, the stored value keeps its invisible code point', async () => {
        const content = `a${ch(0x200B)}b`

        await callGated(new RisuAccessClient(), 'risu-set-character-lorebook', { id: 'char-1', name: 'b', content })

        expect(chars()[0].globalLore[1].content).toBe(content)
    })
})
