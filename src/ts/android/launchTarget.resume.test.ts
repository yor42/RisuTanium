// @vitest-environment jsdom

/**
 * The startup resume in the launch order (`./launchTarget`), over the harness of `launchTarget.test.ts`: the REAL
 * last-character restore, recorder and target validation over a fake pick. The resume module is replaced by a seam whose
 * plan the test sets, so these tests own the wiring (claim, precedence, no wait with the preference off, failure falls
 * back to the legacy restore) and nothing of the resume's own decisions. The only mock the base lacks is that module's
 * path, which the base never imports, so the pre-feature base fails on behavior: the restore still picks.
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ChangeCharOutcome } from 'src/ts/characters'

//#region module mocks

const world = vi.hoisted(() => ({ generation: 0, restoring: false, busy: [] as string[] }))
const pickMock = vi.hoisted(() => vi.fn())
const openChatMock = vi.hoisted(() => vi.fn())
const entry = vi.hoisted(() => ({ open: vi.fn(async () => true), leave: vi.fn(async () => undefined) }))
const resume = vi.hoisted(() => ({
    loads: 0,
    importFails: false,
    /** Set by `useRealPlan`: the one registered factory then serves the real plan instead of the seam. */
    realFactory: null as null | (() => Promise<Record<string, unknown>>),
    plan: vi.fn(),
    apply: vi.fn(),
    deps: vi.fn(),
}))

/**
 * Registered per test (not hoisted) so each launch's dynamic import evaluates the factory afresh and a failed load can be staged.
 * It is the only registration for the path: two pending registrations for one path resolve in parallel and the one that
 * finishes last wins, so a test that wants the real plan swaps `resume.realFactory` instead of registering again.
 */
function mockResumeModule(): void {
    vi.doMock('src/lib/Utility/startupResume', () => {
        resume.loads++
        if (resume.importFails) {
            throw new Error('chunk')
        }
        if (resume.realFactory !== null) {
            return resume.realFactory()
        }
        return { planStartupResume: resume.plan, applyStartupResume: resume.apply, productionStartupResumeDeps: resume.deps }
    })
}

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable: makeWritable } = await import('svelte/store')
    // A store that can drop every subscriber, so a recorder or watcher armed by an earlier test cannot
    // answer a later test's selection.
    const stores: Array<{ dropSubscribers(): void }> = []
    function makeStore<T>(initial: T) {
        let value = initial
        const subscribers = new Set<(next: T) => void>()
        const store = {
            subscribe(run: (next: T) => void): () => void {
                subscribers.add(run)
                run(value)
                return () => { subscribers.delete(run) }
            },
            set(next: T): void {
                value = next
                for (const run of [...subscribers]) {
                    run(next)
                }
            },
            update(change: (current: T) => T): void {
                store.set(change(value))
            },
            dropSubscribers(): void {
                subscribers.clear()
            },
        }
        stores.push(store)
        return store
    }
    return {
        DBState: { db: { characters: [] } as unknown as Database },
        selIdState: { selId: -1 },
        selectedCharID: makeStore(-1),
        settingsOpen: makeStore(false),
        OpenRealmStore: makeStore(false),
        botMakerMode: makeStore(false),
        PlaygroundStore: makeStore(0),
        CustomGUISettingMenuStore: makeStore(false),
        alertStore: makeWritable({ type: 'none', msg: '' }),
        dropStoreSubscribersForTest: () => { for (const store of stores) { store.dropSubscribers() } },
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/characters'), () => ({
    changeCharGeneration: () => world.generation,
    supersedeChangeChar: () => { world.generation++ },
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/characterPick'), () => ({
    changeCharOrAlert: pickMock,
}) as unknown as typeof import('src/ts/characterPick'))

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return { getDatabase: () => DBState.db } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/drive/restoreInProgress'), () => ({
    restoreInProgress: () => world.restoring,
}) as unknown as typeof import('src/ts/drive/restoreInProgress'))

vi.mock(import('src/ts/process/memory/busyActions'), () => ({
    busyKinds: () => world.busy,
}) as unknown as typeof import('src/ts/process/memory/busyActions'))

vi.mock(import('src/ts/studio/studioOpen'), async () => {
    const { writable: makeWritable } = await import('svelte/store')
    return { studioOpen: makeWritable(false) } as unknown as typeof import('src/ts/studio/studioOpen')
})

vi.mock(import('src/lib/Utility/utilityGate'), async () => {
    const { writable: makeWritable } = await import('svelte/store')
    return { utilityOpen: makeWritable(false), utilityVisible: () => true } as unknown as typeof import('src/lib/Utility/utilityGate')
})

