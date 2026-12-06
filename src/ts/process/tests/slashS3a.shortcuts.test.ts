// @vitest-environment happy-dom

/**
 * Slash stage S3a, the shortcut commands through the REAL command line: /memory on every engine (T3a.1),
 * /memory rebuild (T3a.2), /persona, /preset, /model (T3a.3) and the name matching of R20 (T3a.4).
 *
 * The on-screen test is the real `chatOnScreen.svelte` leaf with `installChatOnScreen` installed over real
 * writable stores, so "the subject chat is on screen" is decided by the same code as in the app. The
 * persona, preset and model writers, the ChroMemory discard and the alerts are fakes: this file proves what
 * the command asks of them, not what they do.
 */

import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const toastMock = vi.hoisted(() => vi.fn())
const confirmMock = vi.hoisted(() => vi.fn(async (_message: string, _options?: unknown) => true))
const hypaV2AlertMock = vi.hoisted(() => vi.fn())
const presetMock = vi.hoisted(() => vi.fn())
const personaMock = vi.hoisted(() => vi.fn())
const discardMock = vi.hoisted(() => vi.fn())
const modelListBox = vi.hoisted(() => ({ models: [] as { id: string, name: string }[] }))
const modelSourceBox = vi.hoisted(() => ({ sources: {} as Record<string, string> }))
const dbBox = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: toastMock,
    alertConfirm: confirmMock,
    showHypaV2Alert: hypaV2AlertMock,
}) as unknown as typeof import('../../alert'))

vi.mock(import('../tts'), () => ({ sayTTS: vi.fn(async () => {}) }) as unknown as typeof import('../tts'))
vi.mock(import('../../parser/parser.svelte'), () => ({
    risuChatParser: vi.fn((text: string) => text),
}) as unknown as typeof import('../../parser/parser.svelte'))
vi.mock(import('../index.svelte'), () => ({
    doingChat: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
    sendChat: vi.fn(),
}) as unknown as typeof import('../index.svelte'))
vi.mock(import('../lorebook.svelte'), () => ({ loadLoreBookV3Prompt: vi.fn() }) as unknown as typeof import('../lorebook.svelte'))
vi.mock(import('../triggers'), () => ({ runTrigger: vi.fn() }) as unknown as typeof import('../triggers'))
vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return dbBox },
    selectedCharID: writable(-1),
    settingsOpen: writable(false),
    DynamicGUI: writable(false),
    sideBarStore: writable(false),
    ShowRealmFrameStore: writable(''),
    ReloadGUIPointer: writable(0),
    ReloadChatPointer: writable({} as Record<number, number>),
    hypaV3ModalOpen: writable(false),
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
    changeToPreset: presetMock,
}) as unknown as typeof import('../../storage/database.svelte'))
vi.mock(import('../../persona'), () => ({ changeUserPersona: personaMock }) as unknown as typeof import('../../persona'))
vi.mock(import('../memory/chroMemory/shadow'), () => ({ discardChroMemoryIndex: discardMock }) as unknown as typeof import('../memory/chroMemory/shadow'))
vi.mock(import('../../model/modellist'), () => ({
    getModelList: () => modelListBox.models,
    getModelInfo: (id: string) => modelListBox.models.find((model) => model.id === id),
}) as unknown as typeof import('../../model/modellist'))
vi.mock(import('../../model/modelData/addedModels.svelte'), () => ({
    addedSourceOf: (id: string) => modelSourceBox.sources[id],
}) as unknown as typeof import('../../model/modelData/addedModels.svelte'))

import { processMultiCommand, type CommandContext } from '../command'
import { matchName } from '../commandShortcuts'
import { holdChatView, installChatOnScreen, resetChatOnScreenForTests } from '../chatOnScreen.svelte'
import { chroMemoryDiscarded, chroMemoryTrace } from '../memory/chroMemory/traceStore'
import type { ChroMemoryTrace } from '../memory/chroMemory/shadow'
import { DBState, hypaV3ModalOpen, selectedCharID } from '../../stores.svelte'
import { clearRunningSends, simulateRunningSend } from './activeUnits.test-helpers'
import { get } from 'svelte/store'

