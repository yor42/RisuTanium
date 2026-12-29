// @vitest-environment jsdom

/**
 * A schedule that may change characters and settings, over the desktop runner: the switch, the gate, the loop's app-data
 * tools, the stored cards and their apply after the reply. REAL: the runner, the claim port over the state chain, the
 * conversation writer, the production loop and gate, the app-data and Iris clients, the card apply and its writers. FAKE:
 * the model request (the scripted provider calls the tools itself), the save lock (it judges at once), the toast host and
 * the clock. The save loop itself is in `irisUnattendedSave.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig } from './scheduledRunRig'

const posted = vi.hoisted(() => ({ toasts: [] as Array<{ kind: string, text: string }>, lock: true }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
const platform = vi.hoisted(() => ({ tauri: false }))
vi.mock('src/ts/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/platform')>()), get isTauri() { return platform.tauri }, isNodeServer: false }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string }) => { posted.toasts.push(init); return 1 },
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: () => { } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('src/ts/characterMetaLog', () => ({ logChange: vi.fn(), logChanges: vi.fn() }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true, transportKind: () => 'desktop' }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
        CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
        alertStore: writable({ type: 'none', msg: '' }), settingsOpen: writable(false), MobileGUI: writable(false),
        botMakerMode: writable(false), loadedStore: writable(false), LoadingStatusState: { text: '' },
        bodyIntercepterStore: writable(null), savingStoppedReason: writable(null), MobileGUIStack: writable([]),
        OpenRealmStore: writable(null), clearCharEmotionCache: () => { },
    }
})
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
    withCurrentTree: (async <T>(judge: () => T) => posted.lock ? { current: true as const, value: judge() } : { current: false as const }),
}))
// The page's Studio History over a memory store: the desktop app's own keeps it on disk.
vi.mock('../../../../studio/history/studioHistoryService.svelte', async (importOriginal) => {
    const { createOwnerHistoryService } = await import('../../../../studio/history/ownerHistory.svelte')
    const { createClaimDouble, createMemoryStudioStore } = await import('../../../../studio/history/tests/studioStoreDoubles')
    const { createFakeClock } = await import('../../../../studio/history/tests/historyTestKit.test-helpers')
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }), claim: createClaimDouble(), clock: createFakeClock(1000), pageSession: 'p1',
        getVisitId: () => '', getMarkCount: () => 0, registerLeaveFlush: () => () => { },
        openModuleId: (await import('../../../../studio/assets/openModuleForm.svelte')).moduleWriteTargetId,
    })
    return { ...(await importOriginal<typeof import('../../../../studio/history/studioHistoryService.svelte')>()), loadStudioHistoryService: async () => service }
})
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))

import { popUpEditorStore, DBState, selIdState } from '../../../../stores.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { callMCPTool } from '../../../mcp/mcp'
import { addReadGrant, removeReadGrant } from '../../../mcp/appdata/appDataReadGrants'
import { registerWork } from '../../../chatOrigin'
import { recordConversationGrant, clearConversationGrants } from '../../../mcp/appdata/appDataSessionGrants'
import { irisCardsMember } from '../../conversations/irisCards'
import { appendUserTurn, getSavedConversation, settleAssistantTurn } from '../../conversations/conversationStore'
import { readIrisCardShapes } from '../../conversations/irisCards'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { applyRunCards, resetRunCardsForTests } from '../runCardApply'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { scheduleRunModel } from '../scheduleRunTarget'
import { reportPageRun } from '../scheduleToolReport'
import type { ScheduleArmAuth } from '../scheduleState'
import { createScheduledRunner, type PageRunReport, type ScheduledRunSeams } from '../scheduledRun'
import { unattendedLoopFor, type ContinuedLoopRun } from '../unattendedRun'
import type { LoopRun } from '../scheduledRun'
import { putBackCharacters } from '../../../../iris/tests/unattendedKit.test-helpers'
import type { JsonObject } from '../../../../storage/blockFrame'
import { moduleEntryFields, storedModule } from '../../../../storage/store2/codec/modules'
import { moduleStubOf } from '../../../../storage/store2/moduleStubMatch'
import { registerModuleLoader, unregisterModuleLoader } from '../../../../storage/store2/moduleAcquire'
import { moduleHeld, resetModuleHoldsForTest } from '../../../../storage/store2/moduleHolds'
import { resetResidencyForTest } from '../../../../storage/store2/residencyActive'
import * as putBack from '../../../memory/characterPutBack'
import { CONVERSATION_ID, ITEM_ID, SLOT_AT, setup, type Harness, type SetupOptions } from './scheduledRunHarness'

const ASSISTANT = 'as-1'
const EPOCH = 'e1'
const WITH_APP_DATA: ScheduleArmAuth = { tools: true, files: false, appData: true }

let h: Harness
let runner: ReturnType<typeof createScheduledRunner> | null = null
/** The applies started by the page report, awaited by the tests that need them done. */
let applies: Promise<void>[] = []
let reports: PageRunReport[] = []

