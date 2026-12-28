// @vitest-environment happy-dom

/**
 * The suggestion cards of a desktop run that stops to ask: kept in the waiting call, numbered over every part, put on the
 * landed turn and applied after its covered save. REAL: the runner, the desktop pause store and landing, the claim port, the
 * conversation writer, the loop and gate, the app-data and Iris clients, the card sink, the card apply and its writers.
 * FAKE: the model (the scripted provider calls the tools itself), the folder side behind the invoke wire, the byte store,
 * the save loop, the toast host and the clock.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig as runRig } from './scheduledRunRig'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const posted = vi.hoisted(() => ({ toasts: [] as Array<{ kind: string, text: string }>, lock: true }))

/** The schedule state lives in the run harness's store, everything else (pauses, consent, journal, log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
vi.mock('src/ts/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/platform')>()), isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: () => { } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string }) => { posted.toasts.push(init); return 1 },
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: () => { } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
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
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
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


import { popUpEditorStore, DBState } from '../../../../stores.svelte'
import { callMCPTool } from '../../../mcp/mcp'
import { addReadGrant, removeReadGrant } from '../../../mcp/appdata/appDataReadGrants'
import { undoHybridCard } from '../../../../iris/irisCardApply'
import { boundAssistantTurn, turnBytes, type Turn } from '../../conversations/conversationModel'
import { readIrisCardShapes } from '../../conversations/irisCards'
import { startUtilityRun, abortAllUtilityRuns } from '../../utilityRuns.svelte'
import * as runCardApply from '../runCardApply'
import { flush, CONVERSATION_ID, ITEM_ID } from './scheduledRunHarness'
import { ASSISTANT, createDesktopRig, EPOCH, HOUR, KEY, PAIR_IDS, TOOL_PAUSES_STORE_KEY, write, type DesktopRig, type RigStart } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

/** The applies the landing started, awaited by the tests that need them done. */
let applies: Promise<void>[] = []

beforeEach(() => {
    posted.toasts = []
    posted.lock = true
    popUpEditorStore.open = false
    applies = []
    desk.beforeEach()
    runCardApply.resetRunCardsForTests()
    const apply = runCardApply.applyRunCards
    vi.spyOn(runCardApply, 'applyRunCards').mockImplementation((report) => {
        const done = apply(report)
        applies.push(done)
        return done
    })
})
afterEach(() => desk.afterEach())

/** Lets the applies the landing started end; it does not fail when none started. */
async function settle(): Promise<void> {
    await flush()
    await Promise.all(applies)
}

type Row = Record<string, unknown>

const character = (chaId: string): Row => (DBState.db.characters as unknown as Row[]).find((row) => row.chaId === chaId)!
const assistant = (): Row => (DBState.db.utilityAssistants as unknown as Row[])[0]
const persona = (): Row => (DBState.db as unknown as { personas: Row[] }).personas[0]
const temperature = (): unknown => (DBState.db as unknown as Row).temperature
const setLimit = (turnBytesLimit: number) => { Object.assign(DBState.db as unknown as Row, { utilityHistoryLimits: { turnBytes: turnBytesLimit } }) }

const iris = (loop: ToolLoopState, tool: string, args: Row) => callMCPTool(tool, args, { mcpURL: 'internal:iris', toolLoop: loop })
const open = (loop: ToolLoopState, id: string) => callMCPTool('app_open_character', { id }, { mcpURL: 'internal:appdata', toolLoop: loop })
async function describeCharacter(loop: ToolLoopState, id: string, text = `new ${id}`): Promise<unknown> {
    await open(loop, id)
    return await iris(loop, 'iris-propose-character-edit', { description: text })
}

/** Request 1 suggests with `first` and asks about a change; request 2 suggests with `second`. */
function parts(first: (loop: ToolLoopState) => Promise<unknown>, second: (loop: ToolLoopState) => Promise<unknown> = async () => { }) {
    return async (loop: ToolLoopState, request: number) => {
        if (request === 1) {
            await first(loop)
            await write(loop)
        } else if (request === 2) {
            await second(loop)
        }
    }
}

const suggestC = (loop: ToolLoopState) => describeCharacter(loop, 'C')
const suggestD = (loop: ToolLoopState) => describeCharacter(loop, 'D')

async function start(options: RigStart = {}): Promise<void> {
    await desk.start({ appData: true, round: parts(suggestC, suggestD), ...options })
}