type Chat = { id: string, message: { data: string }[], scriptstate: Record<string, string>, hypaV2Data?: unknown }

function install(extra: Record<string, unknown> = {}): void {
    dbBox.db = {
        characters: [{
            chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0,
            chats: [{ id: 'chat-a', message: [], scriptstate: {} }], characters: [],
        }],
        botPresets: [{ name: 'Alpha preset' }, { name: 'Beta preset' }],
        personas: [{ name: 'Ann' }, { name: 'Bob' }],
        aiModel: 'start-model',
        ...extra,
    }
}

interface Run {
    result: false | string
    failedAt: number | null | undefined
    wrote: number
}

async function run(text: string, extra: Partial<CommandContext> = {}): Promise<Run> {
    const state: Run = { result: false, failedAt: undefined, wrote: 0 }
    state.result = await processMultiCommand(text, {
        origin: { chaId: 'char-a', chatId: 'chat-a' },
        source: 'user',
        noteWrite: () => { state.wrote++ },
        onLine: (line) => { Object.defineProperty(state, 'failedAt', { get: () => line.failedAt, configurable: true }) },
        ...extra,
    })
    return state
}

function trace(chatKey: string): Readonly<ChroMemoryTrace> {
    return { chatKey, index: { units: 3, churn: 0 } } as unknown as Readonly<ChroMemoryTrace>
}

let stopOnScreen: () => void = () => {}
let releaseView: () => void = () => {}

beforeEach(() => {
    toastMock.mockClear()
    confirmMock.mockClear()
    confirmMock.mockImplementation(async () => true)
    hypaV2AlertMock.mockClear()
    presetMock.mockClear()
    personaMock.mockClear()
    discardMock.mockClear()
    modelListBox.models = []
    modelSourceBox.sources = {}
    hypaV3ModalOpen.set(false)
    chroMemoryTrace.set(null)
    chroMemoryDiscarded.set(null)
    install()
    selectedCharID.set(0)
    stopOnScreen = installChatOnScreen()
    releaseView = holdChatView()
})

afterEach(() => {
    releaseView()
    stopOnScreen()
    resetChatOnScreenForTests()
    clearRunningSends()
})

describe('/memory (T3a.1)', () => {
    test('reproducer: ChroMemory opens the modal', async () => {
        install({ ltmEngine: true })
        const state = await run('/memory')
        expect(state.result).toBe('')
        expect(get(hypaV3ModalOpen)).toBe(true)
    })

    test('reproducer: HypaV3 opens the modal', async () => {
        install({ hypaV3: true, supaModelType: 'none' })
        await run('/memory')
        expect(get(hypaV3ModalOpen)).toBe(true)
    })

    test('reproducer: HypaV2 seeds its data and shows its alert', async () => {
        install({ hypav2: true, supaModelType: 'distilbart' })
        await run('/memory')
        expect(hypaV2AlertMock).toHaveBeenCalledTimes(1)
        expect(((DBState.db.characters as unknown as { chats: Chat[] }[])[0].chats[0]).hypaV2Data).toEqual({ lastMainChunkID: 0, mainChunks: [], chunks: [] })
    })

    for (const [name, fields] of [['no engine', {}], ['SupaMemory', { supaModelType: 'distilbart' }], ['Hanurai', { hanuraiEnable: true }]] as const) {
        test(`reproducer: ${name} has no panel, so the line fails and opens nothing`, async () => {
            install({ ...fields })
            const state = await run('/memory')
            expect(state.result).toBe(false)
            expect(state.failedAt).toBe(0)
            expect(toastMock).toHaveBeenCalledTimes(1)
            expect(get(hypaV3ModalOpen)).toBe(false)
            expect(hypaV2AlertMock).not.toHaveBeenCalled()
        })
    }

    test('reproducer: a chat that is not on screen fails and opens nothing', async () => {
        install({ ltmEngine: true })
        selectedCharID.set(-1)
        const state = await run('/memory')
        expect(state.result).toBe(false)
        expect(state.failedAt).toBe(0)
        expect(get(hypaV3ModalOpen)).toBe(false)
    })

    test('reproducer: a word after /memory other than rebuild fails and names it', async () => {
        install({ ltmEngine: true })
        const state = await run('/memory rebild')
        expect(state.result).toBe(false)
        expect(toastMock.mock.calls[0][0]).toContain('rebild')
        expect(discardMock).not.toHaveBeenCalled()
    })
})

