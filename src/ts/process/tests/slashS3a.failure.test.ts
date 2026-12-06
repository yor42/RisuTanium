// @vitest-environment happy-dom

/**
 * Slash stage S3a, the failure rule of the command line (T3a.5, T3a.6, T3a.7, T3a.10, T3a.13, T3a.14). T3a.13 now
 * covers a trigger context with no source label; the real asks are in `slashS3b.ask.test.ts`.
 *
 * The REAL `processMultiCommand`, command registry and shortcut handlers run over a plain database; the
 * alerts, the parser, generation and the modules a handler imports lazily are fakes. Tests titled "guard"
 * pass before and after the stage; the rest are reproducers whose base failure is the unknown-command
 * `false` (nothing is named, nothing is put back).
 */

import { beforeEach, describe, expect, test, vi } from 'vitest'

const toastMock = vi.hoisted(() => vi.fn())
const confirmMock = vi.hoisted(() => vi.fn(async () => true))
const presetMock = vi.hoisted(() => vi.fn())
const personaMock = vi.hoisted(() => vi.fn())
const discardMock = vi.hoisted(() => vi.fn())
const dbBox = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))

vi.mock(import('../../alert'), () => ({
    alertInput: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: toastMock,
    alertConfirm: confirmMock,
    showHypaV2Alert: vi.fn(),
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
vi.mock(import('../generationOwnership.svelte'), () => ({
    isComposerWindowOpen: vi.fn(() => false),
    composerWindowFor: vi.fn(() => false),
}) as unknown as typeof import('../generationOwnership.svelte'))
vi.mock(import('../../stores.svelte'), () => ({
    get DBState() { return dbBox },
    selectedCharID: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
    hypaV3ModalOpen: { set: vi.fn() },
}) as unknown as typeof import('../../stores.svelte'))
vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => dbBox.db),
    getCurrentCharacter: vi.fn(),
    getCurrentChat: vi.fn(),
    setDatabase: vi.fn(),
    changeToPreset: presetMock,
}) as unknown as typeof import('../../storage/database.svelte'))
vi.mock(import('../../persona'), () => ({ changeUserPersona: personaMock }) as unknown as typeof import('../../persona'))
// `/model` imports the model list lazily; the real list is a heavy cold load, and the row only needs "no match".
vi.mock(import('../../model/modellist'), () => ({
    getModelList: () => [],
    getModelInfo: () => undefined,
}) as unknown as typeof import('../../model/modellist'))
vi.mock(import('../../model/modelData/addedModels.svelte'), () => ({
    addedSourceOf: () => undefined,
}) as unknown as typeof import('../../model/modelData/addedModels.svelte'))
vi.mock(import('../memory/chroMemory/shadow'), () => ({ discardChroMemoryIndex: discardMock }) as unknown as typeof import('../memory/chroMemory/shadow'))

import { processMultiCommand, type CommandContext } from '../command'
import type { CommandLine } from '../commandShortcuts'
import { chroMemoryDiscarded, chroMemoryTrace } from '../memory/chroMemory/traceStore'
import type { ChroMemoryTrace } from '../memory/chroMemory/shadow'

function install(extra: Record<string, unknown> = {}): void {
    dbBox.db = {
        characters: [{
            chaId: 'char-a', name: 'Alpha', type: 'character', chatPage: 0,
            chats: [{ id: 'chat-a', message: [], scriptstate: {} }], characters: [],
        }],
        botPresets: [{ name: 'Alpha preset' }, { name: 'Beta preset' }],
        personas: [{ name: 'Ann' }, { name: 'Bob' }],
        ...extra,
    }
}

interface Run {
    result: false | string
    line: CommandLine | null
    wrote: number
}

async function run(text: string, extra: Partial<CommandContext> = {}): Promise<Run> {
    const state: Run = { result: false, line: null, wrote: 0 }
    state.result = await processMultiCommand(text, {
        origin: { chaId: 'char-a', chatId: 'chat-a' },
        source: 'user',
        noteWrite: () => { state.wrote++ },
        onLine: (line) => { state.line = line },
        ...extra,
    })
    return state
}

beforeEach(() => {
    toastMock.mockClear()
    confirmMock.mockClear()
    presetMock.mockClear()
    personaMock.mockClear()
    install()
})