vi.mock(import('src/lib/Utility/hybridEntry'), () => ({
    openHomeConversation: entry.open,
    openWaitingQuestions: entry.leave,
}) as unknown as typeof import('src/lib/Utility/hybridEntry'))

vi.mock(import('src/lib/UI/Home/homeView.svelte'), () => ({
    homeView: { libraryEngaged: false, libraryRequest: 0 },
}) as unknown as typeof import('src/lib/UI/Home/homeView.svelte'))

vi.mock(import('src/ts/chatShell/chatOpen'), () => ({
    openChatOf: openChatMock,
}) as unknown as typeof import('src/ts/chatShell/chatOpen'))

vi.mock(import('src/ts/process/generationOwnership.svelte'), () => ({
    bumpReplyVersion: vi.fn(),
    isComposerWindowOpen: vi.fn(() => false),
    readReplyVersion: vi.fn(() => 0),
}) as unknown as typeof import('src/ts/process/generationOwnership.svelte'))

vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({
    markCharacterForSave: vi.fn(),
}) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

vi.mock(import('src/ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isAndroidTransport: () => true,
}) as unknown as typeof import('src/ts/storage/tauriByteTransport'))

//#endregion

import * as appStores from 'src/ts/stores.svelte'
import { DBState, selectedCharID, settingsOpen, OpenRealmStore } from 'src/ts/stores.svelte'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { homeView } from 'src/lib/UI/Home/homeView.svelte'
import { LAST_CHARACTER_KEY, writeLastChaId } from 'src/ts/lastCharacterMemory'
import { startKeepAliveService } from './keepAliveService'
import { installLaunchTarget, resetLaunchTargetForTests, startLaunchNavigation } from './launchTarget'

//#region fixtures

interface PendingPick {
    index: number
    land: (outcome?: ChangeCharOutcome) => void
}

let archived: Set<number>
let pending: PendingPick[]

/** Warm character: selects before the first await. Archived: waits for `land`, and loses to a later pick. */
function fakePick(_site: string, index: number): Promise<ChangeCharOutcome | 'error'> {
    const generation = ++world.generation
    if (!archived.has(index)) {
        selectedCharID.set(index)
        return Promise.resolve('selected')
    }
    return new Promise((resolve) => {
        pending.push({
            index,
            land: (outcome = 'selected') => {
                if (outcome === 'selected') {
                    if (generation !== world.generation) {
                        resolve('superseded')
                        return
                    }
                    selectedCharID.set(index)
                }
                resolve(outcome)
            },
        })
    })
}

function chat(id: string): Record<string, unknown> {
    return { id, message: [], note: '', name: id, localLore: [] }
}

function person(chaId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { type: 'character', chaId, name: `${chaId} name`, chats: [chat(`${chaId}-chat`), chat(`${chaId}-chat2`)], ...extra }
}

/** 0 zero (warm), 1 alpha (warm), 2 gamma (archived), 3 beta (trashed), 4 and 5 twins, 6 dup (a chat id twice), 7 hidden. */
function installCharacters(): void {
    DBState.db = {
        didFirstSetup: true,
        characters: [
            person('zero'),
            person('alpha'),
            person('gamma', { coldstorage: 'unit-gamma', chats: [] }),
            person('beta', { trashTime: 5 }),
            person('twin'),
            person('twin'),
            person('dup', { chats: [chat('d'), chat('d')] }),
            person('§playground'),
        ],
    } as unknown as Database
    archived = new Set([2])
}

const characterAt = (index: number): unknown => DBState.db.characters[index]

function hostWith(requestOpenTarget: () => void): { requestOpenTarget: typeof requestOpenTarget } {
    return { requestOpenTarget }
}

/** The host's answer: what `MainActivity` runs in the page. */
function answer(value: unknown): void {
    window.__risuTaniumLaunchTarget?.(value)
}

const remembered = (): string | null => localStorage.getItem(LAST_CHARACTER_KEY)
const sites = (): string[] => pickMock.mock.calls.map((call) => call[0] as string)
const restorePicks = (): number[] => pickMock.mock.calls.filter((call) => call[0] === 'boot.restoreLast').map((call) => call[1] as number)
const openPicks = (): number[] => pickMock.mock.calls.filter((call) => call[0] === 'notification.openChat').map((call) => call[1] as number)