/** The first pass stores the question; the answer and the next pass follow. */
async function answered(d: 'once' | 'deny' = 'once'): Promise<void> {
    await desk.pause()
    expect((await desk.answer(d)).status).toBe(200)
    await desk.runner.trigger()
    await settle()
}

const landed = (): Turn => desk.turns().at(-1)!

type Card = { n: number, tool: string, kind: string, left?: string, outcome?: string }

function cards(turn: Turn = landed()): Card[] {
    const read = readIrisCardShapes(turn)
    if (read.kind !== 'items') {
        return []
    }
    return read.items.flatMap((shape): Card[] => shape.kind === 'unknown' ? [] : [{
        n: shape.n, tool: shape.item.tool, kind: shape.kind,
        ...(shape.kind === 'pending' && shape.item.left !== undefined ? { left: shape.item.left } : {}),
        ...(shape.kind === 'decided' ? { outcome: shape.item.outcome } : {}),
    }])
}

const EDIT = 'iris-propose-character-edit'
const applied = (n: number, tool = EDIT): Card => ({ n, tool, kind: 'decided', outcome: 'applied' })
const pending = (n: number, left?: string, tool = EDIT): Card => ({ n, tool, kind: 'pending', ...(left === undefined ? {} : { left }) })
const descriptions = () => [character('C').desc, character('D').desc]

describe('A1: the cards of every part are applied when the reply lands', () => {
    test.each(['once', 'deny'] as const)('after %s', async (d) => {
        await start({ round: parts(async (loop) => { await suggestC(loop); await iris(loop, 'iris-propose-persona-edit', { persona: 'p', description: 'new persona' }) }, suggestD) })

        await answered(d)

        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(cards()).toEqual([applied(1), applied(2, 'iris-propose-persona-edit'), applied(3)])
        expect(descriptions()).toEqual(['new C', 'new D'])
        expect(persona().personaPrompt).toBe('new persona')
        expect(desk.userTurns(2).at(-1)).toContain('[Suggested earlier in this same task, before it waited for approval. These suggestions are kept. Do not make them again:\n- iris-propose-character-edit C {"description":"new C"}\n- iris-propose-persona-edit p {"description":"new persona"}\nContinue with what is left of the task.]')

        expect(await undoHybridCard(CONVERSATION_ID, PAIR_IDS[1], 2)).not.toBe('ignored')
        expect(persona().personaPrompt).toBe('old persona')
    })
})

describe('A2: a restart before the answer', () => {
    test('the cards of the entry are applied, and a text edited meanwhile is left', async () => {
        await start()
        await desk.pause()
        desk.newRunner()
        runCardApply.resetRunCardsForTests()
        character('C').desc = 'mine'
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([pending(1, 'changed'), applied(2)])
        expect(descriptions()).toEqual(['mine', 'new D'])
    })
})