beforeEach(() => {
    platform.tauri = true
    setPageStorageMode({ kind: 'store2' })
    posted.toasts = []
    posted.lock = true
    popUpEditorStore.open = false
    applies = []
    reports = []
    resetRunCardsForTests()
})

afterEach(() => {
    clearConversationGrants(CONVERSATION_ID)
    selIdState.selId = -1
    runner?.stop()
    runner = null
    abortAllUtilityRuns()
    unregisterModuleLoader()
    resetModuleHoldsForTest()
    resetResidencyForTest()
    vi.restoreAllMocks()
})

type Row = Record<string, unknown>

/** The desktop app's loop: it opens its own folders (none here) and so may have the app-data tools. */
const desktopLoop = (run: LoopRun) => unattendedLoopFor(run, async () => null)

const mk = (chaId: string, extra: Row = {}): Row => ({
    type: 'character', chaId, name: `Name ${chaId}`, desc: 'd0', firstMessage: 'f0', systemPrompt: 's0', creatorNotes: '', backgroundHTML: '',
    chatPage: 0, chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    globalLore: [], customscript: [], alternateGreetings: ['g0'], triggerscript: [], ...extra,
})

const character = (chaId: string): Row => (DBState.db.characters as unknown as Row[]).find((row) => row.chaId === chaId)!

type Options = SetupOptions & { readsAppData?: boolean, assistantId?: string | null }

/** The production runner as the desktop boot supplies it, with two closed characters, both allowed to the assistant. */
async function desktop(options: Options = {}, seams: Partial<ScheduledRunSeams> = {}): Promise<void> {
    const assistantId = options.assistantId === undefined ? ASSISTANT : options.assistantId
    h = await setup({ itemExtra: { tools: true }, auth: WITH_APP_DATA, conversationExtra: { mode: 'hybrid', assistantId }, ...options })
    Object.assign(DBState.db as unknown as Row, {
        utilityAssistants: [{ v: 1, id: ASSISTANT, name: 'A', presetId: 'p1', readsAppData: options.readsAppData ?? true, readsEpoch: EPOCH }],
        characters: [mk('C'), mk('D')], characterOrder: ['C', 'D'], modules: [], enabledModules: [], personas: [{ id: 'p', name: 'Me', personaPrompt: 'old persona', note: '', icon: '' }],
        selectedPersona: 0, botPresets: [], botPresetsId: 0, loadouts: [], plugins: [], temperature: 80, username: 'Me', personaPrompt: 'old persona',
    })
    // The arm's hash is over the item and the model of the preset the run uses, both unchanged by the rows above.
    const item = (DBState.db.utilitySchedules as unknown[])[0]
    const hash = await scheduleArmHash(item, scheduleRunModel(DBState.db, DBState.db.taskPresets[0])) as string
    h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: makeArm(hash, SLOT_AT - 3_600_000, options.auth ?? WITH_APP_DATA) } })
    await addReadGrant(ASSISTANT, 'C', EPOCH)
    await addReadGrant(ASSISTANT, 'D', EPOCH)
    const all: ScheduledRunSeams = {
        ...h.seams, loopFor: desktopLoop,
        // What the desktop boot's page report does.
        pageReport: async (report) => {
            reports.push(report)
            applies.push(applyRunCards(report))
            await reportPageRun(report)
        },
        ...seams,
    }
    runner = createScheduledRunner(all)
}

type Sent = { tools?: Array<{ name: string, description: string }>, toolLoop: ToolLoopState }

const open = (loop: ToolLoopState, id: string) => callMCPTool('app_open_character', { id }, { mcpURL: 'internal:appdata', toolLoop: loop })
const describe_ = (loop: ToolLoopState, description: string) => callMCPTool('iris-propose-character-edit', { description }, { mcpURL: 'internal:iris', toolLoop: loop })
const remove = (loop: ToolLoopState, id: string) => callMCPTool('iris-propose-character-delete', { id }, { mcpURL: 'internal:iris', toolLoop: loop })

