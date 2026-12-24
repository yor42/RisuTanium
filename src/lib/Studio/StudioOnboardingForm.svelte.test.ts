// @vitest-environment jsdom
/**
 * The Studio onboarding form: it shows only for a live non-private character, carries the no-undo note and the editor for
 * its own id, and an onboarding edit made through the live character survives the history service writing the same
 * character (E3t, in both orders: the service writes characters in place, so no write replaces the object the other
 * one holds). The editor is a marker stand-in; the history service, claim and store are the real ones with the doubles of
 * `StudioForms.svelte.test.ts`.
 * Labels: R = regression reproducer (its paired scratch mutant is the evidence), G = guard, D = diagnostic.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, type ClaimDouble, type MemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))

const db = $state({ db: { characters: [] as LiveCharacter[] } })
const selection = $state({ selId: 0 })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        get DBState() { return db },
        get selIdState() { return selection },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        frozenSaveKeysStore: writable([]),
    }
})
// No prompt is ever on screen in these suites; the real one would read the alert store this mock leaves out.
vi.mock('src/ts/alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alertPrompts')>()), pageCovered: () => false }))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    // The problem list's keys take arguments, so they answer with the key and its arguments.
    const withArguments = (key: string) => (...args: (string | number)[]) => `${key}(${args.join(',')})`
    const own: Record<string, unknown> = {}
    for (const key of ['ltProblemCount', 'ltProblemsShowAll', 'ltProblemLine', 'ltProblemFix', 'cbsUnclosed', 'cbsStrayBlockClose', 'cbsNotABlock', 'ltMacroMatches', 'ltCardHandle', 'ltCardMenu', 'ltCardMoved']) own[key] = withArguments(key)
    // The macro table's labels: one per row id, answering `row:<id>`.
    own.ltMacroRows = new Proxy({}, { get: (_target, id) => typeof id === 'string' ? `row:${id}` : undefined })
    return { language: new Proxy(base, { get: (target, key) => typeof key === 'string' && key in own ? own[key] : Reflect.get(target, key) }) }
})



vi.mock('../SideBars/OnboardingEditor.svelte', () => ({ default: (anchor: Comment, props: { chaId: string }) => { const el = document.createElement('div'); el.setAttribute('data-test', 'onboarding-editor'); el.setAttribute('data-chaid', props.chaId); anchor.before(el); return {} } }))

import StudioCharacterForm from './StudioCharacterForm.svelte'
import StudioOnboardingForm from './StudioOnboardingForm.svelte'

interface LiveCharacter {
    chaId: string
    type: string
    license?: string
    name?: string
    desc: string
    backgroundHTML?: string
    onboarding?: { enabled: boolean, mode: string, title?: string, questions: unknown[] }
    alternateGreetings: string[]
    chats: Array<{ id?: string, note: string }>
    chatPage: number
}

function makeCharacter(overrides: Partial<LiveCharacter> = {}): LiveCharacter {
    return {
        chaId: 'A', type: 'character', desc: 'd0', alternateGreetings: ['g0'], chats: [{ id: 'c1', note: 'n0' }], chatPage: 0, ...overrides,
    }
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

interface AckControls {
    commit(): void
}

interface Rig {
    clock: FakeClock
    store: MemoryStudioStore
    claim: ClaimDouble
    service: OwnerHistoryService
    ack: SaveAck
    ackControls: AckControls
}

function makeAck(clock: FakeClock): { ack: SaveAck; controls: AckControls } {
    let committed = 0
    const commitCallbacks = new Set<() => void>()
    const deps: SaveAckDeps = {
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => committed,
        afterNextCommit: (callback) => {
            commitCallbacks.add(callback)
        },
        requestSaveNow: () => {},
        getPeerSaveCount: () => 0,
        onStopped: () => () => {},
        isStopped: () => false,
        subscribeFailure: () => () => {},
        currentFailure: () => null,
        frozenKeys: () => new Set<string>(),
        isCharacterUnsavable: () => false,
        onPassStart: () => () => {},
        visible: () => true,
        onVisibilityChange: () => () => {},
        clock,
    }
    return {
        ack: createSaveAck(deps),
        controls: {
            commit() {
                committed = h.marks
                const callbacks = [...commitCallbacks]
                commitCallbacks.clear()
                for (const callback of callbacks) callback()
            },
        },
    }
}

function makeRig(shared?: Map<string, string>): Rig {
    const clock = createFakeClock()
    const store = createMemoryStudioStore({ shared })
    const claim = createClaimDouble()
    const service = createOwnerHistoryService({
        store,
        claim,
        clock,
        pageSession: 'p1',
        registerLeaveFlush: () => () => {},
    })
    const { ack, controls } = makeAck(clock)
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(ack)
    return { clock, store, claim, service, ack, ackControls: controls }
}

// ---------------------------------------------------------------- dom helpers

let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

function mountInto(component: Parameters<typeof mount>[0], props: Record<string, unknown>): HTMLElement {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const app = mount(component, { target: host, props })
    mounted.push({ app, host })
    flushSync()
    return host
}

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const live = (): LiveCharacter => db.db.characters[0]

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    db.db.characters = [makeCharacter()]
    selection.selId = 0
    studioScreen.chaId = 'A'
    studioScreen.visitId = 'v1'
    studioScreen.open = true
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('the Studio onboarding form', () => {
    test('ST1b R: a live character shows the section with the no-undo note and the editor for its id', async () => {
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).not.toBeNull()
        expect(part('studio-char-onboarding-note')?.textContent).toBe('studioOnboardingNoUndo')
        await vi.waitFor(() => expect(document.querySelector('[data-test="onboarding-editor"]')?.getAttribute('data-chaid')).toBe('A'))
    })

    test('ST1b R: a private live character renders nothing, even when mounted directly', () => {
        db.db.characters = [makeCharacter({ license: 'private' })]
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).toBeNull()
        expect(document.querySelector('[data-test="onboarding-editor"]')).toBeNull()
    })

    test('ST1b G: a group or a missing character renders nothing (passes before and after)', () => {
        db.db.characters = [makeCharacter({ type: 'group' })]
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).toBeNull()
        mountInto(StudioOnboardingForm, { chaId: 'zzz' })
        expect(part('studio-char-onboarding-form')).toBeNull()
    })
})

describe('E3t D: an onboarding edit and a history service write do not overwrite each other', () => {
    function editOnboarding(title: string): void {
        // The editor's write: in place, on the character found by id.
        const found = db.db.characters.find((c) => c.chaId === 'A')!
        found.onboarding ??= { enabled: true, mode: 'form', questions: [] }
        found.onboarding.title = title
    }

    test('an onboarding edit survives a later service text write of the same character', async () => {
        const rig = makeRig()
        mountInto(StudioCharacterForm, { chaId: 'A' })
        await settle()
        editOnboarding('Welcome')
        rig.service.editText(A, 'desc', 'service text', 'typing')
        flushSync()
        expect(live().desc).toBe('service text')
        expect(live().onboarding?.title).toBe('Welcome')
    })

    test('a service text write is kept by a later onboarding edit', async () => {
        const rig = makeRig()
        mountInto(StudioCharacterForm, { chaId: 'A' })
        await settle()
        rig.service.editText(A, 'desc', 'service text', 'typing')
        flushSync()
        editOnboarding('Hello')
        expect(live().desc).toBe('service text')
        expect(live().onboarding?.title).toBe('Hello')
    })

    test('undoing the service step leaves the onboarding edit alone', async () => {
        const rig = makeRig()
        mountInto(StudioCharacterForm, { chaId: 'A' })
        await settle()
        rig.service.editText(A, 'desc', 'service text', 'typing')
        flushSync()
        editOnboarding('Keep me')
        rig.service.undo(A)
        await settle()
        expect(live().desc).toBe('d0')
        expect(live().onboarding?.title).toBe('Keep me')
    })
})