describe('/memory rebuild (T3a.2)', () => {
    const KEY = 'char-a:chat-a'

    test('reproducer: confirms, then discards this chat\'s index and passes the pipe on', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set(trace(KEY))
        const state = await run('/memory rebuild')
        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(discardMock).toHaveBeenCalledWith(KEY)
        expect(state.result).toBe('')
        expect(state.wrote).toBe(1)
    })

    test('reproducer: a cancelled confirm fails silently and discards nothing', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set(trace(KEY))
        confirmMock.mockImplementation(async () => false)
        const state = await run('/memory rebuild')
        expect(state.result).toBe(false)
        expect(state.failedAt).toBe(0)
        expect(toastMock).not.toHaveBeenCalled()
        expect(discardMock).not.toHaveBeenCalled()
    })

    test('reproducer: without ChroMemory a notice shows and the line goes on with the pipe', async () => {
        install({ ltmEngine: false })
        chroMemoryTrace.set(trace(KEY))
        const state = await run('/pass hi | /memory rebuild | /pass')
        expect(toastMock).toHaveBeenCalledTimes(1)
        expect(confirmMock).not.toHaveBeenCalled()
        expect(discardMock).not.toHaveBeenCalled()
        expect(state.result).toBe('hi')
        expect(state.failedAt).toBeNull()
    })

    test('reproducer: a chat with no index gets the same notice and no confirm', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set(trace('char-a:another-chat'))
        await run('/memory rebuild')
        expect(toastMock).toHaveBeenCalledTimes(1)
        expect(confirmMock).not.toHaveBeenCalled()
        chroMemoryTrace.set(trace(KEY))
        chroMemoryDiscarded.set(KEY)
        await run('/memory rebuild')
        expect(toastMock).toHaveBeenCalledTimes(2)
        expect(confirmMock).not.toHaveBeenCalled()
    })

    test('reproducer: refused while this chat generates, before any confirm', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set(trace(KEY))
        simulateRunningSend({ chaId: 'char-a', chatId: 'chat-a' })
        const state = await run('/memory rebuild')
        expect(state.result).toBe(false)
        expect(state.failedAt).toBe(0)
        expect(confirmMock).not.toHaveBeenCalled()
        expect(discardMock).not.toHaveBeenCalled()
    })

    test('guard: another chat generating does not refuse', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set(trace(KEY))
        simulateRunningSend()
        await run('/memory rebuild')
        expect(discardMock).toHaveBeenCalledWith(KEY)
    })
})