describe('A3: an ending without a reply keeps the cards and applies none', () => {
    const claim = () => ({ id: 'gone-claim', at: desk.now })
    const ENDINGS: Array<{ name: string, both?: boolean, reach: () => Promise<void> }> = [
        {
            name: 'the question expired', reach: async () => {
                await desk.pause()
                desk.harness.clock.now += 6 * HOUR
                await desk.runner.trigger()
            },
        },
        {
            name: 'the schedule was saved', reach: async () => {
                await desk.pause()
                ;(DBState.db.utilitySchedules as unknown as Row[])[0].updatedAt = desk.now
                await desk.runner.trigger()
            },
        },
        {
            name: 'the app closed while a part ran', reach: async () => {
                await desk.pause()
                expect((await desk.answer()).status).toBe(200)
                desk.editEntry((entry) => { Object.assign(entry, { state: 'continuing', claim: claim() }) })
                await desk.runner.trigger()
            },
        },
        {
            name: 'the allowed change failed', reach: async () => {
                await desk.pause()
                const reply = desk.folder.fw.reply
                desk.folder.fw.reply = (cmd, args, options) => {
                    if (cmd === 'folder_write') {
                        throw new Error('disk')
                    }
                    return reply(cmd, args, options)
                }
                expect((await desk.answer()).status).toBe(200)
                await desk.runner.trigger()
            },
        },
        {
            name: 'a chat run started after the claim', reach: async () => {
                await desk.pause()
                expect((await desk.answer()).status).toBe(200)
                const store = h.store!
                const original = store.write.bind(store)
                let chat: ReturnType<typeof startUtilityRun> = null
                store.write = async (key, bytes, condition) => {
                    const done = await original(key, bytes, condition)
                    if (key === TOOL_PAUSES_STORE_KEY && chat === null) {
                        chat = startUtilityRun(CONVERSATION_ID)
                    }
                    return done
                }
                await desk.runner.trigger()
                expect(chat).not.toBeNull()
                ;(chat as ReturnType<typeof startUtilityRun>)!.end()
                await desk.runner.trigger()
            },
        },
        {
            name: 'the provider failed after a second suggestion', both: true, reach: async () => {
                desk.failRequest(2)
                await answered()
            },
        },
        {
            name: 'it was stopped while the question was being stored', reach: async () => {
                const store = h.store!
                const original = store.write.bind(store)
                let stopped = false
                store.write = async (key, bytes, condition) => {
                    if (key === TOOL_PAUSES_STORE_KEY && !stopped) {
                        stopped = true
                        abortAllUtilityRuns()
                    }
                    return await original(key, bytes, condition)
                }
                await desk.runner.trigger()
                expect(stopped).toBe(true)
            },
        },
    ]

    test.each(ENDINGS)('$name', async ({ both, reach }) => {
        await start()

        await reach()
        await settle()

        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(cards()).toEqual(both === true ? [pending(1), pending(2)] : [pending(1)])
        expect(descriptions()).toEqual(['d0', 'd0'])
        expect(applies).toEqual([])
        expect(desk.entry()).toBeUndefined()
    })

    test('a deleted conversation takes the question and applies nothing', async () => {
        await start()
        await desk.pause()
        ;(DBState.db as unknown as Row).utilityConversations = []

        await desk.runner.trigger()
        await settle()

        expect(desk.entry()).toBeUndefined()
        expect(applies).toEqual([])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })
})

describe('A4: several questions', () => {
    const settings = (loop: ToolLoopState) => iris(loop, 'iris-propose-settings-edit', { temperature: 40 })

    test('three questions with a card in each part: none is lost or doubled', async () => {
        await start({
            round: async (loop, n) => {
                if (n <= 3) {
                    await [suggestC, suggestD, settings][n - 1](loop)
                    await write(loop, `f${n}.txt`)
                }
            },
        })
        await desk.pause()

        for (let question = 1; question <= 3; question++) {
            expect(desk.entry()).toMatchObject({ state: 'waiting', question })
            expect((await desk.answer()).status).toBe(200)
            await desk.runner.trigger()
        }
        await settle()

        expect(cards()).toEqual([applied(1), applied(2), applied(3, 'iris-propose-settings-edit')])
        expect(descriptions()).toEqual(['new C', 'new D'])
        expect(temperature()).toBe(40)
    })

    test('a part without app data keeps the earlier cards', async () => {
        await start({
            round: async (loop, n) => {
                if (n === 1) {
                    await suggestC(loop)
                    await write(loop, 'f1.txt')
                } else if (n === 2) {
                    await write(loop, 'f2.txt')
                } else if (n === 3) {
                    await suggestD(loop)
                }
            },
        })
        await desk.pause()
        assistant().readsAppData = false
        expect((await desk.answer()).status).toBe(200)
        await desk.runner.trigger()
        expect(desk.entry()).toMatchObject({ state: 'waiting', question: 2 })
        assistant().readsAppData = true
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([applied(1), applied(2)])
        expect(descriptions()).toEqual(['new C', 'new D'])
    })
})

