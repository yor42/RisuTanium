// @vitest-environment jsdom
/**
 * Every control and element of the classic onboarding editor, on the mounted Studio form over the real history service.
 * T24: each writing control makes exactly one step, writes a hand-written expected object, marks the character and
 * undoes and redoes exactly. T25: the help buttons, warning, preview, placeholders, labels, disabled ends, accessible
 * names and class names, with every "shown when" condition in both states. Each state is its own mount.
 * Labels: N = new behaviour (its scratch mutant is the evidence).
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

const preview = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[] }))
vi.mock('../Others/Help.svelte', () => ({ default: (anchor: Comment, props: { key: string }) => { const el = document.createElement('span'); el.dataset.help = props.key; anchor.before(el); return {} } }))
vi.mock('../Others/OnboardingModal.svelte', () => ({ default: (_anchor: Comment, props: Record<string, unknown>) => { preview.calls.push({ preview: props.preview, previewChar: props.previewChar, onclose: props.onclose }); return {} } }))

import StudioOnboardingForm from './StudioOnboardingForm.svelte'

interface LiveCharacter {
    chaId: string
    type: string
    name: string
    license?: string
    desc: string
    onboarding?: Obj
    alternateGreetings: string[]
    chats: Array<{ id?: string, note: string }>
    chatPage: number
}
type Obj = Record<string, unknown>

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

let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

async function settle(): Promise<void> {
    await drainMicrotasks()
    flushSync()
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const live = (): LiveCharacter => db.db.characters[0]
const ob = (): Obj => live().onboarding as Obj

async function open(onboarding?: Obj): Promise<Rig> {
    db.db.characters = [{ chaId: 'A', type: 'character', name: 'Ada', desc: 'd0', alternateGreetings: [], chats: [{ id: 'c1', note: '' }], chatPage: 0, ...(onboarding === undefined ? {} : { onboarding }) }]
    const rig = makeRig()
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioOnboardingForm, { target: host, props: { chaId: 'A' } }), host })
    flushSync()
    await settle()
    return rig
}

async function closeAll(): Promise<void> {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
}

beforeEach(() => {
    h.marks = 0
    preview.calls.length = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selection.selId = 0
    studioScreen.chaId = 'A'
    studioScreen.visitId = 'v1'
    studioScreen.open = true
})

afterEach(async () => {
    await closeAll()
    resetStudioHistoryAccessorForTests()
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const parts = (name: string) => Array.from(document.querySelectorAll<HTMLElement>(`[data-part="${name}"]`))

// The onboarding every writing row starts from: distinct text in every field and a key the app does not know at each
// level.
const onb = (extra: Obj = {}): Obj => ({
    enabled: true,
    mode: 'form',
    title: 'Title T',
    description: 'Desc D',
    html: '<p>Html H</p>',
    fullCustomHTML: false,
    floatingButton: true,
    floatingButtonHTML: '<b>Float F</b>',
    topExtra: 'top',
    questions: [
        { id: 'q1', title: 'T1', description: 'D1', type: 'single', varName: 'v1', required: true, options: [{ label: 'L1a', value: 'V1a', optionExtra: 1 }, { label: 'L1b', value: 'V1b' }], questionExtra: 'x1' },
        { id: 'q2', title: 'T2', description: 'D2', type: 'multiple', varName: 'v2', required: false, options: [{ label: 'L2a', value: 'V2a' }, { label: 'L2b', value: 'V2b', optionExtra: 2 }], questionExtra: 'x2' },
        { id: 'q3', title: 'T3', description: 'D3', type: 'text', varName: 'v3', required: false, placeholder: 'P3', options: [], questionExtra: 'x3' },
    ],
    ...extra,
})

const qs = (value: Obj): Obj[] => value.questions as Obj[]
const opts = (value: Obj, at: number): Obj[] => qs(value)[at].options as Obj[]

function control(part: string, nth: number): HTMLElement {
    const found = parts(part)[nth]
    if (!found) throw new Error(`no ${part}[${nth}]`)
    return found
}

const click = (el: HTMLElement) => el.click()
const typed = (value: string) => (el: HTMLElement) => {
    ;(el as HTMLInputElement).value = value
    el.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
const chosen = (value: string) => (el: HTMLElement) => {
    ;(el as HTMLSelectElement).value = value
    el.dispatchEvent(new Event('change', { bubbles: true }))
}
const mode = (label: string) => (el: HTMLElement) => {
    Array.from(el.querySelectorAll('button')).find((button) => button.textContent?.trim() === label)!.click()
}

interface Row {
    id: string
    part: string
    nth?: number
    start?: Obj
    act(el: HTMLElement): void
    expected(value: Obj): void
}

const rows: Row[] = [
    { id: 'W1 on to off', part: 'studio-onboarding-enable', act: click, expected: (v) => { v.enabled = false } },
    { id: 'W2 mode', part: 'studio-onboarding-mode', act: mode('charOnboardingModeHTML'), expected: (v) => { v.mode = 'html' } },
    { id: 'W3 floating button', part: 'studio-onboarding-floating', act: click, expected: (v) => { v.floatingButton = false } },
    { id: 'W4 floating html', part: 'studio-onboarding-floating-html', act: typed('<i>F2</i>'), expected: (v) => { v.floatingButtonHTML = '<i>F2</i>' } },
    { id: 'W5 title', part: 'studio-onboarding-title', act: typed('New title'), expected: (v) => { v.title = 'New title' } },
    { id: 'W6 custom layout', part: 'studio-onboarding-full-custom', start: onb({ mode: 'html' }), act: click, expected: (v) => { v.fullCustomHTML = true } },
    { id: 'W7 html', part: 'studio-onboarding-html', start: onb({ mode: 'html' }), act: typed('<p>Two</p>'), expected: (v) => { v.html = '<p>Two</p>' } },
    { id: 'W8 description', part: 'studio-onboarding-description', act: typed('Desc 2'), expected: (v) => { v.description = 'Desc 2' } },
    { id: 'W9 move up', part: 'studio-onboarding-question-up', nth: 1, act: click, expected: (v) => { const [a, b, c] = qs(v); v.questions = [b, a, c] } },
    { id: 'W10 move down', part: 'studio-onboarding-question-down', nth: 1, act: click, expected: (v) => { const [a, b, c] = qs(v); v.questions = [a, c, b] } },
    { id: 'W11 remove question', part: 'studio-onboarding-question-remove', nth: 1, act: click, expected: (v) => { qs(v).splice(1, 1) } },
    { id: 'W12 question title', part: 'studio-onboarding-question-title', nth: 1, act: typed('NT'), expected: (v) => { qs(v)[1].title = 'NT' } },
    { id: 'W13 question description', part: 'studio-onboarding-question-description', nth: 1, act: typed('ND'), expected: (v) => { qs(v)[1].description = 'ND' } },
    { id: 'W14 variable name', part: 'studio-onboarding-varname', nth: 1, act: typed('nv'), expected: (v) => { qs(v)[1].varName = 'nv' } },
    { id: 'W15 type', part: 'studio-onboarding-type', nth: 1, act: chosen('text'), expected: (v) => { qs(v)[1].type = 'text' } },
    { id: 'W16 answer placeholder', part: 'studio-onboarding-answer-placeholder', act: typed('NP'), expected: (v) => { qs(v)[2].placeholder = 'NP' } },
    { id: 'W17 option label', part: 'studio-onboarding-option-label', nth: 3, act: typed('NL'), expected: (v) => { opts(v, 1)[1].label = 'NL' } },
    { id: 'W18 option value', part: 'studio-onboarding-option-value', nth: 3, act: typed('NV'), expected: (v) => { opts(v, 1)[1].value = 'NV' } },
    { id: 'W19 remove option', part: 'studio-onboarding-option-remove', nth: 3, act: click, expected: (v) => { opts(v, 1).splice(1, 1) } },
    { id: 'W20 add option', part: 'studio-onboarding-option-add', nth: 1, act: click, expected: (v) => { opts(v, 1).push({ label: '', value: '' }) } },
    { id: 'W21 required', part: 'studio-onboarding-required', nth: 1, act: click, expected: (v) => { qs(v)[1].required = true } },
]

const nameOf = (el: HTMLElement): string => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? ''

async function oneStep(rig: Rig, before: Obj | undefined, expected: Obj): Promise<void> {
    expect(rig.service.view(A).done).toHaveLength(1)
    expect(live().onboarding).toEqual(expected)
    expect(h.marks).toBeGreaterThan(0)
    expect(rig.service.undo(A).ok).toBe(true)
    await settle()
    expect(live().onboarding).toEqual(before)
    expect(rig.service.redo(A).ok).toBe(true)
    await settle()
    expect(live().onboarding).toEqual(expected)
}

describe('T24 N: every writing control', () => {
    test.each(rows)('$id', async (row) => {
        const start = row.start ?? onb()
        const before = structuredClone(start)
        const expected = structuredClone(start)
        row.expected(expected)
        const rig = await open(start)
        const el = control(row.part, row.nth ?? 0)
        expect(row.id.startsWith('W2') ? Array.from(el.querySelectorAll('button')).every((button) => nameOf(button) !== '') : nameOf(el) !== '').toBe(true)
        row.act(el)
        await settle()
        await oneStep(rig, before, expected)
    })

    test('W1 with no object creates the default onboarding', async () => {
        const rig = await open()
        const el = control('studio-onboarding-enable', 0)
        expect(nameOf(el)).toBe('charOnboardingEnable')
        el.click()
        await settle()
        await oneStep(rig, undefined, { enabled: true, mode: 'form', title: '', description: '', questions: [], html: '', fullCustomHTML: false, floatingButton: false, floatingButtonHTML: '' })
    })

    test('W22 add question', async () => {
        const start = onb()
        const before = structuredClone(start)
        const rig = await open(start)
        const el = control('studio-onboarding-question-add', 0)
        expect(nameOf(el)).toBe('charOnboardingAddQuestion')
        el.click()
        await settle()
        const added = qs(ob())[3]
        expect(typeof added.id === 'string' && added.id !== '' && !['q1', 'q2', 'q3'].includes(added.id as string)).toBe(true)
        const expected = structuredClone(before)
        qs(expected).push({ id: added.id, title: '', description: '', type: 'single', varName: '', required: false, options: [{ label: '', value: '' }] })
        await oneStep(rig, before, expected)
    })
})

describe('T25 N: the elements and conditions', () => {
    const helps = () => Array.from(document.querySelectorAll<HTMLElement>('[data-help]')).map((el) => el.dataset.help)
    const section = () => parts('studio-char-onboarding-form')[0]
    const shown = (part: string) => parts(part).length
    const input = (part: string, nth = 0) => control(part, nth) as HTMLInputElement

    test('the heading keeps its help, and nothing else shows while disabled', async () => {
        await open(onb({ enabled: false }))
        expect(section().querySelector('span')?.textContent?.trim()).toBe('charOnboarding')
        expect(helps()).toEqual(['charOnboarding'])
        expect(document.querySelector('.risu-onboarding')).toBeNull()
        expect(shown('studio-onboarding-preview')).toBe(0)
        expect(shown('studio-onboarding-title')).toBe(0)
    })

    test('form mode: its fields, labels, help buttons and classes', async () => {
        await open(onb({ floatingButton: false }))
        expect(helps()).toEqual(['charOnboarding'])
        expect(shown('studio-onboarding-floating-html')).toBe(0)
        expect(shown('studio-onboarding-description')).toBe(1)
        expect(shown('studio-onboarding-html')).toBe(0)
        expect(shown('studio-onboarding-full-custom')).toBe(0)
        expect(shown('studio-onboarding-question')).toBe(3)
        expect(shown('studio-onboarding-question-add')).toBe(1)
        expect(document.querySelectorAll('.risu-panel.risu-onboarding')).toHaveLength(1)
        expect(document.querySelectorAll('.risu-onboarding-question')).toHaveLength(3)
        expect(control('studio-onboarding-question-add', 0).classList.contains('risu-icon-add')).toBe(true)
        const text = section().textContent ?? ''
        for (const label of ['charOnboardingTitle', 'description', 'charOnboardingVarName', 'type', 'charOnboardingModeForm', 'charOnboardingModeHTML', 'charOnboardingTypeSingle', 'charOnboardingTypeMultiple', 'charOnboardingTypeText', 'charOnboardingQuestion 1', 'charOnboardingQuestion 3']) {
            expect(text, label).toContain(label)
        }
    })

    test('the floating button html and its help show only while the button is on', async () => {
        await open(onb())
        expect(helps()).toEqual(['charOnboarding', 'charOnboardingFloatingButtonHTML'])
        expect(shown('studio-onboarding-floating-html')).toBe(1)
        expect(section().textContent).toContain('charOnboardingFloatingButtonHTML')
    })

    test('html mode: the custom layout and HTML with their help, and no questions', async () => {
        await open(onb({ mode: 'html', floatingButton: false }))
        expect(helps()).toEqual(['charOnboarding', 'charOnboardingFullCustomHTML', 'charOnboardingHTML'])
        expect(shown('studio-onboarding-html')).toBe(1)
        expect(shown('studio-onboarding-full-custom')).toBe(1)
        expect(shown('studio-onboarding-description')).toBe(0)
        expect(shown('studio-onboarding-question')).toBe(0)
        expect(shown('studio-onboarding-question-add')).toBe(0)
        expect(section().textContent).toContain('HTML')
    })

    test('the missing variable name warning shows only for an empty name', async () => {
        const start = onb()
        qs(start)[1].varName = ''
        await open(start)
        const warned = parts('studio-onboarding-question').map((row) => row.querySelector('[data-part="studio-onboarding-varname-missing"]')?.textContent?.trim() ?? null)
        expect(warned).toEqual([null, 'charOnboardingVarNameMissing', null])
    })

    test('the preview button passes the live character and closes', async () => {
        await open(onb())
        control('studio-onboarding-preview', 0).click()
        await vi.waitFor(() => expect(preview.calls).toHaveLength(1))
        expect(preview.calls[0].preview).toBe(true)
        expect(preview.calls[0].previewChar).toBe(live())
        ;(preview.calls[0].onclose as () => void)()
        flushSync()
        control('studio-onboarding-preview', 0).click()
        await vi.waitFor(() => expect(preview.calls).toHaveLength(2))
    })

    test('the placeholders, with and without an option label', async () => {
        const start = onb()
        opts(start, 1)[0].label = ''
        await open(start)
        expect(input('studio-onboarding-title').placeholder).toBe('Ada')
        expect(input('studio-onboarding-option-value', 0).placeholder).toBe('L1a')
        expect(input('studio-onboarding-option-value', 2).placeholder).toBe('charOnboardingOptionValue')
        expect(input('studio-onboarding-question-title').placeholder).toBe('charOnboardingQuestion')
        expect(input('studio-onboarding-question-description').placeholder).toBe('description')
        expect(input('studio-onboarding-varname').placeholder).toBe('varname')
        expect(input('studio-onboarding-answer-placeholder').placeholder).toBe('charOnboardingPlaceholder')
        expect(input('studio-onboarding-option-label').placeholder).toBe('charOnboardingOptionLabel')
    })

    test('a text question has a placeholder and no options; a choice question the reverse', async () => {
        await open(onb())
        const per = (part: string) => parts('studio-onboarding-question').map((row) => row.querySelectorAll(`[data-part="${part}"]`).length)
        expect(per('studio-onboarding-answer-placeholder')).toEqual([0, 0, 1])
        expect(per('studio-onboarding-option-label')).toEqual([2, 2, 0])
        expect(per('studio-onboarding-option-add')).toEqual([1, 1, 0])
    })

    test('move is disabled at the ends and the icon buttons are named', async () => {
        await open(onb())
        const disabled = (part: string) => (parts(part) as HTMLButtonElement[]).map((button) => button.disabled)
        expect(disabled('studio-onboarding-question-up')).toEqual([true, false, false])
        expect(disabled('studio-onboarding-question-down')).toEqual([false, false, true])
        expect(control('studio-onboarding-question-up', 0).getAttribute('aria-label')).toBe('charOnboardingMoveUp')
        expect(control('studio-onboarding-question-down', 0).getAttribute('aria-label')).toBe('charOnboardingMoveDown')
        expect(control('studio-onboarding-question-remove', 0).getAttribute('aria-label')).toBe('charOnboardingRemoveQuestion')
        expect(control('studio-onboarding-option-remove', 0).getAttribute('aria-label')).toBe('charOnboardingRemoveOption')
    })
})
