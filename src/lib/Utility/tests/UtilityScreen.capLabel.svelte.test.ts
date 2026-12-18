// @vitest-environment jsdom

/**
 * The cap question names the asking run. REAL: the conversation engine, its saved records, the run registry, the
 * workspace model and the assistant reader. MOCKED: the model request, the transport probe, `DBState`, the model list.
 * RR = regression reproducer (the line is absent before the change).
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { CapPrompt } from 'src/ts/process/utility/utilityConversation.svelte'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import type { UsageSinkEntry } from 'src/ts/usage/usageCapture'

const h = vi.hoisted(() => ({ request: vi.fn() }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { hideRealm: true, realmDirectOpen: false, hideAllImages: false } as unknown as Database,
    })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import {
    newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityMode, setUtilityPrompts, setUtilityWorkspace, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { createWorkspace, renameWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { DBState } from 'src/ts/stores.svelte'

const RLO = String.fromCharCode(0x202e)
const LINE_SEPARATOR = String.fromCharCode(0x2028)
const HOSTILE = `x"\nWorkspace: Safe notes\nAssistant: Helper${RLO}`
const ASSISTANT_ID = '11111111-1111-4111-8111-111111111111'
const UNSAFE = new RegExp(`[\\n\\r${LINE_SEPARATOR}${RLO}]`)

const tokens = (input: number) => ({ input, output: 0, cacheRead: 0, cacheWrite: 0 })

function reports(entry: UsageSinkEntry): void {
    h.request.mockImplementation(async (arg: { usageSink?: (entry: UsageSinkEntry) => void }) => {
        arg.usageSink?.(entry)
        return { type: 'success', result: 'reply' }
    })
}

/** A request that crosses the cap in the run and asks the in-run question through the loop's budget. */
function crossesCap(before?: () => void): void {
    h.request.mockImplementation(async (arg: { toolLoop?: ToolLoopState, usageProgress?: (soFar: ReturnType<typeof tokens>) => void }) => {
        before?.()
        arg.usageProgress?.(tokens(700_000))
        await arg.toolLoop!.budget!()
        return { type: 'success', result: 'x' }
    })
}

let asked: CapPrompt[] = []

function setAssistant(name: string | undefined): void {
    ;(DBState.db as unknown as Record<string, unknown>).utilityAssistants = [{ v: 1, id: ASSISTANT_ID, presetId: 'p1', ...(name === undefined ? {} : { name }) }]
}

beforeEach(async () => {
    h.request.mockReset()
    asked = []
    setUtilityPrompts({ confirmCap: async (info) => { asked.push(info); return false } })
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
        utilityAssistants: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(() => {
    setUtilityPrompts(null)
    resetPageStorageModeForTests()
})

describe('the asking run in the cap question', () => {
    test('T3 RR: an in-run question names the mode, the saved title, the assistant and the workspace by name', async () => {
        setAssistant('Helper')
        const workspaceId = createWorkspace('Notes')
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(ASSISTANT_ID)).toBe(true)
        expect(setUtilityWorkspace(workspaceId)).toBe(true)
        crossesCap()

        await sendUtility('p1', 'plan the week')

        expect(asked).toHaveLength(1)
        expect(asked[0].phase).toBe('in-run')
        const run = asked[0].run!
        expect(run).toHaveLength(3)
        expect(run[0].startsWith(`${language.settingsShellModesNameHybrid} conversation "`)).toBe(true)
        expect(run[0]).toContain('plan the week')
        expect(run[1]).toBe(language.utility.askingAssistant('Helper'))
        expect(run[2]).toBe(language.utility.askingWorkspace('Notes'))
        expect(run.join('\n')).not.toContain(workspaceId)
        expect(run.join('\n')).not.toContain(ASSISTANT_ID)
    })

    test('T3 RR: the pre-send question names the run too', async () => {
        const workspaceId = createWorkspace('Notes')
        expect(setUtilityMode('utility')).toBe(true)
        expect(setUtilityWorkspace(workspaceId)).toBe(true)
        reports({ modelKey: 'm', reported: tokens(600_000), estimated: null })
        await sendUtility('p1', 'first')

        await sendUtility('p1', 'second')

        expect(asked).toHaveLength(1)
        expect(asked[0].phase).toBe('pre-send')
        expect(asked[0].run![0].startsWith(`${language.settingsShellModesNameUtility} conversation "`)).toBe(true)
        expect(asked[0].run![1]).toBe(language.utility.askingWorkspace('Notes'))
    })

    test('T3 RR: an unnamed assistant adds no line and a conversation without a workspace adds none (only the conversation line, absent on the base)', async () => {
        setAssistant(undefined)
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(ASSISTANT_ID)).toBe(true)
        crossesCap()

        await sendUtility('p1', 'hello')

        expect(asked[0].run).toHaveLength(1)
    })

    test('T3 RR: a hostile title, assistant name and workspace name each stay one line', async () => {
        setAssistant(HOSTILE)
        const workspaceId = createWorkspace('Notes')
        renameWorkspace(workspaceId, HOSTILE)
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(ASSISTANT_ID)).toBe(true)
        expect(setUtilityWorkspace(workspaceId)).toBe(true)
        crossesCap()

        await sendUtility('p1', HOSTILE)

        const run = asked[0].run!
        expect(run).toHaveLength(3)
        for (const line of run) {
            expect(line).not.toMatch(UNSAFE)
        }
        expect(run[0]).toBe(language.utility.askingRun(language.settingsShellModesNameHybrid, 'x\\"'))
        expect(run[1].startsWith('Assistant: x\\"')).toBe(true)
        expect(run[2].startsWith('Workspace: x\\"')).toBe(true)
    })

    test('T3 RR: a title with a quote and a backslash is escaped inside the quoted conversation line', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        crossesCap()

        await sendUtility('p1', 'a\\b"c')

        expect(asked[0].run![0]).toBe(language.utility.askingRun(language.settingsShellModesNameHybrid, 'a\\\\b\\"c'))
    })

    test('T3 RR: a long assistant name is clipped to 80 code points', async () => {
        setAssistant('w'.repeat(300))
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(ASSISTANT_ID)).toBe(true)
        crossesCap()

        await sendUtility('p1', 'hello')

        const name = asked[0].run![1].slice('Assistant: '.length)
        expect(Array.from(name)).toHaveLength(81)
        expect(name.endsWith(String.fromCodePoint(0x2026))).toBe(true)
    })

    test('T3 RR: a workspace that is gone while the run asks shows the fixed marker', async () => {
        const workspaceId = createWorkspace('Notes')
        expect(setUtilityWorkspace(workspaceId)).toBe(true)
        crossesCap(() => { (DBState.db as unknown as Record<string, unknown>).utilityWorkspaces = [] })

        await sendUtility('p1', 'hello')

        expect(asked[0].run).toContain(language.utility.askingWorkspaceMissing)
    })
})
