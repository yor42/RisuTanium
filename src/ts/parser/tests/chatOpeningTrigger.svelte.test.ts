// @vitest-environment jsdom

/**
 * The call at the two parser entries that marks a chat as opening, on the real JS parser and the real engine. The
 * probe sits inside the parser (call-through wrappers of `refuseNestedParse` and `rendererFailure`) and records
 * what the key holds when parser work starts. These rows read what is stored and the parse result, not sanitizer
 * output, so identity-sanitizer falsification does not apply. The page is armed through `startLastCharacterRestore`
 * with its production sources, and Home forgets the followed chat between cases.
 *
 * Labels: R = regression reproducer (no key on the base), U = unit test of new behaviour, G = guard (passes before and after).
 */
import { rcbsChatParser } from '@panpka/rapidcbs'
import { flushSync } from 'svelte'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { ParseMarkdown, risuChatParser, trimMarkdown } from '../parser.svelte'
import { initRapidCBS, resetRapidCBSForTesting } from '../rapidcbs'
import { ensureRenderer } from '../rendererChunk.svelte'
import { resetWorld, wasmBytes, world } from './cbs/rapidcbsWorld.test-helpers'
import { chatSurface } from '../../../lib/ChatScreens/chatSurface.svelte'
import { DBState, selectedCharID } from '../../stores.svelte'
import { startLastCharacterRestore } from '../../lastCharacterRestore'

const h = vi.hoisted(() => ({
    seen: [] as (string | null)[],
    where: [] as string[],
    leaveThrows: false,
}))

const note = (where: string) => { h.where.push(where); h.seen.push(localStorage.getItem('risutanium.chat.opening')) }

vi.mock('@panpka/rapidcbs', async (importOriginal) => {
    const original = await importOriginal<typeof import('@panpka/rapidcbs')>()
    return { ...original, rcbsChatParser: vi.fn(original.rcbsChatParser) }
})
vi.mock('@panpka/rapidcbs/rcbs.wasm?url', () => ({ default: 'rcbs.wasm' }))
vi.mock(import('../rapidcbs'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, refuseNestedParse: () => { note('refuse'); original.refuseNestedParse() } }
})
vi.mock(import('../rendererChunk.svelte'), async (importOriginal) => {
    const original = await importOriginal()
    return { ...original, rendererFailure: () => { note('renderer'); return original.rendererFailure() } }
})
vi.mock(import('../../process/leaveFlush'), async (importOriginal) => {
    const original = await importOriginal()
    return {
        ...original,
        registerLeaveFlush: (fn: () => void) => {
            if (h.leaveThrows) {
                throw new Error('leave registration failed')
            }
            return original.registerLeaveFlush(fn)
        },
    }
})
// What the restore imports beside the parser's world; a claimed launch with nothing remembered reads none of it.
vi.mock('../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../characters', () => ({ changeCharGeneration: () => 0, supersedeChangeChar: vi.fn() }))
vi.mock('../../characterPick', () => ({ changeCharOrAlert: vi.fn() }))
vi.mock('../../../lib/Utility/utilityGate', async () => ({ utilityOpen: (await import('svelte/store')).writable(false) }))
vi.mock('../../../lib/UI/Home/homeView.svelte', () => ({ homeView: { libraryEngaged: false } }))
vi.mock('../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../process/memory/busyActions', () => ({ busyKinds: () => [] }))
vi.mock('../../alertPrompts', () => ({ noticeShowing: () => false }))
vi.mock('../../alertTask.svelte', () => ({ taskShown: () => false }))
vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const { worldModules } = await import('./cbs/rapidcbsWorld.test-helpers')
    return { ...worldModules.database(), getDatabase: () => stores.DBState.db } as never
})
vi.mock(import('../../globalApi.svelte'), async () => (await import('./cbs/rapidcbsWorld.test-helpers')).worldModules.globalApi() as never)
vi.mock(import('../../stores.svelte'), async () => (await import('./cbs/rapidcbsWorld.test-helpers')).worldModules.stores() as never)
vi.mock(import('../../process/scripts'), async () => ({
    processScriptFull: vi.fn(async (_char: unknown, data: string) => ({ data, emoChanged: false })),
    resetScriptCache: vi.fn(),
}) as never)

/** A storage double installed as the page's storage, so a test can count and fail its calls. */
function stubStorage() {
    const data = new Map<string, string>()
    const storage = {
        getItem: vi.fn((key: string): string | null => data.get(key) ?? null),
        setItem: vi.fn((key: string, value: string): void => { data.set(key, value) }),
        removeItem: vi.fn((key: string): void => { data.delete(key) }),
        clear: (): void => data.clear(),
    }
    vi.stubGlobal('localStorage', storage)
    return storage
}

const KEY = 'risutanium.chat.opening'
const C1 = JSON.stringify([{ chaId: 'c1', chatId: 'chat1' }])

const db = world.db as typeof world.db & { useLegacyCBS?: boolean }
const sdkCalls = () => vi.mocked(rcbsChatParser).mock.calls.length
let styles = 0
const style = () => `<risu-style>${Buffer.from(`.g${++styles}{color:{{user}}}`).toString('hex')}</risu-style>`

