// @vitest-environment jsdom
/**
 * The Studio onboarding form over the real history service, claim and store (the doubles of
 * `StudioForms.svelte.test.ts`): each edit makes a step, undo refuses only a change of the same field, composing input is
 * held, a refused write shows the live value, and mounting writes nothing. The E3t cases check that an onboarding write
 * from outside and a history service write of the same character do not replace each other. The three first history
 * cases find their controls by what the classic editor also has (the Enable box's name and the title's placeholder),
 * so they run against either form.
 * Labels: R = regression reproducer, N = new behaviour (its scratch mutant is the evidence), G = guard, D = diagnostic.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import { createOnboardingQuestion } from 'src/ts/onboarding'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { describeDbWriteMark, installDbWriteHook, uninstallDbWriteHook } from 'src/ts/storage/dbWriteHook'
import { buildAddQuestion, buildQuestionText, buildRemoveOption, buildRemoveQuestion } from 'src/ts/studio/edit/onboardingOps'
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



// The help popup, the preview layer and the classic text area are outside what these cases check.
vi.mock('../Others/Help.svelte', () => ({ default: () => ({}) }))
vi.mock('../Others/OnboardingModal.svelte', () => ({ default: () => ({}) }))
vi.mock('../UI/GUI/TextAreaInput.svelte', () => ({ default: () => ({}) }))

import StudioCharacterForm from './StudioCharacterForm.svelte'
import StudioOnboardingForm from './StudioOnboardingForm.svelte'

interface LiveCharacter {
    chaId: string
    type: string
    license?: string
    name?: string
    desc: string
    backgroundHTML?: string
    onboarding?: Record<string, unknown> | null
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
const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))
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
    test('T21 N: a live character shows the section and no note that edits are not undone', () => {
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).not.toBeNull()
        expect(part('studio-char-onboarding-note')).toBeNull()
    })

    test('ST1b R: a private live character renders nothing, even when mounted directly', () => {
        db.db.characters = [makeCharacter({ license: 'private' })]
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).toBeNull()
    })

    test('T20 G: a character made private while the form is open loses it', () => {
        mountInto(StudioOnboardingForm, { chaId: 'A' })
        expect(part('studio-char-onboarding-form')).not.toBeNull()
        live().license = 'private'
        flushSync()
        expect(part('studio-char-onboarding-form')).toBeNull()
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
        found.onboarding!.title = title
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

// ---------------------------------------------------------------- history behaviour

const NAME = 'Ada'

const onboardingOf = (): Record<string, unknown> => live().onboarding as Record<string, unknown>
const questionsOf = (): Array<Record<string, unknown>> => onboardingOf().questions as Array<Record<string, unknown>>
const snapshot = (): string => JSON.stringify(live().onboarding ?? null)

async function open(onboarding?: Record<string, unknown> | null): Promise<Rig> {
    db.db.characters = [makeCharacter({ name: NAME, ...(onboarding === undefined ? {} : { onboarding }) })]
    const rig = makeRig()
    mountInto(StudioOnboardingForm, { chaId: 'A' })
    await settle()
    return rig
}

const form = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    enabled: true, mode: 'form', title: 'old', description: '', questions: [], ...extra,
})

const find = <T extends Element = HTMLElement>(selector: string): Promise<T> => vi.waitFor(() => {
    const found = document.querySelector<T>(selector)
    if (!found) throw new Error(`no ${selector}`)
    return found
})
const enableBox = () => find<HTMLInputElement>('input[aria-label="charOnboardingEnable"]')
const titleInput = () => find<HTMLInputElement>(`input[placeholder="${NAME}"]`)
const steps = (rig: Rig) => rig.service.view(A).done.length

async function type(field: HTMLInputElement, value: string, composing = false): Promise<void> {
    field.value = value
    field.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: composing }))
    await settle()
}
const compose = (field: HTMLInputElement) => field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
async function composeEnd(field: HTMLInputElement): Promise<void> {
    field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await settle()
}

describe('T1 to T3: onboarding edits are history steps', () => {
    test('T1 R: typing in the title makes one step', async () => {
        const rig = await open(form())
        const title = await titleInput()
        await type(title, 'new')
        expect(onboardingOf().title).toBe('new')
        expect(steps(rig)).toBe(1)
    })

    test('T2 R: undoing the first enable removes the onboarding key', async () => {
        const rig = await open()
        const box = await enableBox()
        box.click()
        await settle()
        expect(onboardingOf().enabled).toBe(true)
        expect(rig.service.undo(A).ok).toBe(true)
        expect(Object.hasOwn(live(), 'onboarding')).toBe(false)
    })

    test('T3 R: undo of a title edit keeps a later change of another field', async () => {
        const rig = await open(form())
        const title = await titleInput()
        await type(title, 'new')
        expect(onboardingOf().title).toBe('new')
        onboardingOf().mode = 'html'
        expect(rig.service.undo(A).ok).toBe(true)
        expect([onboardingOf().title, onboardingOf().mode]).toEqual(['old', 'html'])
    })
})

describe('T16 N: composing input, hide, blur and refusals', () => {
    test('composing writes nothing until it ends', async () => {
        const rig = await open(form())
        const title = await titleInput()
        compose(title)
        await type(title, 'ne', true)
        expect(onboardingOf().title).toBe('old')
        expect(steps(rig)).toBe(0)
        await composeEnd(title)
        expect(onboardingOf().title).toBe('ne')
        expect(steps(rig)).toBe(1)
    })

    test('a page hide writes the held text once', async () => {
        const rig = await open(form())
        const title = await titleInput()
        compose(title)
        await type(title, 'held', true)
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect(onboardingOf().title).toBe('held')
        await composeEnd(title)
        expect(steps(rig)).toBe(1)
    })

    test('blur separates two steps', async () => {
        const rig = await open(form())
        const title = await titleInput()
        await type(title, 'one')
        title.dispatchEvent(new FocusEvent('blur'))
        await type(title, 'two')
        expect(steps(rig)).toBe(2)
        expect(rig.service.undo(A).ok).toBe(true)
        expect(onboardingOf().title).toBe('one')
    })

    const question = (id: string | undefined, title: string) => ({ ...(id === undefined ? {} : { id }), title, type: 'single', varName: 'v', options: [{ label: 'a', value: '' }] })
    const titles = () => parts('studio-onboarding-question-title') as HTMLInputElement[]

    test.each([
        ['with ids', 'q1', 'q2'],
        ['without ids', undefined, undefined],
    ])('a removed question drops the held text and leaves its neighbour (%s)', async (_name, first, second) => {
        const rig = await open(form({ questions: [question(first, ''), question(second, '')] }))
        const field = titles()[0]
        compose(field)
        await type(field, 'held', true)
        questionsOf().splice(0, 1)
        flushSync()
        await composeEnd(field)
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect(questionsOf().map((row) => row.title)).toEqual([''])
        expect(steps(rig)).toBe(0)
        await type(titles()[0], 'after')
        expect(questionsOf()[0].title).toBe('after')
    })

    test('a removed option drops the held text, and the neighbour that holds the same text stays editable', async () => {
        const rig = await open(form({ questions: [{ id: 'q1', title: '', type: 'single', varName: 'v', options: [{ label: '', value: '' }, { label: '', value: '' }] }] }))
        const field = parts('studio-onboarding-option-label')[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        const options = () => questionsOf()[0].options as Array<{ label: string }>
        options().splice(0, 1)
        flushSync()
        await composeEnd(field)
        expect(options().map((option) => option.label)).toEqual([''])
        expect(steps(rig)).toBe(0)
        await type(parts('studio-onboarding-option-label')[0] as HTMLInputElement, 'kept')
        expect(options()[0].label).toBe('kept')
    })

    test('N: typing in the second of two questions without ids changes the second only', async () => {
        await open(form({ questions: [question(undefined, 'first'), question(undefined, 'second')] }))
        await type(titles()[1], 'edited')
        expect(questionsOf().map((row) => row.title)).toEqual(['first', 'edited'])
    })

    test.each([
        [
            'option',
            () => [{ id: 'q1', title: '', type: 'single', varName: 'v', options: [{ label: '', value: '' }, { label: '', value: '' }] }],
            'studio-onboarding-option-label',
            () => questionsOf()[0].options as Array<Record<string, unknown>>,
            'label',
        ],
        [
            'question without an id',
            () => [question(undefined, ''), question(undefined, '')],
            'studio-onboarding-question-title',
            () => questionsOf(),
            'title',
        ],
    ])('N: held text of a removed %s reaches no neighbour when composition ends before the re-render', async (_name, initial, partName, rows, key) => {
        const rig = await open(form({ questions: initial() }))
        const field = parts(partName)[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        rows().splice(0, 1)
        expect(parts(partName)).toHaveLength(2)
        await composeEnd(field)
        expect(rows().map((row) => row[key])).toEqual([''])
        expect(steps(rig)).toBe(0)
    })

    const oneBlankOption = (id: string | undefined, title: string) => ({ ...question(id, title), options: [{ label: '', value: '' }] })

    test.each([
        ['label', 'studio-onboarding-option-label'],
        ['value', 'studio-onboarding-option-value'],
    ])('R: held option %s of a removed question without an id reaches no other question when composition ends before the re-render', async (key, partName) => {
        const rig = await open(form({ questions: [oneBlankOption(undefined, 'first'), oneBlankOption(undefined, 'second')] }))
        const field = parts(partName)[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        questionsOf().splice(0, 1)
        expect(parts(partName)).toHaveLength(2)
        await composeEnd(field)
        const options = questionsOf()[0].options as Array<Record<string, unknown>>
        expect(options.map((option) => option[key])).toEqual([''])
        expect(steps(rig)).toBe(0)
    })

    test.each([
        ['label', 'studio-onboarding-option-label'],
        ['value', 'studio-onboarding-option-value'],
    ])('G: held option %s of a question with its own id is saved in it when another question is removed', async (key, partName) => {
        const rig = await open(form({ questions: [oneBlankOption('q1', 'first'), oneBlankOption('q2', 'second')] }))
        const field = parts(partName)[1] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        questionsOf().splice(0, 1)
        await composeEnd(field)
        expect(questionsOf().map((row) => row.title)).toEqual(['second'])
        const options = questionsOf()[0].options as Array<Record<string, unknown>>
        expect(options.map((option) => option[key])).toEqual(['held'])
        expect(steps(rig)).toBe(1)
    })

    test('G: held option text reaches no option when a removed neighbour is restored before composition ends', async () => {
        const rig = await open(form({ questions: [{ id: 'q1', title: '', type: 'single', varName: 'v', options: [{ label: 'a', value: '' }, { label: 'b', value: '' }] }] }))
        expect(rig.service.objEdit(A, buildRemoveOption({ index: 0, id: 'q1' }, 0)).ok).toBe(true)
        const removal = rig.service.view(A).done[0].id
        await settle()
        const field = parts('studio-onboarding-option-label')[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        expect(rig.service.restoreDeleted(A, removal).ok).toBe(true)
        flushSync()
        await composeEnd(field)
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect((questionsOf()[0].options as Array<{ label: string }>).map((option) => option.label)).toEqual(['a', 'b'])
        expect(steps(rig)).toBe(2)
    })

    test('G: a removed option of a question without an id drops the held text', async () => {
        const rig = await open(form({ questions: [{ ...question(undefined, ''), options: [{ label: '', value: '' }, { label: '', value: '' }] }] }))
        const field = parts('studio-onboarding-option-label')[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        const options = () => questionsOf()[0].options as Array<{ label: string }>
        options().splice(0, 1)
        await composeEnd(field)
        expect(options().map((option) => option.label)).toEqual([''])
        expect(steps(rig)).toBe(0)
    })

    const blankQuestion = (id: string, type_: string) => ({ id, title: '', description: '', varName: '', placeholder: '', type: type_, options: [] })
    const pageHide = async (): Promise<void> => {
        window.dispatchEvent(new Event('pagehide'))
        await settle()
    }

    test.each([
        ['title', 'studio-onboarding-question-title', 'single', 'composition end'],
        ['title', 'studio-onboarding-question-title', 'single', 'page hide'],
        ['description', 'studio-onboarding-question-description', 'single', 'composition end'],
        ['varName', 'studio-onboarding-varname', 'single', 'composition end'],
        ['placeholder', 'studio-onboarding-answer-placeholder', 'text', 'composition end'],
    ])('R: held %s of a removed question reaches no other question that repeats its id (%s, %s, %s)', async (key, partName, type_, route) => {
        const rig = await open(form({ questions: [blankQuestion('x', type_), blankQuestion('x', type_)] }))
        const field = parts(partName)[0] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        questionsOf().splice(0, 1)
        expect(parts(partName)).toHaveLength(2)
        await (route === 'page hide' ? pageHide() : composeEnd(field))
        expect(questionsOf().map((row) => row[key])).toEqual([''])
        expect(steps(rig)).toBe(0)
    })

    test.each([
        ['title', 'studio-onboarding-question-title', 'single'],
        ['description', 'studio-onboarding-question-description', 'single'],
        ['varName', 'studio-onboarding-varname', 'single'],
        ['placeholder', 'studio-onboarding-answer-placeholder', 'text'],
    ])('G: held %s of a question with its own id is saved in it when another question is removed', async (key, partName, type_) => {
        const rig = await open(form({ questions: [blankQuestion('q1', type_), blankQuestion('q2', type_)] }))
        const field = parts(partName)[1] as HTMLInputElement
        compose(field)
        await type(field, 'held', true)
        questionsOf().splice(0, 1)
        await composeEnd(field)
        expect(questionsOf().map((row) => [row.id, row[key]])).toEqual([['q2', 'held']])
        expect(steps(rig)).toBe(1)
    })

    test('N: a composing title keeps the typed text while the stored value changes', async () => {
        await open(form())
        const title = await titleInput()
        compose(title)
        await type(title, 'mine', true)
        onboardingOf().title = 'theirs'
        flushSync()
        expect(title.value).toBe('mine')
    })

    test('N: undoing a switch-off restores Enable and keeps a later change of the mode', async () => {
        const rig = await open(form())
        const box = await enableBox()
        box.click()
        await settle()
        expect(onboardingOf().enabled).toBe(false)
        onboardingOf().mode = 'html'
        expect(rig.service.undo(A).ok).toBe(true)
        expect([onboardingOf().enabled, onboardingOf().mode]).toEqual([true, 'html'])
    })

    test('a refused text write shows the live value', async () => {
        const rig = await open(form())
        const title = await titleInput()
        compose(title)
        await type(title, 'mine', true)
        onboardingOf().title = 'theirs'
        flushSync()
        await composeEnd(title)
        expect(title.value).toBe('theirs')
        expect(onboardingOf().title).toBe('theirs')
        expect(part('studio-form-refusal')?.textContent).toBe('studioRefusalPrecondition')
        expect(steps(rig)).toBe(0)
    })

    test('a refused enable leaves the box unchecked', async () => {
        const rig = await open(null)
        const box = await enableBox()
        box.click()
        await settle()
        expect(box.checked).toBe(false)
        expect(live().onboarding).toBeNull()
        expect(part('studio-form-refusal')?.textContent).toBe('studioRefusalPrecondition')
        expect(steps(rig)).toBe(0)
    })

    test('a refused checkbox and type choice show the live value', async () => {
        const rig = await open(form({ floatingButton: false, questions: [question('q1', '')] }))
        const refuse = vi.spyOn(rig.service, 'objEdit').mockReturnValue({ ok: false, reason: 'precondition' })
        const floating = part('studio-onboarding-floating') as HTMLInputElement
        floating.click()
        await settle()
        expect(floating.checked).toBe(false)
        const select = part('studio-onboarding-type') as HTMLSelectElement
        select.value = 'text'
        select.dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
        expect(select.value).toBe('single')
        refuse.mockRestore()
    })
})

describe('T17 N: mounting writes and marks nothing', () => {
    const bare = [{ id: 'q1', title: 't', varName: 'v', options: [{ label: 'a', value: '' }] }]

    test.each(['form', 'html'])('an onboarding without its optional keys stays as it is (%s mode)', async (mode) => {
        const rig = await open({ enabled: true, mode, title: 't', description: 'd', questions: bare })
        const before = snapshot()
        await settle()
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect(snapshot()).toBe(before)
        expect(h.marks).toBe(0)
        expect(steps(rig)).toBe(0)
    })

    test.each([
        ['an absent type shows single choice', undefined, 'single'],
        ['an unknown type shows a blank entry', 'slider', ''],
    ])('%s', async (_name, type_, shown) => {
        const rig = await open(form({ questions: [{ id: 'q1', title: '', varName: 'v', options: [], ...(type_ === undefined ? {} : { type: type_ }) }] }))
        const select = part('studio-onboarding-type') as HTMLSelectElement
        expect(select.value).toBe(shown)
        expect(select.selectedOptions[0]?.textContent?.trim() ?? '').toBe(shown === '' ? '' : 'charOnboardingTypeSingle')
        expect(questionsOf()[0].type).toBe(type_)
        expect(h.marks).toBe(0)
        expect(steps(rig)).toBe(0)
    })
})

describe('a one-text edit is written in place', () => {
    const questionsWithOptions = (count: number) => Array.from({ length: count }, (_, i) => ({
        id: `q${i}`, title: `Question ${i}`, description: '', type: 'single', varName: `v${i}`, extra: { deep: [i] },
        options: [{ label: 'Yes', value: 'y', note: 1 }, { label: 'No', value: 'n' }],
    }))
    const titles = () => parts('studio-onboarding-question-title') as HTMLInputElement[]

    test('R: one typed character reads the value of no other field', async () => {
        await open(form({ questions: questionsWithOptions(6) }))
        const field = titles()[1]
        field.value = 'Question 1x'
        const real = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value') as PropertyDescriptor
        let others = 0
        Object.defineProperty(HTMLInputElement.prototype, 'value', {
            ...real,
            get(this: HTMLInputElement): unknown {
                if (this !== field) others += 1
                return real.get?.call(this)
            },
        })
        try {
            field.dispatchEvent(new InputEvent('input', { bubbles: true }))
            await settle()
        } finally {
            Object.defineProperty(HTMLInputElement.prototype, 'value', real)
        }
        expect(questionsOf()[1].title).toBe('Question 1x')
        expect(others).toBe(0)
    })

    test('R: the question objects stay through typing and undo, and the field shows the undone text', async () => {
        const rig = await open(form({ questions: questionsWithOptions(3) }))
        const before = [...questionsOf()]
        await type(titles()[1], 'edited')
        expect(questionsOf().map((row, i) => row === before[i])).toEqual([true, true, true])
        expect(rig.service.undo(A).ok).toBe(true)
        await settle()
        expect(questionsOf().map((row, i) => row === before[i])).toEqual([true, true, true])
        expect(titles()[1].value).toBe('Question 1')
    })

    test('G: typing a variable name removes the not-set note', async () => {
        await open(form({ questions: [{ id: 'q1', title: '', type: 'single', varName: '', options: [] }] }))
        expect(part('studio-onboarding-varname-missing')).not.toBeNull()
        await type(part('studio-onboarding-varname') as HTMLInputElement, 'name')
        expect(part('studio-onboarding-varname-missing')).toBeNull()
    })

    test('G: the database write hook marks exactly the character for a text edit', async () => {
        const rig = await open(form({ questions: questionsWithOptions(3) }))
        const marks: string[] = []
        installDbWriteHook(db as unknown as Parameters<typeof installDbWriteHook>[0], {
            selectedChaId: () => 'A',
            sink: (mark) => { marks.push(describeDbWriteMark(mark)) },
        })
        try {
            db.db.characters = [...db.db.characters]
            marks.length = 0
            expect(rig.service.objEdit(A, buildQuestionText({ index: 1, id: 'q1' }, 'title', 'zz')).ok).toBe(true)
        } finally {
            uninstallDbWriteHook()
        }
        expect(questionsOf()[1].title).toBe('zz')
        expect([...new Set(marks)]).toEqual(['char:A'])
    })

    test('G: a restore line that differs by an id alone replaces the row, and held text does not reach it', async () => {
        const blank = { ...createOnboardingQuestion(), id: 'old' }
        const rig = await open(form({ questions: [blank] }))
        expect(rig.service.objEdit(A, buildAddQuestion()).ok).toBe(true)
        expect(rig.service.objEdit(A, buildRemoveQuestion({ index: 0, id: 'old' })).ok).toBe(true)
        await settle()
        const field = titles()[0]
        compose(field)
        await type(field, 'held', true)
        const row = questionsOf()[0]
        expect(rig.service.restore(A, new Set(), { lines: ['onboarding'] }).ok).toBe(true)
        await settle()
        await composeEnd(field)
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect(questionsOf().map((question) => [question.id, question.title])).toEqual([['old', '']])
        expect(questionsOf()[0] === row).toBe(false)
    })

    test.each([
        ['without ids', undefined],
        ['with one repeated id', 'x'],
    ])('G: held text reaches no other question when a text write and a removal land before one re-render (%s)', async (_name, id) => {
        const blank = () => ({ ...(id === undefined ? {} : { id }), title: '', description: '', varName: '', type: 'single', options: [] })
        const rig = await open(form({ questions: [blank(), blank()] }))
        const field = titles()[0]
        compose(field)
        await type(field, 'held', true)
        expect(rig.service.objEdit(A, buildQuestionText({ index: 1, id }, 'title', 'other')).ok).toBe(true)
        questionsOf().splice(0, 1)
        expect(titles()).toHaveLength(2)
        await composeEnd(field)
        window.dispatchEvent(new Event('pagehide'))
        await settle()
        expect(questionsOf().map((question) => question.title)).toEqual(['other'])
        expect(steps(rig)).toBe(1)
    })
})

describe('T28 N: a stored value that is not text', () => {
    test('the field reads empty with a note; an edit replaces it and undo puts it back', async () => {
        const rig = await open(form({ title: 5 }))
        const title = await titleInput()
        expect(title.value).toBe('')
        expect(part('studio-field-note')?.textContent).toBe('studioModAdvValueForeign(5)')
        await type(title, 'x')
        expect(onboardingOf().title).toBe('x')
        expect(rig.service.undo(A).ok).toBe(true)
        await settle()
        expect(onboardingOf().title).toBe(5)
        expect(title.value).toBe('')
    })
})