/** The provider calls the given tools, then answers. */
function provider(round: (loop: ToolLoopState) => Promise<unknown>, reply = 'Done.'): Sent[] {
    const sent: Sent[] = []
    rig.request.mockImplementation(async (arg: Sent) => {
        sent.push(arg)
        await round(arg.toolLoop)
        return { type: 'success', result: reply }
    })
    return sent
}

/** Suggests a new description for each of the closed characters. */
const suggestBoth = async (loop: ToolLoopState): Promise<void> => {
    await open(loop, 'C')
    await describe_(loop, 'new C')
    await open(loop, 'D')
    await describe_(loop, 'new D')
}

const turns = () => getSavedConversation(CONVERSATION_ID)!.turns
function cards(): Array<{ kind: string, left?: string, outcome?: string }> {
    const read = readIrisCardShapes(turns().at(-1)!)
    if (read.kind !== 'items') {
        return []
    }
    return read.items.map((shape) => shape.kind === 'pending' ? { kind: 'pending', ...(shape.item.left === undefined ? {} : { left: shape.item.left }) }
        : shape.kind === 'decided' ? { kind: 'decided', outcome: shape.item.outcome } : { kind: 'unknown' })
}

async function run(): Promise<void> {
    await runner!.trigger()
    await Promise.all(applies)
}

/** Runs `between` after the reply was stored and saved, and before the first card is applied. */
function beforeApply(between: () => unknown): Partial<ScheduledRunSeams> {
    return {
        pageReport: async (report) => {
            reports.push(report)
            await between()
            applies.push(applyRunCards(report))
        },
    }
}