describe('/persona, /preset, /model (T3a.3)', () => {
    test('reproducer: /persona saves the current persona and switches by index', async () => {
        const state = await run('/persona bob')
        expect(personaMock).toHaveBeenCalledWith(1, 'save')
        expect(state.result).toBe('')
        expect(state.wrote).toBe(1)
    })

    test('reproducer: /preset keeps the current preset first and switches by index', async () => {
        await run('/preset beta')
        expect(presetMock).toHaveBeenCalledWith(1, true)
    })

    test('reproducer: /model writes the id of the model whose shown name matches', async () => {
        modelListBox.models = [{ id: 'gpt-x', name: 'GPT Fancy' }, { id: 'fancy', name: 'Other' }]
        await run('/model gpt fancy')
        expect(DBState.db.aiModel).toBe('gpt-x')
    })

    test('reproducer: the shown name wins over an id that also matches', async () => {
        modelListBox.models = [{ id: 'gpt-x', name: 'GPT Fancy' }, { id: 'fancy', name: 'Other' }]
        await run('/model fancy')
        expect(DBState.db.aiModel).toBe('gpt-x')
    })

    test('reproducer: an id is read when no shown name matches', async () => {
        modelListBox.models = [{ id: 'gpt-x', name: 'GPT Fancy' }, { id: 'fancy', name: 'Other' }]
        await run('/model gpt-x')
        expect(DBState.db.aiModel).toBe('gpt-x')
    })

    test('reproducer: an unknown model fails and changes nothing', async () => {
        modelListBox.models = [{ id: 'gpt-x', name: 'GPT Fancy' }]
        const state = await run('/model nothing')
        expect(state.result).toBe(false)
        expect(DBState.db.aiModel).toBe('start-model')
    })

    test('reproducer: a model known from one source needs the picker\'s yes, and a no changes nothing', async () => {
        modelListBox.models = [{ id: 'gray-1', name: 'Gray One' }]
        modelSourceBox.sources['gray-1'] = 'dataset'
        confirmMock.mockImplementation(async () => false)
        const state = await run('/model gray one')
        expect(confirmMock).toHaveBeenCalledTimes(1)
        expect(DBState.db.aiModel).toBe('start-model')
        expect(state.failedAt).toBe(0)
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('reproducer: a missing name fails and names the kind', async () => {
        for (const line of ['/persona', '/preset', '/model']) {
            const state = await run(line)
            expect(state.result).toBe(false)
            expect(state.failedAt).toBe(0)
        }
        expect(toastMock).toHaveBeenCalledTimes(3)
    })
})

describe('name matching (T3a.4, R20)', () => {
    const named = (...labels: string[]) => labels.map((label, index) => ({ label, value: index }))

    test('Gn: an exact name beats a longer name it prefixes', () => {
        expect(matchName(named('Beta', 'Beta two'), 'beta')).toEqual({ kind: 'one', value: 0 })
    })

    test('Gn: a unique prefix beats a substring elsewhere', () => {
        expect(matchName(named('xbeta', 'betax'), 'beta')).toEqual({ kind: 'one', value: 1 })
    })

    test('Gn: a unique substring matches when no prefix does', () => {
        expect(matchName(named('xbeta', 'gamma'), 'bet')).toEqual({ kind: 'one', value: 0 })
    })

    test('Gn: case does not matter and the query is trimmed', () => {
        expect(matchName(named('Ann', 'Bob'), '  BOB ')).toEqual({ kind: 'one', value: 1 })
    })

    test('Gn: two prefixes are ambiguous and do not fall through to a substring', () => {
        expect(matchName(named('Alpha one', 'Alpha two', 'Beta alpha'), 'alpha')).toEqual({ kind: 'many', labels: ['Alpha one', 'Alpha two'] })
    })

    test('Gn: duplicate exact names match none of them', () => {
        expect(matchName(named('Same', 'Same'), 'same')).toEqual({ kind: 'many', labels: ['Same', 'Same'] })
    })

    test('Gn: nothing matching is none', () => {
        expect(matchName(named('Ann'), 'zed')).toEqual({ kind: 'none' })
    })

    test('reproducer: seven similar presets list five and change nothing', async () => {
        install({ botPresets: ['Story 1', 'Story 2', 'Story 3', 'Story 4', 'Story 5', 'Story 6', 'Story 7'].map((name) => ({ name })) })
        const state = await run('/preset story')
        expect(state.result).toBe(false)
        expect(state.failedAt).toBe(0)
        expect(presetMock).not.toHaveBeenCalled()
        const message = toastMock.mock.calls[0][0] as string
        for (const label of ['Story 1', 'Story 2', 'Story 3', 'Story 4', 'Story 5']) {
            expect(message).toContain(`"${label}"`)
        }
        expect(message).not.toContain('Story 6')
    })

    test('reproducer: a unique prefix wins through the command', async () => {
        install({ botPresets: [{ name: 'xbeta' }, { name: 'betax' }] })
        await run('/preset beta')
        expect(presetMock).toHaveBeenCalledWith(1, true)
    })
})
