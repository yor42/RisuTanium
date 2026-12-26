// @vitest-environment jsdom
/**
 * "Deleted items" in the History panel for removed onboarding questions and answer options, over a real history
 * service on the memory doubles. The rows are computed from the applied steps and the live question list, so every
 * case drives the service's own edit, undo, redo, revert and restore point.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))

const db = $state({ db: fixtureDb() })
const selection = $state({ selId: 0 })
const quickSettings = $state({ open: true })

// Getters: the statically imported modules are evaluated before these consts are initialised.
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const stores = {
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        CharConfigSubMenu: writable(0),
        SettingsMenuIndex: writable(-1),
        botMakerMode: writable(false),
        sideBarStore: writable(false),
        frozenSaveKeysStore: writable([]),
    }
    return {
        ...stores,
        get DBState() { return db },
        get selIdState() { return selection },
        get QuickSettings() { return quickSettings },
    }
})
vi.mock('src/ts/chatShell/shellSwitch.svelte', () => ({ shellEligible: () => false }))
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [] }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { buildAddOption, buildAddQuestion, buildMoveQuestion, buildOptionText, buildQuestionText, buildQuestionType, buildRemoveOption, buildRemoveQuestion } from 'src/ts/studio/edit/onboardingOps'
import { createSaveAck, type SaveAck, type SaveAckDeps } from 'src/ts/studio/edit/saveAck.svelte'
import { makeCharacter, makeChat, makeInput, studioDbOf } from 'src/ts/studio/studioFixtures.test-helpers'
import { resetStudioScreenForTests, setStudioHistoryOpen, setStudioSelection, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { setStudioEnabled } from 'src/ts/studio/studioSwitch.svelte'
import { resetToastHostForTests } from 'src/ts/toast/toastHost.svelte'
import { allRowsGeometry, setWindowGeometryForTests } from 'src/ts/windowing/windowHost.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { characterOwnerKey } from '../../ts/studio/history/ownerPhase'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests, setStudioVisitAckForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock, drainMicrotasks, type FakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import StudioHistoryPanel from './StudioHistoryPanel.svelte'

type Q = Record<string, unknown>

function fixtureDb(patch: Q = {}) {
    const base = studioDbOf(makeInput({ character: makeCharacter({ chaId: 'A' }) }))
    const chat = { ...makeChat({ id: 'c1', name: 'First chat' }), note: 'n0', fmIndex: 2 }
    const character = { ...base.characters[0], desc: 'd0', alternateGreetings: ['g0', 'g1', 'g2'], chats: [chat], ...patch }
    return { ...base, characters: [character] }
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

interface Rig {
    clock: FakeClock
    service: OwnerHistoryService
}

function makeAck(clock: FakeClock): SaveAck {
    const deps: SaveAckDeps = {
        getMarkCount: () => h.marks,
        getCommittedMarkCount: () => 0,
        afterNextCommit: () => {},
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
    return createSaveAck(deps)
}

let rigCount = 0

function makeRig(): Rig {
    const clock = createFakeClock()
    const service = createOwnerHistoryService({ store: createMemoryStudioStore({}), claim: createClaimDouble(), clock, pageSession: `p${++rigCount}`, registerLeaveFlush: () => () => {} })
    setStudioHistoryServiceForTests(service)
    setStudioVisitAckForTests(makeAck(clock))
    return { clock, service }
}

let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

class ResizeObserverStub {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(): void {
        this.callback([{ contentRect: { width: 1200 } } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve(): void {}
    disconnect(): void {}
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)
const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))
const lv = () => db.db.characters[0] as unknown as { onboarding: { questions: Q[] } }
const titles = () => lv().onboarding.questions.map((row) => row.title)
const opts = (i: number) => (lv().onboarding.questions[i].options as Q[]).map((x) => x.label)
const texts = () => parts('studio-history-deleted-item').map((row) => row.querySelector('span')?.textContent)

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

const o = (label: string, value = '') => ({ label, value, note: 1 })
const q = (id: string | undefined, title: string, options: Q[] = [o('a', 'b')], more: Q = {}): Q => ({ ...(id === undefined ? {} : { id }), title, type: 'single', varName: 'v', extra: { a: [1] }, options, ...more })
const ref = (index: number) => ({ index, id: lv().onboarding.questions[index].id })
const Q1 = 'charOnboardingQuestion 1: '
const Q2 = 'charOnboardingQuestion 2: '
const O = (n: number) => ` · charOnboardingOptionN(${n})`

let rig: Rig

function mountPanel(): void {
    studioScreen.chaId = 'A'
    studioScreen.visitId = 'v1'
    studioScreen.open = true
    setStudioSelection(A, null, null)
    setStudioHistoryOpen(true)
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioHistoryPanel, { target: host }), host })
    flushSync()
}

async function open(questions: Q[]): Promise<void> {
    rig = makeRig()
    lv().onboarding = { enabled: true, mode: 'form', title: '', questions } as never
    mountPanel()
    await settle()
}

const steps = () => rig.service.view(A).done
const lastId = () => steps().at(-1)!.id

async function run(build: Parameters<OwnerHistoryService['objEdit']>[1]): Promise<void> {
    rig.clock.tick(3000)
    expect(rig.service.objEdit(A, build).ok).toBe(true)
    await settle()
}

async function restoreRow(i: number): Promise<void> {
    rig.clock.tick(3000)
    expect(parts('studio-history-restore-item').length, 'rows that can be restored').toBeGreaterThan(i)
    parts('studio-history-restore-item')[i].click()
    await settle()
}

async function history(action: () => { ok: boolean }): Promise<void> {
    rig.clock.tick(3000)
    expect(action()).toMatchObject({ ok: true })
    await settle()
}

const undo = () => history(() => rig.service.undo(A))
const redo = () => history(() => rig.service.redo(A))
const revertTo = (id: string) => history(() => rig.service.revertTo(A, id))
const line = () => history(() => rig.service.restore(A, new Set(), { lines: ['onboarding'] }))

async function visit(id: string): Promise<void> {
    studioScreen.visitId = id
    await settle()
}

// A refused restore writes no value and records no step.
function refused(id: string): void {
    const count = steps().length
    const was = JSON.stringify(lv().onboarding)
    expect(rig.service.restoreDeleted(A, id)).toMatchObject({ ok: false, reason: 'precondition' })
    expect(steps()).toHaveLength(count)
    expect(JSON.stringify(lv().onboarding)).toBe(was)
}

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetBackHandlersForTests()
    resetStudioScreenForTests()
    db.db = fixtureDb()
    selection.selId = 0
    setStudioEnabled(true)
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    setWindowGeometryForTests(allRowsGeometry())
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
    resetBackHandlersForTests()
    resetToastHostForTests()
    setStudioEnabled(false)
    setWindowGeometryForTests(undefined)
    vi.unstubAllGlobals()
})

describe('removed questions in Deleted items', () => {
    test('R1 a removed question is listed, restored whole at its place, and follows undo and redo', async () => {
        await open([q('q1', 'One'), q('q2', 'Two'), q('q3', 'Three')])
        const before = JSON.stringify(lv().onboarding)
        await run(buildRemoveQuestion(ref(1)))
        expect(texts()).toEqual([Q2 + 'Two'])
        expect(rig.service.view(A).deleted).toEqual([])
        await run(buildQuestionText(ref(0), 'title', 'One!'))
        await restoreRow(0)
        expect(titles()).toEqual(['One!', 'Two', 'Three'])
        expect(texts()).toEqual([])
        await run(buildQuestionText(ref(1), 'title', 'Two!'))
        expect(texts()).toEqual([])
        await undo()
        await undo()
        expect(texts()).toEqual([Q2 + 'Two'])
        await redo()
        expect(texts()).toEqual([])
        await undo()
        await undo()
        await undo()
        expect(texts()).toEqual([])
        expect(JSON.stringify(lv().onboarding)).toBe(before)
    })

    test('R2 questions with no id and under one id are listed and restored', async () => {
        await open([q(undefined, 'A'), q(undefined, 'B'), q('x', 'C'), q('x', 'D')])
        await run(buildRemoveQuestion(ref(0)))
        await run(buildRemoveQuestion({ index: 1, id: 'x' }))
        await run(buildRemoveQuestion({ index: 1, id: 'x' }))
        expect(texts()).toEqual([Q2 + 'D', Q2 + 'C', Q1 + 'A'])
        await restoreRow(0)
        await restoreRow(0)
        await restoreRow(0)
        expect(titles().sort()).toEqual(['A', 'B', 'C', 'D'])
        expect(texts()).toEqual([])
    })

    test('R3 a question removed, restored and removed again is listed once, by the second removal', async () => {
        await open([q('q1', 'One'), q('q2', ' ', [o('r')], { varName: 'mood' })])
        await run(buildRemoveQuestion(ref(1)))
        await restoreRow(0)
        await run(buildQuestionText(ref(1), 'description', 'D'))
        await run(buildRemoveQuestion(ref(1)))
        expect(texts()).toEqual([Q2 + 'D'])
        const first = steps()[0].id
        await revertTo(steps()[1].id)
        expect(texts()).toEqual([])
        refused(first)
    })
})

describe('removed answer options in Deleted items', () => {
    test('O1 an option is listed with its question and itself, and returns to that question after edits, moves and a type change', async () => {
        await open([q('q1', 'One', [o('r'), o('g'), o('b')]), q('q2', 'Two', [o('r'), o('g'), o('b')])])
        const first = JSON.stringify(lv().onboarding)
        await run(buildRemoveOption(ref(0), 1))
        expect(texts()).toEqual([`${Q1}One${O(2)}: g`])
        await run(buildQuestionText(ref(0), 'title', 'Uno'))
        await run(buildMoveQuestion(ref(0), 1))
        await run(buildQuestionType(ref(1), 'text'))
        expect(texts()).toEqual([`${Q2}Uno${O(2)}: g`])
        const other = JSON.stringify(lv().onboarding.questions[0])
        await restoreRow(0)
        expect(opts(1)).toEqual(['r', 'g', 'b'])
        expect(JSON.stringify(lv().onboarding.questions[0])).toBe(other)
        expect(texts()).toEqual([])
        expect(steps().at(-1)!.label).toEqual({ kind: 'restoreDeleted', deletedId: steps()[0].id })
        await undo()
        expect(texts()).toHaveLength(1)
        expect(opts(1)).toEqual(['r', 'b'])
        await redo()
        expect(texts()).toEqual([])
        expect(opts(1)).toEqual(['r', 'g', 'b'])
        for (let i = 0; i < 5; i++) await undo()
        expect(JSON.stringify(lv().onboarding)).toBe(first)
        expect(texts()).toEqual([])
    })

    test("O2 an option's row hides with its question and returns with it", async () => {
        await open([q('q1', 'One', [o('r'), o('g')]), q('q2', 'Two')])
        await run(buildRemoveOption(ref(0), 1))
        await run(buildRemoveQuestion(ref(0)))
        expect(texts()).toEqual([Q1 + 'One'])
        refused(steps()[0].id)
        await restoreRow(0)
        expect(texts()).toEqual([`${Q1}One${O(2)}: g`])
        await restoreRow(0)
        expect(opts(0)).toEqual(['r', 'g'])
        expect(opts(1)).toEqual(['a'])
        expect(texts()).toEqual([])
    })

    test('O3 an option renamed after its restore stays off; undo, redo and reverts decide', async () => {
        await open([q('q1', 'One', [o('red'), o('blue')])])
        await run(buildQuestionText(ref(0), 'title', 'Uno'))
        const beforeRemoval = lastId()
        await run(buildRemoveOption(ref(0), 0))
        const removal = lastId()
        await restoreRow(0)
        await run(buildOptionText(ref(0), 0, 'label', 'crimson'))
        const renamed = lastId()
        expect(texts()).toEqual([])
        refused(removal)
        await run(buildQuestionText(ref(0), 'title', 'x'))
        // A revert that stays after the restore.
        await revertTo(renamed)
        expect(opts(0)).toEqual(['crimson', 'blue'])
        expect(texts()).toEqual([])
        // A revert past the restore.
        await revertTo(removal)
        expect(opts(0)).toEqual(['blue'])
        expect(texts()).toEqual([`${Q1}Uno${O(1)}: red`])
        await undo()
        expect(texts()).toEqual([])
        await redo()
        expect(texts()).toHaveLength(1)
        await restoreRow(0)
        expect(opts(0)).toEqual(['red', 'blue'])
        expect(texts()).toEqual([])
        await run(buildOptionText(ref(0), 0, 'label', 'pink'))
        expect(texts()).toEqual([])
        await undo()
        expect(texts()).toEqual([])
        await undo()
        expect(texts()).toHaveLength(1)
        // A revert past the removal.
        await revertTo(beforeRemoval)
        expect(opts(0)).toEqual(['red', 'blue'])
        expect(texts()).toEqual([])
        await run(buildOptionText(ref(0), 0, 'label', 'pink'))
        expect(texts()).toEqual([])
    })

    test('O4 an option removed again after a restore is listed once; two equal removals are two rows', async () => {
        await open([q('q1', 'One', [o('g'), o('g'), o('b')])])
        await run(buildRemoveOption(ref(0), 0))
        await restoreRow(0)
        await run(buildRemoveOption(ref(0), 0))
        expect(texts()).toEqual([`${Q1}One${O(2)}: g`])
        refused(steps()[0].id)
        await run(buildRemoveOption(ref(0), 0))
        expect(opts(0)).toEqual(['b'])
        expect(texts()).toEqual([`${Q1}One${O(1)}: g`, `${Q1}One${O(2)}: g`])
        await restoreRow(0)
        expect(texts()).toHaveLength(1)
        await run(buildOptionText(ref(0), 0, 'label', 'h'))
        expect(texts()).toHaveLength(1)
        await restoreRow(0)
        expect(opts(0)).toEqual(['h', 'g', 'b'])
        expect(texts()).toEqual([])
    })

    test('O5 a restore line in the visit of the removal brings the option back, and it stays off after a rename', async () => {
        await open([q('q1', 'One', [o('r'), o('g')]), q('q2', 'Two')])
        await run(buildQuestionText(ref(1), 'title', 'Zwei'))
        await run(buildRemoveOption(ref(0), 1))
        expect(texts()).toHaveLength(1)
        await line()
        expect(opts(0)).toEqual(['r', 'g'])
        expect(texts()).toEqual([])
        await run(buildOptionText(ref(0), 1, 'label', 'green'))
        expect(texts()).toEqual([])
        await undo()
        await undo()
        expect(texts()).toHaveLength(1)
    })

    test('O6 a restore line in a later visit undoes a restore of that visit and keeps an earlier one', async () => {
        await open([q('q1', 'One', [o('r'), o('g')])])
        await run(buildRemoveOption(ref(0), 1))
        await visit('v2')
        await restoreRow(0)
        await run(buildOptionText(ref(0), 1, 'label', 'green'))
        expect(texts()).toEqual([])
        await line()
        expect(opts(0)).toEqual(['r'])
        expect(texts()).toEqual([`${Q1}One${O(2)}: g`])
        await restoreRow(0)
        await run(buildOptionText(ref(0), 1, 'label', 'green'))
        await visit('v3')
        await run(buildQuestionText(ref(0), 'title', 'Uno'))
        await line()
        expect(opts(0)).toEqual(['r', 'green'])
        expect(titles()).toEqual(['One'])
        expect(texts()).toEqual([])
    })

    test('O6 the list a restore line returns to is read from the newest step that started from it', async () => {
        // The same list also starts the add step, which is older than the removal.
        await open([q('q1', 'One', [o('r')])])
        await run(buildAddOption(ref(0)))
        await run(buildOptionText(ref(0), 1, 'label', 'g'))
        await run(buildRemoveOption(ref(0), 1))
        await visit('v2')
        await run(buildQuestionText(ref(0), 'title', 'Uno'))
        await line()
        expect(titles()).toEqual(['One'])
        expect(texts()).toEqual([`${Q1}One${O(2)}: g`])
    })

    test('O6b accepted limit: a restore line to a state whose step was undone hides the option, and undoing the line lists it', async () => {
        await open([q('q1', 'One', [o('r'), o('g')])])
        await run(buildRemoveOption(ref(0), 1))
        await run(buildQuestionText(ref(0), 'title', 'Uno'))
        await visit('v2')
        await undo()
        await run(buildQuestionText(ref(0), 'description', 'd'))
        expect(texts()).toHaveLength(1)
        await line()
        expect(titles()).toEqual(['Uno'])
        expect(texts()).toEqual([])
        await undo()
        expect(texts()).toHaveLength(1)
    })
})

describe('row text, refusals and the mixed list', () => {
    test('O7 each name falls back in order, a blank text is no name, and each name is cut on its own', async () => {
        const long = 'x'.repeat(200)
        const cut = `${'x'.repeat(80)}…`
        await open([
            q('q1', long, [o('r'), o(long), o('', 'val'), o(' ')]),
            q('q2', ' ', [o('r')], { varName: 'mood' }),
            q('q3', '', [o('r')], { description: 'D', varName: 'mood' }),
            q('q4', '', [o('r')], { varName: ' ' }),
        ])
        await run(buildRemoveOption(ref(0), 1))
        expect(texts()).toEqual([`${Q1}${cut}${O(2)}: ${cut}`])
        await run(buildRemoveOption(ref(0), 1))
        expect(texts()[0]).toBe(`${Q1}${cut}${O(2)}: val`)
        await run(buildRemoveOption(ref(0), 1))
        expect(texts()[0]).toBe(`${Q1}${cut}${O(2)}`)
        await run(buildRemoveQuestion(ref(1)))
        expect(texts()[0]).toBe(`${Q2}mood`)
        await run(buildRemoveQuestion(ref(1)))
        expect(texts()[0]).toBe(`${Q2}D`)
        await run(buildRemoveQuestion(ref(1)))
        expect(texts()[0]).toBe('charOnboardingQuestion 2')
    })

    test('O8 a list the item cannot go into is not listed and is refused; an absent option list is restored into', async () => {
        await open([q('q1', 'One', [o('r'), o('g')])])
        await run(buildAddOption(ref(0)))
        await run(buildQuestionType(ref(0), 'text'))
        await run(buildAddQuestion())
        expect(texts()).toEqual([])
        await run(buildRemoveOption(ref(0), 0))
        const id = lastId()
        const keep: Q[] = JSON.parse(JSON.stringify(lv().onboarding.questions))
        // A change made outside Studio: no step records it.
        const put = async (rows: unknown) => {
            lv().onboarding.questions = JSON.parse(JSON.stringify(rows))
            await settle()
        }
        await put([{ ...keep[0], options: 'bad' }])
        expect(texts()).toEqual([])
        refused(id)
        await put([keep[0], { ...keep[1], id: 'q1' }])
        expect(texts()).toEqual([])
        refused(id)
        await put([{ ...keep[0], id: 'zz' }])
        expect(texts()).toEqual([])
        refused(id)
        await put('bad')
        expect(texts()).toEqual([])
        refused(id)
        delete keep[0].options
        await put([keep[1], { ...keep[0], title: 'Eins' }])
        expect(texts()).toEqual([`${Q2}Eins${O(1)}: r`])
        await restoreRow(0)
        expect(opts(1)).toEqual(['r'])
        expect(rig.service.restoreDeleted(A, 'nope')).toMatchObject({ ok: false, reason: 'unknown' })
    })

    test('O9 a removed question stays listed over a broken list or without onboarding, and is refused', async () => {
        await open([q('q1', 'One'), q('q2', 'Two')])
        await run(buildRemoveQuestion(ref(1)))
        const id = lastId()
        lv().onboarding.questions = 'bad' as never
        await settle()
        expect(texts()).toEqual([Q2 + 'Two'])
        refused(id)
        delete (db.db.characters[0] as { onboarding?: unknown }).onboarding
        await settle()
        expect(texts()).toEqual([Q2 + 'Two'])
        expect(rig.service.restoreDeleted(A, id)).toMatchObject({ ok: false, reason: 'precondition' })
    })

    test('M1 stored and removed items are listed together, newest first', async () => {
        await open([q('q1', 'One'), q('q2', 'Two')])
        rig.clock.tick(3000)
        expect(rig.service.greetingDelete(A, 0).ok).toBe(true)
        await run(buildRemoveQuestion(ref(1)))
        rig.clock.tick(3000)
        expect(rig.service.greetingDelete(A, 0).ok).toBe(true)
        await settle()
        expect(texts()).toEqual(['g1', Q2 + 'Two', 'g0'])
    })

    test('M1 stored items keep their own order when their times are not in order', async () => {
        await open([q('q1', 'One'), q('q2', 'Two')])
        await run(buildRemoveQuestion(ref(1)))
        const removal = rig.service.view(A).done[0]
        const at = removal.at
        const view = () => ({
            ...rig.service.view(A),
            deleted: [{ id: 'd1', at: at + 50, value: 'late' }, { id: 'd2', at: at - 10, value: 'early' }],
        })
        const stale = { useOwner: () => {}, setAck: () => {}, closeOpenStep: () => {}, view } as unknown as OwnerHistoryService
        for (const entry of mounted.splice(0)) {
            await unmount(entry.app)
            entry.host.remove()
        }
        setStudioHistoryServiceForTests(stale)
        mountPanel()
        await settle()
        expect(texts()).toEqual(['early', 'late', Q2 + 'Two'])
    })

    test('P1 a character made private with the panel open lists nothing and refuses the restore', async () => {
        await open([q('q1', 'One'), q('q2', 'Two')])
        await run(buildRemoveQuestion(ref(1)))
        const id = lastId()
        expect(texts()).toHaveLength(1)
        db.db = fixtureDb({ license: 'private', onboarding: { enabled: true, mode: 'form', title: '', questions: [] } })
        flushSync()
        expect(part('studio-history')).toBeNull()
        expect(rig.service.restoreDeleted(A, id)).toEqual({ ok: false, reason: 'restricted' })
    })
})