describe('a schedule with the app-data switch on', () => {
    test('the run ends done, the reply holds the cards, and they are applied to closed characters', async () => {
        await desktop()
        const sent = provider(suggestBoth)

        await run()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(reports[0].replied).toBe(true)
        expect([character('C').desc, character('D').desc]).toEqual(['new C', 'new D'])
        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }, { kind: 'decided', outcome: 'applied' }])
        const names = sent[0].tools!.map((tool) => tool.name)
        expect(names).toContain('app_read')
        expect(names).toContain('iris-propose-character-edit')
    })

    test('a suggestion for the settings needs no character, and no open character is changed or selected', async () => {
        await desktop()
        provider((loop) => callMCPTool('iris-propose-settings-edit', { temperature: 40 }, { mcpURL: 'internal:iris', toolLoop: loop }))

        await run()

        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }])
        expect((DBState.db as unknown as Row).temperature).toBe(40)
    })

    test('a delete of a closed allowed character goes to the trash', async () => {
        await desktop()
        provider((loop) => remove(loop, 'C'))

        await run()

        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }])
        expect(character('C').trashTime).toBeDefined()
    })

    test('a delete whose permission was removed after the suggestion stays a card for the permission', async () => {
        await desktop({}, beforeApply(() => removeReadGrant(ASSISTANT, 'C')))
        provider((loop) => remove(loop, 'C'))

        await run()

        expect(cards()).toEqual([{ kind: 'pending', left: 'permission' }])
        expect(character('C').trashTime).toBeUndefined()
    })

    test('a one-time schedule applies after its ledger entry settled', async () => {
        await desktop({ itemExtra: { tools: true, trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-19' } } } })
        provider(suggestBoth)
        let settled: unknown = null
        applies = []

        await runner!.trigger()
        settled = h.ledger()?.state
        await Promise.all(applies)

        expect(settled).toBe('done')
        expect(character('C').desc).toBe('new C')
    })

    test('with the switch off the run offers, stores and reports what it did before', async () => {
        await desktop({ auth: { tools: true, files: false } })
        const sent = provider(suggestBoth)

        await run()

        expect(sent[0].tools!.map((tool) => tool.name).filter((name) => name.startsWith('app_') || name.startsWith('iris-'))).toEqual([])
        expect(turns().at(-1)).not.toHaveProperty('irisCards')
        expect(character('C').desc).toBe('d0')
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('an assistant that does not read app data gives no tools and one refused row', async () => {
        await desktop({ readsAppData: false })
        const sent = provider(suggestBoth)

        await run()

        expect(sent[0].tools!.map((tool) => tool.name)).not.toContain('app_read')
        expect(turns().at(-1)).not.toHaveProperty('irisCards')
        expect(reports[0].tools?.exceptions.filter((row) => row.tool === 'app_read')).toEqual([{ tool: 'app_read', cap: null, outcome: 'denied', reason: 'refused', n: 1 }])
    })

    test('the advertised tools expect no person to answer', async () => {
        await desktop()
        const sent = provider(async () => { })

        await run()

        const texts = JSON.stringify(sent[0].tools)
        for (const phrase of ['taps Apply', 'the user applies', 'Wait for the user', 'may ask the user', 'only while that character is open']) {
            expect(texts, phrase).not.toContain(phrase)
        }
        expect(texts).toContain('The app applies it after this reply.')
    })

    test('a read of a character without permission is one refused row', async () => {
        await desktop()
        await removeReadGrant(ASSISTANT, 'D')
        provider((loop) => callMCPTool('app_read', { kind: 'character', id: 'D', part: 'info' }, { mcpURL: 'internal:appdata', toolLoop: loop }))

        await run()

        expect(reports[0].tools?.exceptions).toEqual([{ tool: 'app_read', cap: null, outcome: 'denied', reason: 'refused', n: 1 }])
    })
})

describe('cards that are not applied', () => {
    test('a field edited after the reply is left as changed, and not settled', async () => {
        await desktop({}, beforeApply(() => { character('C').desc = 'mine' }))
        provider(suggestBoth)

        await run()

        expect(character('C').desc).toBe('mine')
        expect(cards()).toEqual([{ kind: 'pending', left: 'changed' }, { kind: 'decided', outcome: 'applied' }])
    })

    test('a run that is not done applies nothing and keeps nothing held', async () => {
        await desktop()
        provider(async (loop) => { await suggestBoth(loop) })
        h.loop.auto = false
        h.loop.stopped = true

        await run()

        expect(reports.every((report) => !report.replied)).toBe(true)
        expect([character('C').desc, character('D').desc]).toEqual(['d0', 'd0'])
    })

    test('the switch turned off during the run refuses the next call and leaves the earlier card', async () => {
        await desktop()
        const out: unknown[] = []
        provider(async (loop) => {
            await open(loop, 'C')
            await describe_(loop, 'new C')
            const stored = h.file() as { arms: Record<string, { auth?: Row }> }
            delete stored.arms[ITEM_ID].auth!.appData
            h.put(stored)
            out.push(await reading(loop, 'C'))
        })

        await run()

        expect(textOf(out[0])).toContain('Not allowed in this scheduled run')
        expect(cards()).toEqual([{ kind: 'pending', left: 'permission' }])
        expect(character('C').desc).toBe('d0')
    })

    test('the switch turned off between two cards leaves the rest', async () => {
        await desktop()
        provider(suggestBoth)
        let reads = 0
        const snapshot = h.port.snapshot.bind(h.port)
        let off = false
        const port = { ...h.port, snapshot: async (items: Parameters<typeof snapshot>[0]) => {
            if (off) {
                reads += 1
                if (reads === 2) {
                    const stored = h.file() as { arms: Record<string, { auth?: Row }> }
                    delete stored.arms[ITEM_ID].auth!.appData
                    h.put(stored)
                }
            }
            return await snapshot(items)
        } }
        runner!.stop()
        runner = createScheduledRunner({ ...h.seams, port, loopFor: desktopLoop, pageReport: async (report) => { off = true; applies.push(applyRunCards(report)) } })

        await run()

        expect([character('C').desc, character('D').desc]).toEqual(['new C', 'd0'])
        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }, { kind: 'pending', left: 'permission' }])
    })

    test('a permission removed for a character leaves its card', async () => {
        await desktop({}, beforeApply(() => removeReadGrant(ASSISTANT, 'D')))
        provider(suggestBoth)

        await run()

        expect([character('C').desc, character('D').desc]).toEqual(['new C', 'd0'])
        expect(cards()[1]).toEqual({ kind: 'pending', left: 'permission' })
    })

    test('the assistant turning off app data leaves every card', async () => {
        await desktop({}, beforeApply(() => { (DBState.db.utilityAssistants as unknown as Row[])[0].readsAppData = false }))
        provider(suggestBoth)

        await run()

        expect([character('C').desc, character('D').desc]).toEqual(['d0', 'd0'])
        expect(cards()).toEqual([{ kind: 'pending', left: 'permission' }, { kind: 'pending', left: 'permission' }])
    })

    test('work that keeps the app busy leaves every card as busy', async () => {
        const { beginBusy } = await import('../../../memory/busyActions')
        let done: (() => void) | null = null
        await desktop({}, beforeApply(() => {
            const handle = beginBusy('import')
            done = () => handle.end()
        }))
        provider(suggestBoth)

        await run()
        ;(done as (() => void) | null)?.()

        expect(cards()).toEqual([{ kind: 'pending', left: 'busy' }, { kind: 'pending', left: 'busy' }])
        expect(character('C').desc).toBe('d0')
    })

    test('a sealed state file leaves every card as busy, not as a permission', async () => {
        const state = await import('../scheduleState')
        await desktop({}, beforeApply(() => { vi.spyOn(state, 'scheduleStateSealed').mockReturnValue(true) }))
        provider(suggestBoth)

        await run()

        expect(cards()).toEqual([{ kind: 'pending', left: 'busy' }, { kind: 'pending', left: 'busy' }])
    })

    test('an open popup editor leaves edits and lets a delete go on', async () => {
        await desktop({}, beforeApply(() => { popUpEditorStore.open = true }))
        provider(async (loop) => {
            await open(loop, 'C')
            await describe_(loop, 'new C')
            await remove(loop, 'D')
        })

        await run()

        expect(cards()).toEqual([{ kind: 'pending', left: 'editor' }, { kind: 'decided', outcome: 'applied' }])
        expect(character('C').desc).toBe('d0')
        expect(character('D').trashTime).toBeDefined()
    })

    test('work in a character leaves its delete as busy', async () => {
        let end: (() => void) | null = null
        await desktop({}, beforeApply(() => {
            const work = registerWork({ chaId: 'C' } as never)
            end = () => (work as unknown as { end: () => void }).end()
        }))
        provider((loop) => remove(loop, 'C'))

        await run()
        ;(end as (() => void) | null)?.()

        expect(cards()).toEqual([{ kind: 'pending', left: 'busy' }])
        expect(character('C').trashTime).toBeUndefined()
    })

    test('a private character is left as private', async () => {
        await desktop({}, beforeApply(() => { character('C').license = 'private' }))
        provider(suggestBoth)

        await run()

        expect(cards()[0]).toEqual({ kind: 'pending', left: 'private' })
        expect(cards()[1]).toEqual({ kind: 'decided', outcome: 'applied' })
    })

    test('a save lock that never ran the write leaves the card', async () => {
        await desktop({}, beforeApply(() => { posted.lock = false }))
        provider(suggestBoth)

        await run()

        expect(cards()).toEqual([{ kind: 'pending', left: 'failed' }, { kind: 'pending', left: 'failed' }])
        expect(character('C').desc).toBe('d0')
    })

    test('a placeholder character is loaded for its card and offered to be put back', async () => {
        await desktop()
        await putBackCharacters()
        const placeholder = (chaId: string): boolean => typeof character(chaId).coldstorage === 'string'
        const nominated = vi.spyOn(putBack, 'nominateForPutBack')
        provider(async (loop) => {
            await open(loop, 'C')
            await describe_(loop, 'new C')
            await remove(loop, 'D')
        })
        expect([placeholder('C'), placeholder('D')]).toEqual([true, true])

        await run()

        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }, { kind: 'decided', outcome: 'applied' }])
        expect(character('C').desc).toBe('new C')
        expect(character('D').trashTime).toBeTypeOf('number')
        expect(nominated.mock.calls.map((call) => call[0])).toEqual(['C', 'D'])
    })

    test('a placeholder module is loaded for its card and let go', async () => {
        await desktop()
        const body = storedModule({ id: 'M1', name: 'Mod', description: 'md', lorebook: [], regex: [], trigger: [] } as JsonObject)
        const stub = (): Row => moduleStubOf({ ...moduleEntryFields(body as JsonObject), unit: ['u1', 10, 0], al: ['a1', 0, 0, 1], il: null })
        const modules = (): Row[] => (DBState.db as unknown as { modules: Row[] }).modules
        ;(DBState.db as unknown as Row).modules = [stub()]
        character('C').modules = ['M1']
        await putBackCharacters()
        registerModuleLoader(async () => {
            modules()[0] = JSON.parse(JSON.stringify(body)) as Row
            return modules()[0] as unknown as Awaited<ReturnType<Parameters<typeof registerModuleLoader>[0]>>
        })
        provider(async (loop) => {
            await open(loop, 'C')
            await callMCPTool('iris-propose-module-edit', { module: 'M1', name: 'Renamed' }, { mcpURL: 'internal:iris', toolLoop: loop })
            // Put back between the suggestion and the apply.
            modules()[0] = stub()
        })

        await run()

        expect(cards()).toEqual([{ kind: 'decided', outcome: 'applied' }])
        expect(modules()[0].name).toBe('Renamed')
        expect(moduleHeld('M1')).toBe(false)
    })

    test('the next run is told what was applied', async () => {
        await desktop()
        provider(suggestBoth)
        await run()
        const sent = provider(async () => { })
        h.clock.now += 86_400_000

        await run()

        const messages = JSON.stringify((sent[0] as unknown as { formated: unknown }).formated)
        expect(messages).toContain('[Note]')
    })
})

