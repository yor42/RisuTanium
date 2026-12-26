// @vitest-environment jsdom
// Onboarding in Studio history, through the real service with a fake clock and the memory store: the conflict rule per
// top-level key, the journal and restore line, revert, the size behaviour of html and the planner's working hash.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { createOnboarding, createOnboardingQuestion } from 'src/ts/onboarding'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { buildMoveQuestion, buildOnboardingEnable, buildOnboardingText, buildOptionText, buildQuestionText, buildQuestionType } from 'src/ts/studio/edit/onboardingOps'
import { COALESCE_MS, type LiveReader, type OwnerRecord } from '../historyModel'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService, type OwnerView } from '../ownerHistory.svelte'
import { planObjStep, type ObjEntry, type ObjFamilyOp } from '../objectListOps'
import { fingerprintElement } from '../listFingerprint'
import { propFieldChangeBetween, type PropFieldValue } from '../propFieldChange'
import { characterOwnerKey, chatOwnerKey, SAVE_DEBOUNCE_MS } from '../ownerPhase'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, storedRecord, type MemoryStudioStore } from './studioStoreDoubles'
import { build, liveCharacter, makeCharacter, putCharacter, rows, textEdit, type LiveCharacter } from './objService.test-helpers'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
    }
})

const A = characterOwnerKey('A')
const C1 = chatOwnerKey('A', 'c1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService
let visit = 'v1'
let sessions = 0

type Onboarding = Record<string, unknown>

function createService(shared?: Map<string, string>): OwnerHistoryService {
    store = createMemoryStudioStore({ shared })
    sessions += 1
    return createOwnerHistoryService({
        store,
        claim: createClaimDouble(),
        clock,
        pageSession: `p${sessions}`,
        getVisitId: () => visit,
        registerLeaveFlush: () => () => {},
    })
}

async function start(onboarding?: Onboarding | null, extra: Record<string, unknown> = {}): Promise<void> {
    const character = makeCharacter({ globalLore: rows(2), chats: [{ id: 'c1', note: '', fmIndex: -1, localLore: rows(1) }] })
    putCharacter({ ...character, ...extra, ...(onboarding === undefined ? {} : { onboarding }) })
    clock = createFakeClock()
    visit = 'v1'
    service = createService()
    await service.whenReady(A)
    await service.whenReady(C1)
}

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const live = (): LiveCharacter & { onboarding?: Onboarding; license?: string } => liveCharacter()
const ob = (): Onboarding => live().onboarding as Onboarding
const snapshot = (): string => JSON.stringify(live().onboarding ?? null)
const later = (): void => clock.tick(COALESCE_MS + 1)

const obLabel = (field?: string): Extract<ObjBuildResult, { ok: true }>['label'] => (field === undefined ? { kind: 'prop', prop: 'onboarding' } : { kind: 'prop', prop: 'onboarding', field })

function fieldEdit(key: string, after: PropFieldValue, coalesceKey: string | null = `onboarding:${key}`) {
    return build([{ op: 'propField', prop: 'onboarding', key, after }], obLabel(key), coalesceKey)
}

const set = (key: string, value: unknown) => service.objEdit(A, fieldEdit(key, { had: true, value: value as never }))

const create = () => service.objEdit(A, build([{ op: 'propSet', prop: 'onboarding', after: { had: true, value: createOnboarding() as unknown as ObjEntry } }], obLabel()))

const form = (extra: Onboarding = {}): Onboarding => ({ ...(createOnboarding() as unknown as Onboarding), ...extra })

function stored(): OwnerRecord | undefined {
    return storedRecord(store.shared, A)?.record
}

async function saved(): Promise<void> {
    await clock.advance(SAVE_DEBOUNCE_MS + 1)
}

describe('T4: a conflict in the same field', () => {
    test('undo is refused while the field differs and applies again when it returns', async () => {
        await start(form({ title: 'old' }))
        expect(set('title', 'new').ok).toBe(true)
        ob().title = 'classic'
        const before = snapshot()
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(snapshot()).toBe(before)
        expect(service.view(A).done).toHaveLength(1)
        ob().title = 'new'
        expect(service.undo(A).ok).toBe(true)
        expect(ob().title).toBe('old')
    })

    test('the create step is refused once the object changed elsewhere', async () => {
        await start()
        expect(create().ok).toBe(true)
        ob().title = 'classic'
        const before = snapshot()
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(snapshot()).toBe(before)
        expect(service.view(A).done).toHaveLength(1)
    })

    test('an untouched create step undoes to no onboarding key', async () => {
        await start()
        create()
        expect(service.undo(A).ok).toBe(true)
        expect(Object.hasOwn(live(), 'onboarding')).toBe(false)
        expect(service.redo(A).ok).toBe(true)
        expect(ob()).toEqual(createOnboarding())
    })

    test('a change to another field does not block undo and survives it', async () => {
        await start(form({ title: 'old', mode: 'form' }))
        set('title', 'new')
        ob().mode = 'html'
        expect(service.undo(A).ok).toBe(true)
        expect([ob().title, ob().mode]).toEqual(['old', 'html'])
    })
})

describe('T5: html changed elsewhere outside the span', () => {
    test('a change of the same length outside the edited text refuses undo and writes nothing', async () => {
        await start(form({ html: 'aaa<b>x</b>zzz' }))
        set('html', 'aaa<b>y</b>zzz')
        ob().html = 'aab<b>y</b>zzz'
        const before = snapshot()
        const marks = h.marks
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(snapshot()).toBe(before)
        expect(h.marks).toBe(marks)
    })
})

describe('T6: values of other shapes and replaced objects', () => {
    test('a wrong-typed value is recorded and put back by undo', async () => {
        await start(form({ title: 5 }))
        set('title', 'typed')
        expect(service.undo(A).ok).toBe(true)
        expect(ob().title).toBe(5)
    })

    test('a stored null, and a deleted object, refuse a field step', async () => {
        await start(form({ title: 'a' }))
        set('title', 'b')
        live().onboarding = null as unknown as Onboarding
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(live().onboarding).toBeNull()
        delete live().onboarding
        expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(service.view(A).done).toHaveLength(1)
    })

    test('the create step is passed over when the object is already gone', async () => {
        await start()
        create()
        delete live().onboarding
        expect(service.undo(A)).toMatchObject({ ok: true, already: 'undo' })
        expect(Object.hasOwn(live(), 'onboarding')).toBe(false)
    })

    test('a replaced object is judged on the step\'s own key', async () => {
        await start(form({ title: 'a' }))
        set('title', 'b')
        live().onboarding = form({ title: 'b', description: 'from a card', extra: { kept: 1 } })
        expect(service.undo(A).ok).toBe(true)
        expect(ob()).toEqual(form({ title: 'a', description: 'from a card', extra: { kept: 1 } }))
    })

    test('an absent value does not read as the empty string', async () => {
        const start0 = form()
        delete start0.description
        await start(start0)
        set('description', 'x')
        expect(service.undo(A).ok).toBe(true)
        expect(Object.hasOwn(ob(), 'description')).toBe(false)
        ob().description = ''
        expect(service.redo(A)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(ob().description).toBe('')
    })
})

describe('T8 and T9: the size of html steps', () => {
    const HTML_LENGTH = 512 * 1024
    const bigHtml = (): string => '<div class="row">\n  <p>"text"</p>\n</div>\n'.repeat(Math.ceil(HTML_LENGTH / 40)).slice(0, HTML_LENGTH)

    test('twenty small edits of 500 KB html keep every older step stored, untrimmed and under 4 KB each', async () => {
        const html = bigHtml()
        await start(form({ html }))
        set('title', 'older step')
        later()
        let current = html
        for (let i = 0; i < 20; i++) {
            const at = 1000 + i * 977
            current = current.slice(0, at) + 'q' + current.slice(at)
            expect(set('html', current).ok).toBe(true)
            later()
        }
        await saved()
        expect(service.view(A).banner).toBeNull()
        const record = stored()
        expect(record?.done).toHaveLength(21)
        for (const step of record?.done ?? []) {
            expect(JSON.stringify(step).length * 2).toBeLessThan(4096)
        }
    })

    test('a full replacement applies, trims the stored history and says so', async () => {
        await start(form({ html: 'a'.repeat(600_000) }))
        set('title', 'older step')
        later()
        const replaced = 'b'.repeat(600_000)
        expect(set('html', replaced).ok).toBe(true)
        expect(ob().html).toBe(replaced)
        await saved()
        expect(service.view(A).banner).toBe('trimmed')
        expect(stored()?.done).toEqual([])
    })
})

describe('T10: the restore sheet', () => {
    test('onboarding and lorebook changes of one visit are two lines, and a conflict refuses only its own line', async () => {
        await start(form({ title: 'a' }))
        service.objEdit(A, textEdit(0, 'comment', 'studio lore'))
        set('title', 'b')
        expect(service.view(A).restoreLines).toEqual([{ list: 'lore', n: 1 }, { list: 'onboarding', n: 1 }])
        ob().title = 'classic'
        const result = service.restore(A, new Set(), { lines: ['lore', 'onboarding'] })
        expect(result).toMatchObject({ ok: true, linesRefused: ['onboarding'] })
        expect((live().globalLore as { comment: string }[])[0].comment).toBe('Row 0')
        expect(ob().title).toBe('classic')
    })

    test('an earlier visit\'s point names onboarding for a character and not for a chat', async () => {
        await start(form({ title: 'a' }))
        set('title', 'b')
        service.editText(A, 'desc', 'a field of the first visit')
        service.editText(C1, 'note', 'a field of the chat')
        await saved()
        visit = 'v2'
        const reloaded = createService(new Map(store.shared))
        await reloaded.whenReady(A)
        await reloaded.whenReady(C1)
        expect(reloaded.view(A).restoreNotes).toEqual(['lore', 'regex', 'trigger', 'onboarding'])
        expect(reloaded.view(C1).restoreNotes).toEqual(['lore'])
    })
})

describe('T11: revert and the working hash', () => {
    test('revert across create, title, html and description steps restores all of them', async () => {
        await start()
        create()
        const first = service.view(A).done[0].id
        later()
        set('title', 'T')
        later()
        set('html', '<p></p>')
        later()
        set('html', '<p>Hello</p>')
        later()
        service.editText(A, 'desc', 'a field of another kind')
        later()
        set('description', 'D')
        expect(service.revertTo(A, first).ok).toBe(true)
        expect(ob()).toEqual(createOnboarding())
        expect(live().desc).toBe('d0')
    })

    const reader = (value: ObjEntry): LiveReader => ({
        field: () => ({ had: false }),
        greetings: () => null,
        fmIndex: () => null,
        prop: () => ({ had: true, value }),
    }) as unknown as LiveReader

    const titleOp = (before: string, after: string): ObjFamilyOp => ({
        op: 'propField',
        prop: 'onboarding',
        key: 'title',
        change: propFieldChangeBetween('text', { had: true, value: before }, { had: true, value: after }),
    })

    test('a propSet drops the kept hash: the next text op hashes the working text again', () => {
        const ops: ObjFamilyOp[] = [
            titleOp('a', 'b'),
            { op: 'propSet', prop: 'onboarding', before: { had: true, value: { title: 'b' } }, after: { had: true, value: { title: 'z' } } },
            titleOp('z', 'y'),
        ]
        const plan = planObjStep(ops, reader({ title: 'a' }), new Set())
        expect(plan.ok).toBe(true)
    })

    test('a value op drops the kept hash: a text op that does not start from its value is refused', () => {
        const ops: ObjFamilyOp[] = [
            titleOp('a', 'b'),
            { op: 'propField', prop: 'onboarding', key: 'title', change: { kind: 'value', before: { had: true, value: 'b' }, after: { had: true, value: 'q' } } },
            // A pure insertion holds at offset 1 of any one-unit text, so only the hash can refuse it.
            titleOp('b', 'bc'),
        ]
        const plan = planObjStep(ops, reader({ title: 'a' }), new Set())
        expect(plan).toMatchObject({ ok: false, failure: { kind: 'changed', at: 2 } })
    })

    test('a run of text ops on one key applies in order', () => {
        const plan = planObjStep([titleOp('a', 'ab'), titleOp('ab', 'abc')], reader({ title: 'a' }), new Set())
        expect(plan.ok && plan.writes.at(-1)).toMatchObject({ op: 'propField', key: 'title', value: { had: true, value: 'abc' } })
    })

    test('the from text must sit at its offset', () => {
        const op: ObjFamilyOp = { op: 'propField', prop: 'onboarding', key: 'title', change: { kind: 'text', at: 0, from: 'c', to: 'z', before: fingerprintElement('abc'), after: fingerprintElement('abz') } }
        expect(planObjStep([op], reader({ title: 'abc' }), new Set()).ok).toBe(false)
    })
})

describe('T20: a character made private', () => {
    test('undo of an onboarding step is refused and writes nothing', async () => {
        await start(form({ title: 'a' }))
        set('title', 'b')
        live().license = 'private'
        const before = snapshot()
        const marks = h.marks
        expect(service.undo(A).ok).toBe(false)
        expect(snapshot()).toBe(before)
        expect(h.marks).toBe(marks)
    })
})

describe('T23: two changes are joined only where one ends and the other starts', () => {
    const questionsOf = (...titles: string[]): Onboarding[] => titles.map((title) => ({ ...(createOnboardingQuestion() as unknown as Onboarding), id: title, title }))

    const cases = [
        {
            key: 'questions',
            initial: (): unknown => [],
            first: (): unknown => questionsOf('s1'),
            classic: (): void => {
                ;(ob().questions as Onboarding[]).push(...questionsOf('classic'))
            },
            second: (): unknown => [...questionsOf('s1b'), ...questionsOf('classic')],
            // The second edit without the classic change in between.
            followUp: (): unknown => questionsOf('s1b'),
        },
        {
            key: 'html',
            initial: (): unknown => '<p></p>',
            first: (): unknown => '<p>Hello</p>',
            classic: (): void => {
                ob().html += '<i>classic</i>'
            },
            second: (): unknown => '<p>Hello!</p><i>classic</i>',
            followUp: (): unknown => '<p>Hello!</p>',
        },
    ]

    for (const c of cases) {
        test(`${c.key}: the restore line is refused and nothing is written`, async () => {
            await start(form({ [c.key]: c.initial() }))
            set(c.key, c.first())
            later()
            c.classic()
            set(c.key, c.second())
            expect(service.journalForTests(A).get('onboarding')).toHaveLength(2)
            const before = JSON.parse(snapshot())
            const result = service.restore(A, new Set(), { lines: ['onboarding'] })
            expect(result).toMatchObject({ ok: false, linesRefused: ['onboarding'] })
            expect(ob()).toEqual(before)
        })

        test(`${c.key}: the same inside the coalescing window makes two steps, and only the newest undoes`, async () => {
            await start(form({ [c.key]: c.initial() }))
            set(c.key, c.first())
            c.classic()
            set(c.key, c.second())
            expect(service.view(A).done).toHaveLength(2)
            expect(service.undo(A).ok).toBe(true)
            const afterUndo = JSON.stringify(ob()[c.key])
            expect(afterUndo).toContain('classic')
            expect(service.undo(A)).toMatchObject({ ok: false, reason: 'precondition' })
            expect(JSON.stringify(ob()[c.key])).toBe(afterUndo)
        })

        test(`${c.key}: without a classic change the entries merge and the line restores the start`, async () => {
            await start(form({ [c.key]: c.initial() }))
            set(c.key, c.first())
            later()
            set(c.key, c.followUp())
            expect(service.journalForTests(A).get('onboarding')).toHaveLength(1)
            expect(service.restore(A, new Set(), { lines: ['onboarding'] }).ok).toBe(true)
            expect(ob()[c.key]).toEqual(c.initial())
        })
    }

    test('typing inside the window stays one step', async () => {
        await start(form({ title: '' }))
        set('title', 'a')
        set('title', 'ab')
        expect(service.view(A).done).toHaveLength(1)
        service.undo(A)
        expect(ob().title).toBe('')
    })
})

describe('T26: the step\'s result already stands', () => {
    test('undo moves the step without writing, for a text and a value field, and redo then applies', async () => {
        await start(form({ title: 'old', enabled: true }))
        set('title', 'new')
        later()
        set('enabled', false)
        for (const [key, value] of [['enabled', true], ['title', 'old']] as const) {
            ob()[key] = value
            const marks = h.marks
            const before = snapshot()
            expect(service.undo(A)).toMatchObject({ ok: true, already: 'undo' })
            expect(snapshot()).toBe(before)
            expect(h.marks).toBe(marks)
        }
        expect(service.view(A).done).toHaveLength(0)
        expect(service.view(A).undone).toHaveLength(2)
        expect(service.redo(A).ok).toBe(true)
        expect(ob().title).toBe('new')
        expect(service.redo(A).ok).toBe(true)
        expect(ob().enabled).toBe(false)
    })
})

describe('question edits leave the value, the steps and the marks of a whole write', () => {
    const questions = (): Onboarding[] => [
        { id: 'q1', title: 'One', varName: 'v1', type: 'single', extra: { deep: [1, { z: 1 }] }, options: [{ label: 'Yes', value: 'y', note: { n: 1 } }] },
        { id: 'q2', title: 'Two', varName: 'v2', type: 'single', options: [{ label: 'No', value: 'n' }] },
    ]
    const list = (): Onboarding[] => ob().questions as Onboarding[]
    const records = (): string => JSON.stringify([service.view(A).done, service.view(A).undone])

    test('G: typing, a type change, undo, redo and a move', async () => {
        await start(form({ questions: questions() }))
        const q1 = { index: 0, id: 'q1' }
        const q2 = { index: 1, id: 'q2' }
        const run = (build: Parameters<OwnerHistoryService['objEdit']>[1]): void => {
            expect(service.objEdit(A, build).ok).toBe(true)
        }
        const marks = h.marks
        run(buildQuestionText(q1, 'title', 'a'))
        run(buildQuestionText(q1, 'title', 'ab'))
        later()
        run(buildOptionText(q1, 0, 'label', 'Aye'))
        later()
        run(buildQuestionType(q2, 'text'))
        expect(service.undo(A).ok).toBe(true)
        expect(list()[1].type).toBe('single')
        expect(service.redo(A).ok).toBe(true)
        expect(list()[1].type).toBe('text')
        later()
        run(buildMoveQuestion(q1, 1))
        expect(list().map((question) => question.id)).toEqual(['q2', 'q1'])

        const recorded = records()
        const moved = list()[1]
        ;(moved.extra as { deep: unknown[] }).deep.push(2)
        ;(moved.options as Onboarding[])[0].label = 'classic'
        expect(records()).toBe(recorded)
        ;(moved.extra as { deep: unknown[] }).deep.pop()
        ;(moved.options as Onboarding[])[0].label = 'Aye'

        expect(service.undo(A).ok).toBe(true)
        expect(JSON.stringify(ob().questions)).toBe(
            '[{"id":"q1","title":"ab","varName":"v1","type":"single","extra":{"deep":[1,{"z":1}]},"options":[{"label":"Aye","value":"y","note":{"n":1}}]},'
            + '{"id":"q2","title":"Two","varName":"v2","type":"text","options":[{"label":"No","value":"n"}]}]',
        )
        expect(service.view(A).done).toHaveLength(3)
        expect(service.view(A).undone).toHaveLength(1)
        expect(h.marks - marks).toBe(8)

        const undone = records()
        list()[0].title = 'classic'
        expect(records()).toBe(undone)
    })
})

describe('one edit copies the onboarding once', () => {
    test('R: the property is read a single time', async () => {
        await start(form({ questions: [createOnboardingQuestion(), createOnboardingQuestion(), createOnboardingQuestion()] as unknown as Onboarding[] }))
        const id = (ob().questions as Onboarding[])[1].id as string
        let copies = 0
        live().onboarding = new Proxy(ob(), {
            ownKeys(target) {
                copies += 1
                return Reflect.ownKeys(target)
            },
        })
        expect(service.objEdit(A, buildQuestionText({ index: 1, id }, 'title', 'zz')).ok).toBe(true)
        expect((ob().questions as Onboarding[])[1].title).toBe('zz')
        expect(copies).toBe(1)
    })
})

describe('a field step over the stored record', () => {
    test('a reload reads the steps back and undoes them', async () => {
        await start(form({ html: '<p></p>' }))
        set('html', '<p>x</p>')
        await saved()
        const reloaded = createService(new Map(store.shared))
        await reloaded.whenReady(A)
        expect(reloaded.undo(A).ok).toBe(true)
        expect(ob().html).toBe('<p></p>')
        expect(DBState.db.characters).toHaveLength(1)
    })
})

describe('a restore line that comes to nothing', () => {
    let stop: (() => void) | null = null
    afterEach(() => {
        stop?.()
        stop = null
    })

    // The restore lines an open History panel shows: derived from the view, so they change only when the view does.
    function watchLines(): () => OwnerView['restoreLines'] {
        let seen: OwnerView['restoreLines'] = []
        stop = $effect.root(() => {
            const lines = $derived(service.view(A).restoreLines)
            $effect(() => {
                seen = lines
            })
        })
        return () => {
            flushSync()
            return seen
        }
    }

    // The first visit turns onboarding on and titles it "a". The second titles it "b", reverts to before onboarding
    // existed and then to the "a" title, so its journal holds a title change and a whole-value change that cancel.
    async function toTheStart(): Promise<void> {
        await start()
        expect(service.editText(A, 'desc', 'd1').ok).toBe(true)
        const beforeOnboarding = service.view(A).done[0].id
        later()
        expect(service.objEdit(A, buildOnboardingEnable(true)).ok).toBe(true)
        later()
        expect(service.objEdit(A, buildOnboardingText('title', 'a')).ok).toBe(true)
        const titledA = service.view(A).done.at(-1)!.id
        later()
        visit = 'v2'
        expect(service.objEdit(A, buildOnboardingText('title', 'b')).ok).toBe(true)
        later()
        expect(service.revertTo(A, beforeOnboarding).ok).toBe(true)
        expect(live().onboarding).toBeUndefined()
        later()
        expect(service.revertTo(A, titledA).ok).toBe(true)
        expect(ob().title).toBe('a')
        later()
    }

    const onboardingLine = expect.objectContaining({ list: 'onboarding' })
    const restoreLine = () => service.restore(A, new Set(), { lines: ['onboarding'] })

    test('the restore answers unchanged, records and saves nothing, and the line leaves the open panel', async () => {
        await toTheStart()
        const lines = watchLines()
        expect(lines()).toContainEqual(onboardingLine)
        await saved()
        const saves = store.saves.length
        const marks = h.marks
        const steps = service.view(A).done
        const before = snapshot()

        expect(restoreLine()).toMatchObject({ ok: true, unchanged: true })

        expect(service.view(A).done).toEqual(steps)
        expect(h.marks).toBe(marks)
        expect(snapshot()).toBe(before)
        expect(lines()).toEqual([])
        await saved()
        expect(store.saves).toHaveLength(saves)

        later()
        expect(service.objEdit(A, buildOnboardingText('title', 'c')).ok).toBe(true)
        expect(lines()).toEqual([{ list: 'onboarding', n: 1 }])
    })

    test('a step that can be redone stays redoable', async () => {
        await toTheStart()
        expect(service.editText(A, 'desc', 'd9').ok).toBe(true)
        expect(service.undo(A).ok).toBe(true)
        const undone = service.view(A).undone
        expect(undone).toHaveLength(1)
        const lines = watchLines()
        expect(lines()).toContainEqual(onboardingLine)

        expect(restoreLine()).toMatchObject({ ok: true, unchanged: true })

        expect(service.view(A).undone).toEqual(undone)
        expect(lines()).toEqual([])
    })

    test('with a field to restore, the step holds only the field and the line is gone', async () => {
        await toTheStart()
        expect(service.editText(A, 'desc', 'd9').ok).toBe(true)
        later()
        const lines = watchLines()
        expect(lines()).toContainEqual(onboardingLine)

        expect(restoreLine()).toMatchObject({ ok: true })

        expect(service.view(A).done.at(-1)?.ops.map((op) => op.op)).toEqual(['set'])
        expect(live().desc).toBe('d1')
        expect(ob().title).toBe('a')
        expect(lines()).toEqual([])
    })
})