describe('A5: a permission turned off leaves the cards', () => {
    test('reading app data turned off while the question waits', async () => {
        await start()
        await desk.pause()
        assistant().readsAppData = false
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([pending(1, 'permission')])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })

    test('reading turned off and on again while the question waits, with a later part that suggests', async () => {
        await start()
        await desk.pause()
        assistant().readsEpoch = 'e2'
        await addReadGrant(ASSISTANT, 'C', 'e2')
        await addReadGrant(ASSISTANT, 'D', 'e2')
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([pending(1, 'permission'), pending(2, 'permission')])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })

    test('the schedule switch turned off after the run went on', async () => {
        await start({
            round: parts(suggestC, async (loop) => {
                await suggestD(loop)
                const stored = desk.harness.file() as { arms: Record<string, { auth?: Row }> }
                delete stored.arms[ITEM_ID].auth!.appData
                desk.harness.put(stored)
            }),
        })

        await answered()

        expect(cards()).toEqual([pending(1, 'permission'), pending(2, 'permission')])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })

    test('scheduled runs turned off after the run went on', async () => {
        await start({
            round: parts(suggestC, async (loop) => {
                await suggestD(loop)
                const stored = desk.harness.file() as { runs: Row }
                stored.runs.on = false
                desk.harness.put(stored)
            }),
        })

        await answered()

        expect(cards()).toEqual([pending(1, 'permission'), pending(2, 'permission')])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })

    test('reading app data turned off after the run went on', async () => {
        await start({ round: parts(suggestC, async (loop) => { await suggestD(loop); assistant().readsAppData = false }) })

        await answered()

        expect(cards()).toEqual([pending(1, 'permission'), pending(2, 'permission')])
        expect(descriptions()).toEqual(['d0', 'd0'])
    })

    test('"Always" removed for one character', async () => {
        await start({ round: parts(async (loop) => { await suggestC(loop); await suggestD(loop) }) })
        await desk.pause()
        await removeReadGrant(ASSISTANT, 'D')
        expect((await desk.answer()).status).toBe(200)

        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([applied(1), pending(2, 'permission')])
        expect(descriptions()).toEqual(['new C', 'd0'])
        expect(assistant().readsEpoch).toBe(EPOCH)
    })
})

describe('A6: a repeated suggestion is one card', () => {
    test('the same lorebook add and the same delete at its limit, in both parts', async () => {
        const both = async (loop: ToolLoopState) => {
            await open(loop, 'C')
            await iris(loop, 'iris-propose-lorebook-edit', { changes: [{ op: 'add', comment: 'n' }] })
            await iris(loop, 'iris-propose-character-delete', { id: 'D' })
        }
        await start({ round: parts(both, both) })

        await answered()

        expect(cards()).toEqual([applied(1, 'iris-propose-lorebook-edit'), applied(2, 'iris-propose-character-delete')])
        expect(landed().irisCards).not.toHaveProperty('full')
        expect(character('C').globalLore).toHaveLength(1)
        expect(character('D').trashTime).toBeTypeOf('number')
        expect(desk.userTurns(2).at(-1)).toContain('- iris-propose-character-delete D {}')
    })
})

describe('A7: cards up to the size limit', () => {
    test('one more is refused to the model, and the question is stored, read and landed', async () => {
        const out: unknown[] = []
        await start({
            round: parts(async (loop) => {
                await describeCharacter(loop, 'C', '\uAC00'.repeat(100_000))
                await describeCharacter(loop, 'D', '\uAC00'.repeat(69_000))
                out.push(await describeCharacter(loop, 'C', 'x'.repeat(40_000)))
            }),
        })
        setLimit(0)

        await desk.pause()
        expect((await desk.pauses().read(KEY)).body).toMatchObject({ class: 'live' })
        expect(JSON.stringify(out[0])).toContain('too large')
        expect((await desk.answer()).status).toBe(200)
        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([applied(1), applied(2)])
        expect(landed().irisCards).not.toHaveProperty('full')
        expect(desk.entry()).toBeUndefined()
    })
})

/** The run's save, which reads as not covered while `failing` is set; the conversation itself can still be changed. */
function uncoverableSave() {
    const failing = { value: false }
    const save = () => desk.harness.loop.deps
    const commitDeps: RunCommitDeps = {
        getMarkCount: () => save().getMarkCount(),
        getCommittedMarkCount: () => save().getCommittedMarkCount(),
        afterNextCommit: (callback) => save().afterNextCommit(callback),
        requestSaveNow: () => save().requestSaveNow(),
        isStopped: () => failing.value || save().isStopped(),
        onStopped: (callback) => {
            if (failing.value) {
                callback()
            }
            return save().onStopped(callback)
        },
        setTimer: (fn, ms) => save().setTimer(fn, ms),
        clearTimer: (handle) => save().clearTimer(handle),
        now: () => save().now(),
    }
    return { failing, commitDeps }
}