const paths: Record<string, () => unknown> = {
    'the engine': () => risuChatParser('hi {{user}}', { chara: world.char as never }),
    'the legacy parser': () => { db.useLegacyCBS = true; return risuChatParser('hi {{user}}', { chara: world.char as never }) },
    'plain text without macros': () => risuChatParser('plain'),
    'the style decode': () => trimMarkdown(style()),
    'ParseMarkdown': () => ParseMarkdown('text', world.char as never, 'normal'),
}

beforeAll(async () => {
    expect(await initRapidCBS(wasmBytes())).toBe(true)
    await ensureRenderer()
}, 60000)

afterAll(() => { resetRapidCBSForTesting() })

let storage: ReturnType<typeof stubStorage>

beforeEach(() => {
    chatSurface.hidden = false
    selectedCharID.set(-1)
    resetWorld()
    db.useLegacyCBS = false
    DBState.db = world.db as never
    selectedCharID.set(0)
    storage = stubStorage()
    h.leaveThrows = false
    h.seen.length = 0
    h.where.length = 0
    vi.mocked(rcbsChatParser).mockClear()
})

afterEach(() => {
    vi.restoreAllMocks()
})

/** What the key held when the parser's own work of `path` started. */
async function firstSeen(path: string): Promise<string | null | undefined> {
    await paths[path]()
    // The style decode reaches the inner function after the sanitizing before it, so its own probe is the one to read.
    return path === 'the style decode' ? h.seen[h.where.indexOf('refuse')] : h.seen[0]
}

const arm = () => startLastCharacterRestore(undefined, { launchClaimed: true })

// Runs before anything arms the page.
describe('G T2: a page that is not armed', () => {
    test('marks nothing', () => {
        risuChatParser('{{user}}')
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('R T2: the key names the selected chat when parser work starts', () => {
    beforeAll(arm)

    test.each(Object.keys(paths))('%s', async (path) => {
        expect(await firstSeen(path)).toBe(C1)
    })

    test('a parse whose character is another one marks the selected chat', () => {
        risuChatParser('{{char}}', { chara: world.other as never })
        expect(h.seen[0]).toBe(C1)
        expect(localStorage.getItem(KEY)).toBe(C1)
    })

    test('nested parses of one chat write once', () => {
        db.useLegacyCBS = true
        risuChatParser('{{#func f x}}<{{user}}{{arg::1}}>{{/func}}{{call::f::q}}{{call::f::z}}', { chara: world.char as never })
        expect(h.seen.length).toBeGreaterThan(1)
        expect(storage.setItem.mock.calls.filter(([key]) => key === KEY)).toHaveLength(1)
    })
})

describe('G T2: nothing is marked', () => {
    beforeAll(arm)

    test('while the surface is hidden', () => {
        chatSurface.hidden = true
        risuChatParser('{{user}}')
        expect(localStorage.getItem(KEY)).toBeNull()
    })

    test('with nothing selected', () => {
        selectedCharID.set(-1)
        risuChatParser('{{user}}')
        expect(localStorage.getItem(KEY)).toBeNull()
    })
})

describe('U T2: a failing mark changes no parse', () => {
    beforeAll(arm)

    for (const legacy of [false, true]) {
        const engine = legacy ? 'the legacy parser' : 'the engine'

        test(`storage that throws (${engine})`, () => {
            db.useLegacyCBS = legacy
            storage.setItem.mockImplementation(() => { throw new Error('quota') })
            expect(risuChatParser('a {{user}} b')).toBe('a Alice b')
            expect(storage.setItem).toHaveBeenCalled()
            expect(sdkCalls()).toBe(legacy ? 0 : 1)
        })

        test(`a leave registration that throws (${engine})`, () => {
            db.useLegacyCBS = legacy
            const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
            h.leaveThrows = true
            expect(risuChatParser('a {{user}} b')).toBe('a Alice b')
            expect(sdkCalls()).toBe(legacy ? 0 : 1)
            expect(logged).toHaveBeenCalled()
        })
    }
})

describe('U T47: a parse inside a derived does not come to depend on what the mark reads', () => {
    beforeAll(arm)

    test('the selection, chatPage and the hidden surface change and the derived does not run again', () => {
        const state = $state({
            characters: [{
                type: 'character', chaId: 'c1', name: 'C', chatPage: 0, defaultVariables: '',
                chats: [{ id: 'chat1', message: [] }, { id: 'chat2', message: [] }],
            }],
            globalChatVariables: {},
            useLegacyCBS: true,
        })
        DBState.db = state as never
        let runs = 0
        const stop = $effect.root(() => {
            const parsed = $derived.by(() => {
                runs++
                return risuChatParser('plain')
            })
            $effect(() => { void parsed })
        })
        flushSync()
        expect(localStorage.getItem(KEY)).toContain('chat1')
        chatSurface.hidden = true
        flushSync()
        chatSurface.hidden = false
        flushSync()
        state.characters[0].chatPage = 1
        flushSync()
        selectedCharID.set(-1)
        flushSync()
        expect(runs).toBe(1)
        stop()
    })
})