beforeEach(() => {
    vi.useRealTimers()
    ;(appStores as unknown as { dropStoreSubscribersForTest(): void }).dropStoreSubscribersForTest()
    resetLaunchTargetForTests()
    world.generation = 0
    world.restoring = false
    world.busy = []
    pickMock.mockReset()
    pickMock.mockImplementation(fakePick)
    resume.loads = 0
    resume.importFails = false
    resume.realFactory = null
    resume.plan.mockReset()
    resume.apply.mockReset()
    resume.deps.mockReset()
    resume.deps.mockReturnValue({ seam: true })
    resume.apply.mockResolvedValue(true)
    vi.resetModules()
    mockResumeModule()
    openChatMock.mockReset()
    pending = []
    localStorage.clear()
    settingsOpen.set(false)
    studioOpen.set(false)
    utilityOpen.set(false)
    OpenRealmStore.set(false)
    homeView.libraryEngaged = false
    selectedCharID.set(-1)
    installCharacters()
})

afterEach(() => {
    // Home first, so no recorder is left asking about a chat.
    selectedCharID.set(-1)
    document.body.replaceChildren()
    vi.useRealTimers()
    resetLaunchTargetForTests()
    localStorage.clear()
})

//#endregion

/** The literal key, so the test also pins its spelling and runs on a base that lacks the preference module. */
const STARTUP_RESUME_KEY = 'risutanium.hybrid.startupResume'

function prefOn(): void {
    localStorage.setItem(STARTUP_RESUME_KEY, 'on')
}

/** The plan the seam returns when the resume is eligible. */
const OPEN_PLAN = { kind: 'open', id: 'conv-1' } as const

describe('the startup resume claims the launch', () => {
    test('T6: preference on and an eligible plan: the restore does not pick, the resume applies once with the plan', async () => {
        writeLastChaId('alpha')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)

        await startLaunchNavigation()

        expect(restorePicks()).toEqual([])
        expect(resume.apply).toHaveBeenCalledTimes(1)
        expect(resume.apply).toHaveBeenCalledWith(OPEN_PLAN, { seam: true })
        expect(resume.plan).toHaveBeenCalledWith({ seam: true })
        expect(resume.loads).toBe(1)
    })

    test('A7 (i): the recorder is still armed after a resume, so a later character pick is remembered', async () => {
        writeLastChaId('alpha')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)

        await startLaunchNavigation()
        expect(remembered()).toContain('alpha')
        selectedCharID.set(0)
        const list = document.createElement('div')
        list.setAttribute('data-part', 'chat-messages')
        document.body.appendChild(list)

        await vi.waitFor(() => expect(remembered()).toContain('zero'), { timeout: 3000 })
    })

    test('A7 (vi): preference on and no plan: the restore is not claimed and picks as usual', async () => {
        writeLastChaId('alpha')
        prefOn()
        resume.plan.mockReturnValue(null)

        await startLaunchNavigation()

        expect(restorePicks()).toEqual([1])
        expect(resume.apply).not.toHaveBeenCalled()
    })
})

describe('the preference off changes nothing', () => {
    test('T7: the resume module is not loaded, and the restore runs before startLaunchNavigation returns (L9 timing)', () => {
        writeLastChaId('alpha')

        void startLaunchNavigation()

        expect(restorePicks()).toEqual([1])
        expect(resume.loads).toBe(0)
        expect(resume.plan).not.toHaveBeenCalled()
    })

    test('any value other than on is off', async () => {
        writeLastChaId('alpha')
        localStorage.setItem(STARTUP_RESUME_KEY, 'true')

        await startLaunchNavigation()

        expect(restorePicks()).toEqual([1])
        expect(resume.loads).toBe(0)
    })
})

describe('precedence: target, then resume, then restore', () => {
    test('T8, K13: a resolved notification target opens and the resume is neither planned nor applied', async () => {
        writeLastChaId('zero')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)
        installLaunchTarget(hostWith(vi.fn()))
        answer({ chaId: 'alpha', chatId: 'alpha-chat2' })

        await startLaunchNavigation()
        await vi.waitFor(() => expect(openChatMock).toHaveBeenCalledTimes(1))

        expect(openPicks()).toEqual([1])
        expect(restorePicks()).toEqual([])
        expect(resume.plan).not.toHaveBeenCalled()
        expect(resume.apply).not.toHaveBeenCalled()
    })

    test('a tapped reminder conversation opens and the resume is neither planned nor applied', async () => {
        writeLastChaId('zero')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)
        installLaunchTarget(hostWith(vi.fn()))
        answer({ conversationId: 'conv-9' })

        await startLaunchNavigation()
        await vi.waitFor(() => expect(entry.open).toHaveBeenCalledWith('conv-9'))

        expect(restorePicks()).toEqual([])
        expect(resume.plan).not.toHaveBeenCalled()
        expect(resume.apply).not.toHaveBeenCalled()
    })

    test('A7 (v): a held target that is refused leaves the resume to run and the restore not to pick', async () => {
        writeLastChaId('zero')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => { })
        installLaunchTarget(hostWith(vi.fn()))
        answer({ chaId: 'beta', chatId: 'beta-chat' })

        await startLaunchNavigation()

        expect(openPicks()).toEqual([])
        expect(restorePicks()).toEqual([])
        expect(resume.apply).toHaveBeenCalledTimes(1)
        warn.mockRestore()
    })
})