const reading = (loop: ToolLoopState, id: string) => callMCPTool('app_read', { kind: 'character', id, part: 'info' }, { mcpURL: 'internal:appdata', toolLoop: loop })
const textOf = (result: unknown): string => JSON.stringify(result)

// T32, a guard: the desktop app sets no `halt`, so a permission that can't be read is still written on every card.
describe('without halt every card gets the reason it got before', () => {
    /** A desktop run whose two cards are applied over a claim port that answers as `snapshot` says, with the reads counted. */
    async function appliedWith(snapshot: ((real: Harness['port']['snapshot']) => Harness['port']['snapshot']) | null, between: () => unknown = () => { }): Promise<{ reads: number }> {
        const counted = { reads: 0 }
        let applying = false
        await desktop()
        const real = h.port.snapshot.bind(h.port)
        const port = { ...h.port, snapshot: async (items: Parameters<typeof real>[0]) => {
            if (!applying) {
                return await real(items)
            }
            // The runner's own pass reads the state too; only the reads a card asks for are counted.
            counted.reads += new Error().stack?.includes('readAuth') === true ? 1 : 0
            return await (snapshot === null ? real : snapshot(real))(items)
        } }
        runner!.stop()
        runner = createScheduledRunner({ ...h.seams, port, loopFor: desktopLoop, pageReport: async (report) => {
            await between()
            applying = true
            applies.push(applyRunCards(report))
        } })
        provider(suggestBoth)
        await run()
        return counted
    }

    const BOTH = [{ kind: 'pending', left: 'permission' }, { kind: 'pending', left: 'permission' }]

    test('a state that cannot be read', async () => {
        await appliedWith(() => async () => ({ ok: false, reason: 'unreadable' }) as never)

        expect(cards()).toEqual(BOTH)
    })

    test('a read that rejects', async () => {
        await appliedWith(() => async () => { throw new Error('lost') })

        expect(cards()).toEqual(BOTH)
    })

    test('a damaged "Always" file', async () => {
        await appliedWith(null, async () => {
            const { APPDATA_READ_GRANTS_KEY } = await import('../../../mcp/appdata/appDataReadGrants')
            const { getAppStore } = await import('../../../../storage/store/appStore')
            await (await getAppStore()).write(APPDATA_READ_GRANTS_KEY, new TextEncoder().encode('{'), 'unconditional')
        })

        expect(cards()).toEqual(BOTH)
        expect([character('C').desc, character('D').desc]).toEqual(['d0', 'd0'])
    })

    test('a refused save lock: the permission is read once per card tried, never again after `failed`', async () => {
        const { reads } = await appliedWith(null, () => { posted.lock = false })

        expect(cards()).toEqual([{ kind: 'pending', left: 'failed' }, { kind: 'pending', left: 'failed' }])
        expect(reads).toBe(2)
    })
})