describe('A7: a suggestion refused at the card limit before the question', () => {
    test('the landed turn says so, though no later part suggests', async () => {
        const persona = (loop: ToolLoopState) => iris(loop, 'iris-propose-persona-edit', { persona: 'p', description: 'new persona' })
        const settings = (loop: ToolLoopState) => iris(loop, 'iris-propose-settings-edit', { temperature: 40 })
        await start({ round: parts(async (loop) => { await suggestC(loop); await suggestD(loop); await persona(loop); await settings(loop) }, async () => { }) })

        await answered()

        expect(cards()).toEqual([applied(1), applied(2), applied(3, 'iris-propose-persona-edit')])
        expect(landed().irisCards).toHaveProperty('full', true)
        expect(temperature()).not.toBe(40)
    })
})

describe('A8: a repeated or cut off landing applies no card twice and resets none', () => {
    async function uncovered(options: RigStart = {}) {
        const save = uncoverableSave()
        await start({ ...options, deps: { commitDeps: save.commitDeps, ...options.deps } })
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        save.failing.value = true
        await desk.runner.trigger()
        await settle()
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(desk.entry()).toBeDefined()
        return save
    }

    test('applied once, and only after the covered save', async () => {
        const save = await uncovered()
        expect(applies).toHaveLength(0)
        expect(cards()).toEqual([pending(1), pending(2)])

        save.failing.value = false
        await desk.runner.trigger()
        await settle()
        await desk.runner.trigger()
        await settle()

        expect(applies).toHaveLength(1)
        expect(cards()).toEqual([applied(1), applied(2)])
    })

    test('a report that fails does not keep the cards from their apply', async () => {
        const save = await uncovered({
            deps: { report: async () => { throw new Error('report') } },
            round: parts(async (loop) => {
                await suggestC(loop)
                await write(loop, 'x.txt', 'y', 'nope')
            }),
        })

        save.failing.value = false
        await desk.runner.trigger()
        await settle()

        expect(cards()).toEqual([applied(1)])
    })

    test('the entry cannot be removed after the apply: the next pass applies nothing', async () => {
        await start()
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        const store = h.store!
        const original = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key === TOOL_PAUSES_STORE_KEY && desk.turnIds().includes(PAIR_IDS[1])) {
                throw new Error('disk full')
            }
            return await original(key, bytes, condition)
        }
        await desk.runner.trigger()
        await settle()
        expect(desk.entry()).toBeDefined()
        expect(cards()).toEqual([applied(1), applied(2)])
        const before = JSON.stringify(desk.turns())

        store.write = original
        await desk.runner.trigger()
        await settle()

        expect(desk.entry()).toBeUndefined()
        expect(applies).toHaveLength(1)
        expect(JSON.stringify(desk.turns())).toBe(before)
    })

    test('the app closed between the save and the apply: the cards stay', async () => {
        const save = await uncovered()
        desk.newRunner()
        save.failing.value = false

        await desk.runner.trigger()
        await settle()

        expect(desk.entry()).toBeUndefined()
        expect(applies).toEqual([])
        expect(cards()).toEqual([pending(1), pending(2)])
    })

    test('the landing answers while the apply is still running', async () => {
        let started = 0
        await start({ deps: { applyCards: () => { started += 1; return new Promise<void>(() => { }) } } })
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)

        const pass = desk.runner.trigger().then(() => 'ended' as const)
        const ended = await Promise.race([pass, new Promise<'hung'>((resolve) => setTimeout(() => resolve('hung'), 4000))])

        expect(ended).toBe('ended')
        expect(started).toBe(1)
        expect(desk.entry()).toBeUndefined()
    })
})

describe('A9: the text is cut only by what the turn holds', () => {
    test('a long reply with cards is one cut of the whole reply for the landed turn', async () => {
        const limit = 16 * 1024
        const reply = 'y'.repeat(40_000)
        await start({ reply, round: parts(async (loop) => { await describeCharacter(loop, 'C', 'z'.repeat(3000)) }), deps: { applyCards: async () => { } } })
        setLimit(limit)

        await answered()

        const turn = landed()
        const whole: Turn = { ...turn, content: reply }
        delete whole.truncated
        expect(cards(turn)).toEqual([pending(1)])
        expect(turn.content.length).toBeLessThan(reply.length)
        expect(turn.content).toBe(boundAssistantTurn(whole, limit).content)
        expect(turnBytes(turn)).toBeLessThanOrEqual(limit)
    })
})