describe('T9: a failing resume leaves the boot legacy', () => {
    test('a plan that throws: the restore runs as usual and nothing is applied', async () => {
        writeLastChaId('alpha')
        prefOn()
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        resume.plan.mockImplementation(() => { throw new Error('plan') })

        await startLaunchNavigation()

        expect(restorePicks()).toEqual([1])
        expect(resume.apply).not.toHaveBeenCalled()
        error.mockRestore()
    })

    test('K17: a deps factory that throws is no plan', async () => {
        writeLastChaId('alpha')
        prefOn()
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })
        resume.deps.mockImplementation(() => { throw new Error('deps') })

        await startLaunchNavigation()

        expect(restorePicks()).toEqual([1])
        expect(resume.apply).not.toHaveBeenCalled()
        error.mockRestore()
    })

    test('K17: a module that fails to load is no plan', async () => {
        writeLastChaId('alpha')
        prefOn()
        resume.importFails = true
        const error = vi.spyOn(console, 'error').mockImplementation(() => { })

        await startLaunchNavigation()

        expect(resume.loads).toBeGreaterThan(0)
        expect(restorePicks()).toEqual([1])
        expect(resume.apply).not.toHaveBeenCalled()
        error.mockRestore()
    })

    test('an apply that rejects is contained', async () => {
        writeLastChaId('alpha')
        prefOn()
        resume.plan.mockReturnValue(OPEN_PLAN)
        resume.apply.mockRejectedValue(new Error('apply'))

        await expect(startLaunchNavigation()).resolves.toBeUndefined()
    })
})

describe('MGR-R11: the real plan over the real assistant store', () => {
    /** The real plan and the real production deps, with only the app-shell reads (idle Home, visible Hybrid) replaced. */
    function useRealPlan(): void {
        resume.realFactory = async () => {
            const actual = await vi.importActual<typeof import('src/lib/Utility/startupResume')>('src/lib/Utility/startupResume')
            return {
                planStartupResume: actual.planStartupResume,
                applyStartupResume: resume.apply,
                productionStartupResumeDeps: () => ({
                    ...actual.productionStartupResumeDeps(),
                    home: {
                        didFirstSetup: () => true,
                        botSettingAtStart: () => false,
                        botMakerMode: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        selectedCharID: { subscribe: (run: (value: number) => void) => { run(-1); return () => {} } },
                        settingsOpen: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        studioOpen: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        customGuiMenu: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        playground: { subscribe: (run: (value: number) => void) => { run(0); return () => {} } },
                        utilityOpen: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        realmStore: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        charGrid: { subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } },
                        library: { isOpen: () => false, watch: () => ({ subscribe: (run: (value: boolean) => void) => { run(false); return () => {} } }) },
                        restoreInProgress: () => false,
                        busyKinds: () => [],
                        alertType: () => 'none',
                        taskShown: () => false,
                        bootNoticeShowing: () => false,
                        realmLinkInUrl: () => false,
                    },
                    hybridVisible: () => true,
                    readOnlyPage: () => false,
                    engineIdle: () => true,
                }),
            }
        }
    }

    async function seedDefaultAssistant(persona: string | undefined): Promise<void> {
        const { createAssistant, setDefaultAssistant } = await import('src/ts/process/utility/assistants/assistantStore')
        const db = DBState.db as unknown as { taskPresets: Array<Record<string, unknown>> }
        db.taskPresets = [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', ...(persona === undefined ? {} : { persona }) }]
        const made = createAssistant({ presetId: 'p1' })
        expect(made.ok).toBe(true)
        expect(setDefaultAssistant((made as { id: string }).id).ok).toBe(true)
    }

    test('T3.11b: the switch on and a persona-less default: no resume is applied and the last-character restore picks', async () => {
        writeLastChaId('alpha')
        prefOn()
        useRealPlan()
        await seedDefaultAssistant(undefined)

        await startLaunchNavigation()

        expect(resume.apply).not.toHaveBeenCalled()
        expect(restorePicks()).toEqual([1])
    })

    test('T3.11b: with a persona the same state claims the launch, the resume applies and the restore does not pick (compatibility guard)', async () => {
        writeLastChaId('alpha')
        prefOn()
        useRealPlan()
        await seedDefaultAssistant('Voice.')

        await startLaunchNavigation()

        expect(resume.apply).toHaveBeenCalledTimes(1)
        expect(restorePicks()).toEqual([])
    })
})