describe('the loop a run gets', () => {
    test('only "Always" admits a character: not a conversation-long permission of the page, not the open character', async () => {
        await desktop()
        await removeReadGrant(ASSISTANT, 'D')
        recordConversationGrant(CONVERSATION_ID, ASSISTANT, 'D', EPOCH)
        selIdState.selId = 1
        const out: unknown[] = []
        provider(async (loop) => {
            out.push(await reading(loop, 'D'), await reading(loop, 'C'))
        })

        await run()

        expect(textOf(out[0])).not.toContain('desc')
        expect(textOf(out[0])).not.toContain('d0')
        expect(textOf(out[1])).toContain('d0')
    })

    test('older cards that wait do not use up the limits, and a limit hit marks the reply full', async () => {
        await desktop()
        const older = { tool: 'iris-propose-settings-edit', target: { k: 'settings' as const }, args: { temperature: 1 }, fp: 'x' }
        const oldDelete = { tool: 'iris-propose-character-delete', target: { k: 'character' as const, id: 'D' }, args: {}, fp: 'x' }
        appendUserTurn(CONVERSATION_ID, { id: 'old-u', role: 'user', content: 'x', at: 1 }, null)
        settleAssistantTurn(CONVERSATION_ID, { id: 'old-a', role: 'assistant', content: 'y', at: 2, state: 'done', irisCards: irisCardsMember([older, older, older, oldDelete]) }, 100_000)
        ;(DBState.db as unknown as Row).irisCardLimit = 2
        provider(async (loop) => {
            await remove(loop, 'C')
            await open(loop, 'D')
            await describe_(loop, 'new D')
            await describe_(loop, 'newer D')
        })

        await run()

        const read = readIrisCardShapes(turns().at(-1)!)
        expect(read.kind === 'items' ? read.items.length : 0).toBe(2)
        expect(read.kind === 'items' ? read.items.map((shape) => shape.kind !== 'unknown' && shape.item.tool) : []).toEqual(['iris-propose-character-delete', 'iris-propose-character-edit'])
        expect(read.kind === 'items' && read.full).toBe(true)
    })

    test('the server runner gets the same app-data tools and its gate lets them read', async () => {
        await desktop({}, { loopFor: unattendedLoopFor })
        const out: unknown[] = []
        const sent = provider(async (loop) => { out.push(await reading(loop, 'C')) })

        await run()

        const names = sent[0].tools!.map((tool) => tool.name)
        expect(names).toContain('app_read')
        expect(names).toContain('iris-propose-character-edit')
        expect(textOf(out[0])).not.toContain('Not allowed in this scheduled run')
        expect(reports[0].tools?.exceptions ?? []).toEqual([])
    })

    const goingOn = (earlier: ContinuedLoopRun['earlier']): ContinuedLoopRun => ({
        id: ITEM_ID, slot: '2026-12-19T11:55', slotAt: SLOT_AT, mode: 'hybrid', conversationId: CONVERSATION_ID, assistantId: ASSISTANT, tokensLeft: null,
        policy: 'deny', signal: new AbortController().signal, copy: { model: 'gpt4o' } as never, request: async () => ({ type: 'fail', result: '' }) as never,
        readAuth: async () => WITH_APP_DATA, usage: () => { }, end: () => { }, earlier,
    })

    test.each([['an empty list', []], ['rows', [{ tool: 'folder_write', path: 'a.txt', outcome: 'ran' as const }]]])('a part of the desktop app that goes on, with %s of earlier steps, is offered the suggestion tools', async (_name, earlier) => {
        await desktop()
        const loop = await unattendedLoopFor(goingOn(earlier), async () => null)

        const names = loop!.tools!.map((tool) => tool.name)
        expect(names).toContain('iris-propose-character-edit')
        expect(names).toContain('app_open_character')
        expect(loop!.cards).toBeDefined()
        expect(loop!.pausedCards).toBeDefined()
    })

    test('a part that goes on with a server folder is offered the suggestion tools, with cards to keep', async () => {
        await desktop()
        const loop = await unattendedLoopFor(goingOn([]))

        const names = loop!.tools!.map((tool) => tool.name)
        expect(names).toContain('iris-propose-character-edit')
        expect(names).toContain('app_open_character')
        expect(loop!.cards).toBeDefined()
        expect(loop!.pausedCards).toBeDefined()
    })
})

describe('the held facts', () => {
    test('a report without a saved reply drops them', async () => {
        await desktop({}, { pageReport: async (report) => { reports.push(report) } })
        provider(suggestBoth)
        await runner!.trigger()

        await applyRunCards({ run: reports[0].run, replied: false })
        await applyRunCards({ run: reports[0].run, replied: true })

        expect([character('C').desc, character('D').desc]).toEqual(['d0', 'd0'])
        expect(cards()).toEqual([{ kind: 'pending' }, { kind: 'pending' }])
    })
})
