/**
 * The cache `processScriptFull` (`../scripts`) shares between calls outside the prompt pass, across characters and
 * chats: a script's OUT is parsed inside the cached step and reads the chat the call runs for, so two calls with the
 * same text and scripts must not serve each other's result.
 *
 * RapidCBS is the pinned wasm; only the database, the stores, the global API, the wasm URL, the Lua edit hook and the
 * trigger engine are mocked.
 *
 * Tests titled `regression reproducer:` fail on the pre-fix base; tests titled `guard:` pass before and after.
 */
import { describe, test, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { resetWorld, wasmBytes, world, type WorldChar } from '../../parser/rcbs/tests/realEngine.test-helpers'
import type { character, customscript } from '../../storage/database.svelte'
import type { ScriptMode } from '../scripts'
import type { RunSubject } from '../chatOrigin'

vi.mock('@panpka/rapidcbs/rcbs.wasm?url', async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.wasmUrl())
vi.mock(import('../../storage/database.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.database() as unknown as typeof import('../../storage/database.svelte'))
vi.mock(import('../../globalApi.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.globalApi() as unknown as typeof import('../../globalApi.svelte'))
vi.mock(import('../../stores.svelte'), async () => (await import('../../parser/rcbs/tests/realEngine.test-helpers')).worldModules.stores() as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../scriptings'), () => ({ runLuaEditTrigger: (_char: unknown, _mode: string, data: string) => Promise.resolve(data) }) as unknown as typeof import('../scriptings'))
vi.mock(import('../triggers'), () => ({ runTrigger: () => Promise.resolve(undefined) }) as unknown as typeof import('../triggers'))

import { initRapidCBS } from '../../parser/rapidcbs'
import { selectedCharID } from '../../stores.svelte'
import { createRunSubject, originOf } from '../chatOrigin'
import { processScriptFull, resetScriptCache, resetScriptPassCountersForTests, scriptPassCountersForTests } from '../scripts'

const MODES: ScriptMode[] = ['editdisplay', 'editinput', 'editoutput', 'editprocess']

const scriptsOf = (mode: ScriptMode, out: string) => [{ comment: '', type: mode, in: '\\[UI\\]', out } as customscript]

const asChar = (c: WorldChar) => c as unknown as character

function select(c: WorldChar): void {
    selectedCharID.set(world.db.characters.indexOf(c))
}

/** Gives both characters the same script and chat id, as a copied card has, and its own value of `page`. */
function twins(mode: ScriptMode, out: string): void {
    for (const [c, page] of [[world.char, 'ONE'], [world.other, 'TWO']] as const) {
        ;(asChar(c)).customscript = scriptsOf(mode, out)
        c.chats[0].scriptstate = { $page: page }
        c.chats[0].id = 'chat1'
    }
}

/** A call as the display makes it: the character is the selected one and no subject names it. */
async function run(c: WorldChar, mode: ScriptMode = 'editdisplay', subject?: RunSubject): Promise<string> {
    return (await processScriptFull(asChar(c), '[UI]', mode, 0, {}, undefined, subject)).data
}

const shown = (c: WorldChar, mode?: ScriptMode) => {
    select(c)
    return run(c, mode)
}

function subjectFor(c: WorldChar, chatIndex = 0): RunSubject {
    return createRunSubject(originOf(asChar(c), c.chats[chatIndex] as unknown as character['chats'][number])!)
}

beforeAll(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await initRapidCBS(wasmBytes() as unknown as Parameters<typeof initRapidCBS>[0])
}, 60_000)

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    resetScriptCache()
    resetScriptPassCountersForTests()
    resetWorld()
    select(world.char)
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe.each([['RapidCBS', false], ['legacy', true]] as const)('the shared script cache with the real parser (%s)', (_engine, legacy) => {
    beforeEach(() => {
        const db = world.db as unknown as { rapidCbsEngine: boolean, useLegacyCBS: boolean }
        db.rapidCbsEngine = false
        db.useLegacyCBS = legacy
    })

    test.each(MODES)('regression reproducer: a chat variable in OUT is the one of the shown character, in either order (%s)', async (mode) => {
        twins(mode, 'PAGE {{getvar::page}}')

        expect(await shown(world.char, mode)).toBe('PAGE ONE')
        expect(await shown(world.other, mode)).toBe('PAGE TWO')
        resetScriptCache()
        expect(await shown(world.other, mode)).toBe('PAGE TWO')
        expect(await shown(world.char, mode)).toBe('PAGE ONE')
    })

    test('regression reproducer: {{char}} in OUT names the shown character, in either order', async () => {
        twins('editdisplay', 'I am {{char}}')

        expect(await shown(world.char)).toBe('I am Chara')
        expect(await shown(world.other)).toBe('I am Other')
        resetScriptCache()
        expect(await shown(world.other)).toBe('I am Other')
        expect(await shown(world.char)).toBe('I am Chara')
    })

    test('regression reproducer: a call with a subject reads and caches by the chat it runs for, not the selected one', async () => {
        twins('editoutput', 'PAGE {{getvar::page}}')
        select(world.char)

        expect(await run(world.char, 'editoutput', subjectFor(world.char))).toBe('PAGE ONE')
        expect(await run(world.other, 'editoutput', subjectFor(world.other))).toBe('PAGE TWO')
    })

    test('regression reproducer: two chats of one character keep their own values', async () => {
        twins('editdisplay', 'PAGE {{getvar::page}}')
        world.char.chats.push({ ...world.char.chats[0], id: 'chat-second', scriptstate: { $page: 'SECOND' } })

        expect(await shown(world.char)).toBe('PAGE ONE')
        world.char.chatPage = 1
        expect(await shown(world.char)).toBe('PAGE SECOND')
    })

    test('regression reproducer: calls with a subject for two chats of one character keep their own values', async () => {
        twins('editoutput', 'PAGE {{getvar::page}}')
        world.char.chats.push({ ...world.char.chats[0], id: 'chat-second', scriptstate: { $page: 'SECOND' } })

        expect(await run(world.char, 'editoutput', subjectFor(world.char, 0))).toBe('PAGE ONE')
        expect(await run(world.char, 'editoutput', subjectFor(world.char, 1))).toBe('PAGE SECOND')
    })

    test('guard: an unchanged redraw of one chat is served from the cache', async () => {
        twins('editdisplay', 'PAGE {{getvar::page}}')

        expect(await shown(world.char)).toBe('PAGE ONE')
        expect(await shown(world.char)).toBe('PAGE ONE')
        expect(scriptPassCountersForTests().cacheHits).toBe(1)
    })

    test('regression reproducer: each character is served its own cached result again after another was shown', async () => {
        twins('editdisplay', 'PAGE {{getvar::page}}')
        await shown(world.char)
        await shown(world.other)

        const before = scriptPassCountersForTests().cacheHits
        expect(await shown(world.char)).toBe('PAGE ONE')
        expect(await shown(world.other)).toBe('PAGE TWO')
        expect(scriptPassCountersForTests().cacheHits - before).toBe(2)
    })
})