describe('a failed command names its segment', () => {
    test('reproducer T3a.5: /preset zz toasts, stops the line and names segment 0', async () => {
        const state = await run('/preset zz')
        expect(state.result).toBe(false)
        expect(state.line?.failedAt).toBe(0)
        expect(toastMock).toHaveBeenCalledTimes(1)
        expect(toastMock.mock.calls[0][0]).toContain('zz')
        expect(presetMock).not.toHaveBeenCalled()
    })

    test('reproducer T3a.6: after /send a, a failed /preset zz names segment 1 and /send in line.ran', async () => {
        const state = await run('/send a | /preset zz')
        expect(state.result).toBe(false)
        expect(state.line?.failedAt).toBe(1)
        expect(state.line?.ran).toEqual(['/send'])
        expect((dbBox.db.characters as { chats: { message: { data: string }[] }[] }[])[0].chats[0].message.map((m) => m.data)).toEqual(['a'])
    })

    test('reproducer F2: a deferred /reroll before a failing command is not listed as run and keeps its segment', async () => {
        const state = await run('/send a | /reroll | /preset zz')
        expect(state.line?.failedAt).toBe(2)
        expect(state.line?.ran).toEqual(['/send'])
        expect(state.line?.followUps.map((followUp) => followUp.segment)).toEqual([1])
    })

    test('guard: an unknown command is not a failure; /send a | /foo gives false with no failedAt', async () => {
        const state = await run('/send a | /foo')
        expect(state.result).toBe(false)
        expect(state.line?.failedAt).toBeNull()
        expect(toastMock).not.toHaveBeenCalled()
    })

    test('guard: the 20 upstream commands keep their returns (/pass hi gives hi)', async () => {
        const state = await run('/pass hi | /len x')
        expect(state.result).toBe('hi')
        expect(state.line?.failedAt).toBeNull()
    })
})

describe('writing shortcuts consume the line', () => {
    for (const line of ['/persona Ann', '/preset Alpha', '/model nothing-here', '/memory rebuild']) {
        test(`reproducer T3a.7: ${line} | /foo notes a write before it runs`, async () => {
            const state = await run(`${line} | /foo`)
            expect(state.wrote).toBeGreaterThan(0)
            expect(state.result).toBe(false)
        })
    }

    test('reproducer F3: /pass rebuild | /memory notes a write when the pipe supplies "rebuild"', async () => {
        install({ ltmEngine: true })
        chroMemoryTrace.set({ chatKey: 'char-a:chat-a', index: { units: 3, churn: 0 } } as unknown as Readonly<ChroMemoryTrace>)
        chroMemoryDiscarded.set(null)
        discardMock.mockClear()
        const state = await run('/pass rebuild | /memory')
        expect(discardMock).toHaveBeenCalledTimes(1)
        expect(state.wrote).toBeGreaterThan(0)
        chroMemoryTrace.set(null)
    })

    test('guard: /memory (panel only) is not a write', async () => {
        const state = await run('/memory')
        expect(state.wrote).toBe(0)
    })
})

describe('the slash rule (R29)', () => {
    for (const line of ['memory', 'persona Ann', 'preset Alpha', 'model x', 'reroll', 'continue']) {
        test(`guard T3a.10: slashless "${line}" is an unknown command`, async () => {
            const state = await run(line)
            expect(state.result).toBe(false)
            expect(state.wrote).toBe(0)
            expect(state.line?.failedAt).toBeNull()
            expect(toastMock).not.toHaveBeenCalled()
        })
        test(`guard T3a.10: slashless "${line}" as a later segment is unknown`, async () => {
            const state = await run(`/pass a | ${line}`)
            expect(state.result).toBe(false)
            expect(state.line?.followUps).toEqual([])
        })
    }
})

describe('trigger lines with no source label', () => {
    // A context that names no trigger cannot be asked about, so its asking commands are refused silently.
    for (const line of ['/persona Ann', '/preset Alpha', '/model gpt', '/reroll', '/continue', '/memory rebuild']) {
        test(`guard T3a.13: a label-less trigger's ${line} does nothing and prompts nothing`, async () => {
            install({ ltmEngine: true })
            const state = await run(line, { source: 'trigger' })
            expect(state.result).toBe(false)
            expect(confirmMock).not.toHaveBeenCalled()
            expect(toastMock).not.toHaveBeenCalled()
            expect(presetMock).not.toHaveBeenCalled()
            expect(personaMock).not.toHaveBeenCalled()
            expect(state.line?.followUps).toEqual([])
            expect(state.line?.failedAt).toBeNull()
        })
    }

    test('guard: a source-less context counts as a trigger', async () => {
        const state = await run('/preset Alpha', { source: undefined })
        expect(state.result).toBe(false)
        expect(presetMock).not.toHaveBeenCalled()
    })
})

describe('Stop and unknown commands', () => {
    test('guard T3a.14: Stop between commands runs nothing more', async () => {
        const controller = new AbortController()
        const state = await run('/send a | /preset Alpha', { signal: controller.signal, noteWrite: () => { controller.abort() } })
        expect(state.result).toBe(false)
        expect(presetMock).not.toHaveBeenCalled()
    })

    test('guard T3a.14: /send a | /foo still gives false (an unknown command is not a failure)', async () => {
        const state = await run('/send a | /foo')
        expect(state.result).toBe(false)
    })
})
