// @vitest-environment jsdom
// A revert and a restore line store only their net change: repeating them adds nothing to a stored step or to the visit
// journal beyond the user's own edits. Real service and history model over the memory store.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { createOnboarding, createOnboardingQuestion } from 'src/ts/onboarding'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import type { MergePreview } from '../../assets/mergePreview'
import type { SurvivorDeps } from '../../edit/assetSetters'
import { buildOnboardingText, buildOnboardingValue, buildQuestionText, type OnboardingTextKey } from '../../edit/onboardingOps'
import { COALESCE_MS, type OwnerRecord, type Step } from '../historyModel'
import type { ObjDraft } from '../objectListOps'
import type { ObjListName } from '../objectLists'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService, type StudioResult } from '../ownerHistory.svelte'
import { characterOwnerKey, SAVE_DEBOUNCE_MS } from '../ownerPhase'
import { CAP_BYTES, ownerCapFor, planFull, stepPart } from '../studioHistoryStore'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, storedRecord, type MemoryStudioStore } from './studioStoreDoubles'
import { build, clone, liveCharacter, makeCharacter, putCharacter, rows, textEdit, type LiveCharacter } from './objService.test-helpers'

// One database object for every module graph of this file: T6 loads a second one.
const h = vi.hoisted(() => ({ marks: 0, state: { db: { characters: [] as unknown[], modules: [] as unknown[] } } }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: h.state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

type Create = typeof createOwnerHistoryService

let clock: FakeClock
let store: MemoryStudioStore
let service: OwnerHistoryService
let sessions = 0
let gone: Set<string>

function createService(create: Create = createOwnerHistoryService, shared?: Map<string, string>, readFiles = false): OwnerHistoryService {
    store = createMemoryStudioStore({ shared })
    sessions += 1
    return create({
        store,
        claim: createClaimDouble(),
        clock,
        pageSession: `g${sessions}`,
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        ...(readFiles ? { openAssetFileReader: async () => ({ concurrency: 1, stateOf: async (path: string) => (gone.has(path) ? ('gone' as const) : ('present' as const)) }) } : {}),
    })
}

type Entry = Record<string, unknown>

type Character = LiveCharacter & {
    onboarding?: Record<string, unknown>
    additionalAssets?: string[][]
}

const live = (): Character => liveCharacter() as Character

async function start(extra: Record<string, unknown> = {}, readFiles = false): Promise<void> {
    putCharacter({ ...makeCharacter(), ...extra })
    clock = createFakeClock()
    gone = new Set()
    service = createService(createOwnerHistoryService, undefined, readFiles)
    await service.whenReady(A)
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
    DBState.db = { characters: [], modules: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const done = (): readonly Step[] => service.view(A).done
const sizeOfLast = (): number => done()[done().length - 1].ops.length
const ok = (result: StudioResult): void => expect(result).toMatchObject({ ok: true })
const later = (): void => clock.tick(COALESCE_MS + 1)

// Every step of the history is still held by the stored copy under the store's size cap.
function expectEveryStepKept(): void {
    const record: OwnerRecord = {
        ownerKey: A,
        touchedAt: 1,
        done: [...done()],
        undone: [...service.view(A).undone],
        deleted: [...service.view(A).deleted],
        restore: service.view(A).restore,
    }
    const plan = planFull(record as Parameters<typeof planFull>[0], 'probe', ownerCapFor(CAP_BYTES), new WeakMap())
    expect(done().filter((step) => !plan.baseline.parts.has(stepPart(step.id))).map((step) => step.id)).toEqual([])
}

// Ops held by the visit journal, per list.
function journalSizes(): Map<ObjListName, number> {
    return new Map([...service.journalForTests(A)].map(([list, entries]) => [list, entries.reduce((sum, entry) => sum + entry.ops.length, 0)]))
}

interface Kind {
    list: ObjListName
    extra: () => Record<string, unknown>
    edit: (i: number) => StudioResult
}

const draftEdit = (draft: ObjDraft, list: 'regex' | 'trigger', field: string): StudioResult =>
    service.objEdit(A, build([draft], { kind: 'obj', list, action: 'edit', name: null, field } as Extract<ObjBuildResult, { ok: true }>['label']))

const regexRows = (): Entry[] => Array.from({ length: 10 }, (_, i) => ({ comment: `r${i}`, in: `a${i}`, out: `b${i}`, type: 'editinput' }))
const triggerRows = (): Entry[] => Array.from({ length: 10 }, (_, i) => ({ comment: `t${i}`, type: 'start', conditions: [], effect: [{ type: 'setvar', var: '', value: '', operator: '=' }] }))

const onboardingWith = (): Entry => ({
    ...(createOnboarding() as unknown as Entry),
    title: 'title',
    description: 'description',
    html: '<p>html</p>',
    questions: [createOnboardingQuestion()],
})

const TEXT_KEYS: readonly OnboardingTextKey[] = ['title', 'description', 'html', 'floatingButtonHTML']

const onboardingText = (key: OnboardingTextKey, i: number): StudioResult => service.objEdit(A, buildOnboardingText(key, `${'word '.repeat(i + 1)}${i}`))

const questionText = (i: number): StudioResult => {
    const [question] = live().onboarding?.questions as { id: unknown }[]
    return service.objEdit(A, buildQuestionText({ index: 0, id: question.id }, 'title', `question ${i}`))
}

const KINDS: [string, Kind][] = [
    ['lore', { list: 'lore', extra: () => ({ globalLore: rows(20) }), edit: (i) => service.objEdit(A, textEdit(i % 10, 'content', `edited text ${i}`, null)) }],
    ['regex', { list: 'regex', extra: () => ({ customscript: regexRows() }), edit: (i) => draftEdit({ op: 'objSet', list: 'regex', index: i, field: 'out', after: { had: true, value: `edited ${i}` } }, 'regex', 'out') }],
    ['trigger', { list: 'trigger', extra: () => ({ triggerscript: triggerRows() }), edit: (i) => draftEdit({ op: 'objSet', list: 'trigger', index: i, field: 'comment', after: { had: true, value: `edited ${i}` } }, 'trigger', 'comment') }],
    ['onboarding title', { list: 'onboarding', extra: () => ({ onboarding: onboardingWith() }), edit: (i) => onboardingText('title', i) }],
    ['onboarding html', { list: 'onboarding', extra: () => ({ onboarding: onboardingWith() }), edit: (i) => onboardingText('html', i) }],
    ['onboarding questions', { list: 'onboarding', extra: () => ({ onboarding: onboardingWith() }), edit: questionText }],
    ['onboarding, several keys', {
        list: 'onboarding',
        extra: () => ({ onboarding: onboardingWith() }),
        edit: (i) => {
            const turn = i % 6
            if (turn < 4) return onboardingText(TEXT_KEYS[turn], i)
            if (turn === 4) return questionText(i)
            return service.objEdit(A, buildOnboardingValue('mode', i % 12 === 5 ? 'html' : 'form'))
        },
    }],
]

describe('T1: restore lines and reverts, alternating, never grow a step or the visit journal', () => {
    test.each(KINDS)('%s: ten edits, then forty actions', async (_name, kind) => {
        await start(kind.extra())
        for (let i = 0; i < 10; i++) {
            later()
            ok(kind.edit(i))
        }
        expect(done()).toHaveLength(10)
        const newestEdit = done()[9].id
        for (let action = 1; action <= 40; action++) {
            later()
            const before = journalSizes()
            const line = action % 2 === 1
            ok(line ? service.restore(A, new Set(), { lines: [kind.list] }) : service.revertTo(A, newestEdit))
            expect(done()).toHaveLength(10 + action)
            expect(sizeOfLast(), `ops of the step at action ${action}`).toBeLessThanOrEqual(10)
            const after = journalSizes()
            if (line) {
                expect(after.get(kind.list) ?? 0, `journal ops after the restore line at action ${action}`).toBe(0)
            } else {
                for (const [list, count] of after) {
                    expect(count, `journal ops at action ${action}`).toBeLessThanOrEqual((before.get(list) ?? 0) + sizeOfLast())
                }
            }
            expectEveryStepKept()
        }
    })
})

// ---------------------------------------------------------------- assets

const byPathOnly: SurvivorDeps = { hashOf: () => undefined }
const NAMES = Array.from({ length: 12 }, (_, i) => `a${i}`)
const assetRows = (): string[][] => NAMES.map((name) => [name, `assets/${name}.png`, 'png'])

// A merge of one text edit, with no row removed.
function textMerge(offset: number, from: string, to: string): MergePreview {
    return {
        ownerKind: 'character',
        kind: 'asset',
        keptName: 'a0',
        removedNames: [],
        array: 'additionalAssets',
        rowOps: [],
        keptRows: [],
        missingRows: [],
        folderOps: [],
        textEdits: [{ target: 'lore/0/content', offset, from, to }],
        preWrite: [],
        alreadyShows: [],
        notRewritten: [],
        closeNames: [],
        nameLists: [],
        modulesHolding: [],
        folderOutcome: { state: 'absent', kept: null, from: 'none', dropped: [] },
        partialNames: [],
        matchedExactly: false,
    }
}

interface AssetKind {
    extra: () => Record<string, unknown>
    edit: (i: number) => StudioResult
}

const renameRows: AssetKind = {
    extra: () => ({ additionalAssets: assetRows(), emotionImages: [] }),
    edit: (i) => service.assetRename(A, 'additionalAssets', i, `renamed${i}`),
}

const ASSET_KINDS: [string, AssetKind][] = [
    ['rows', renameRows],
    ['folders', {
        extra: () => ({ additionalAssets: assetRows(), emotionImages: [] }),
        edit: (i) => (i < 2 ? service.assetFolder(A, { kind: 'create', name: i === 0 ? 'F' : 'G' }) : service.assetFolder(A, { kind: 'move', names: [NAMES[i]], folder: 'F' })),
    }],
    ['texts', {
        // A lorebook entry's text is stored by a revert as a chain of text edits.
        extra: () => ({ additionalAssets: assetRows(), emotionImages: [], globalLore: [{ key: '', content: Array.from({ length: 10 }, (_, i) => `{{image::k${i}}}`).join(' ') }] }),
        // Each step renames the name inside one reference; the references are 14 characters apart.
        edit: (i) => service.assetMerge(A, textMerge(i * 14 + 9, `k${i}`, `z${i}`), byPathOnly),
    }],
    ['portraits', { extra: () => ({ additionalAssets: [], emotionImages: [], image: 'assets/main.png', ccAssets: [] }), edit: (i) => service.portraitAdd(A, `assets/p${i}.png`, {}) }],
]

async function tenEdits(kind: AssetKind, readFiles = false): Promise<void> {
    await start(kind.extra(), readFiles)
    for (let i = 0; i < 10; i++) {
        later()
        ok(kind.edit(i))
    }
    expect(done()).toHaveLength(10)
}

describe('T2: reverts between the fifth and the tenth asset step keep every step small', () => {
    test.each(ASSET_KINDS)('%s: sixteen reverts', async (_name, kind) => {
        await tenEdits(kind)
        const fifth = done()[4].id
        const tenth = done()[9].id
        for (let i = 0; i < 16; i++) {
            later()
            ok(service.revertTo(A, i % 2 === 0 ? fifth : tenth))
            expect(done()).toHaveLength(11 + i)
            expect(sizeOfLast(), `ops of the step at revert ${i + 1}`).toBeLessThanOrEqual(5)
        }
    })
})

describe('T3: after an outside change or a gone file, repeated reverts keep a constant size', () => {
    // The sizes of the two steps of each of eight rounds; a revert that lands nothing adds no step and counts 0.
    async function rounds(revert: (id: string) => StudioResult | Promise<StudioResult>): Promise<number[][]> {
        const fifth = done()[4].id
        const tenth = done()[9].id
        const sizes: number[][] = []
        for (let round = 0; round < 8; round++) {
            const pair: number[] = []
            for (const target of [fifth, tenth]) {
                later()
                const count = done().length
                ok(await revert(target))
                pair.push(done().length > count ? sizeOfLast() : 0)
            }
            sizes.push(pair)
        }
        return sizes
    }

    function expectConstant(sizes: number[][]): void {
        expect(sizes.flat().some((size) => size > 0)).toBe(true)
        for (let round = 2; round < sizes.length; round++) {
            expect(sizes[round], `round ${round + 1} of ${JSON.stringify(sizes)}`).toEqual(sizes[1])
        }
        for (const size of sizes.flat()) expect(size).toBeLessThanOrEqual(5)
    }

    test('one row changed outside Studio', async () => {
        await tenEdits(renameRows)
        const list = live().additionalAssets as string[][]
        list[7] = ['outside', 'assets/a7.png', 'png']
        expectConstant(await rounds((id) => service.revertTo(A, id)))
        expect((live().additionalAssets as string[][])[7][0]).toBe('outside')
    })

    test('one file gone', async () => {
        // The sixth step deletes the last row; its file is gone afterwards.
        await tenEdits({ extra: renameRows.extra, edit: (i) => (i === 5 ? service.assetDelete(A, 'additionalAssets', [11]) : renameRows.edit(i)) }, true)
        gone.add('assets/a11.png')
        expectConstant(await rounds((id) => service.replay(A, { kind: 'revert', stepId: id })))
        expect((live().additionalAssets as string[][]).some((row) => row[1] === 'assets/a11.png')).toBe(false)
    })
})

// ---------------------------------------------------------------- a record written by a build that keeps every op

// The service of a second module graph whose net-change module keeps every op, so it stores each walk whole.
async function createKeepingEverything(): Promise<Create> {
    vi.resetModules()
    vi.doMock('../netOps', () => ({
        cancelInverses: <T>(ops: readonly T[]): T[] => [...ops],
        netObjOps: <T>(ops: readonly T[]): T[] => [...ops],
        journalNetsOut: (): boolean => false,
    }))
    try {
        // The graph has its own Studio screen state, so the character is selected there too.
        const screen = await import('src/ts/studio/studioScreen.svelte')
        screen.studioScreen.chaId = 'A'
        return (await import('../ownerHistory.svelte')).createOwnerHistoryService
    } finally {
        vi.doUnmock('../netOps')
        vi.resetModules()
    }
}

describe('T6: a record holding a step with a whole walk in it', () => {
    test('loads and undoes, and a revert across such steps stores only the net change', async () => {
        const keepingEverything = await createKeepingEverything()
        putCharacter(makeCharacter({ globalLore: rows(20) }))
        clock = createFakeClock()
        service = createService(keepingEverything)
        await service.whenReady(A)
        for (let i = 0; i < 10; i++) {
            later()
            ok(service.objEdit(A, textEdit(i, 'content', `edited text ${i}`, null)))
        }
        const newestEdit = done()[9].id
        for (let action = 1; action <= 6; action++) {
            later()
            ok(action % 2 === 1 ? service.restore(A, new Set(), { lines: ['lore'] }) : service.revertTo(A, newestEdit))
        }
        expect(Math.max(...done().map((step) => step.ops.length))).toBeGreaterThanOrEqual(30)
        await clock.advance(SAVE_DEBOUNCE_MS + 1)
        expect(storedRecord(store.shared, A)?.record.done).toHaveLength(16)
        const contents = (): unknown[] => (live().globalLore as Entry[]).slice(0, 10).map((entry) => entry.content)
        const beforeUndo = clone(contents())

        service = createService(createOwnerHistoryService, new Map(store.shared))
        await service.whenReady(A)
        expect(done()).toHaveLength(16)
        later()
        ok(service.undo(A))
        expect(contents()).not.toEqual(beforeUndo)
        later()
        ok(service.revertTo(A, done()[4].id))
        expect(contents()).toEqual(Array.from({ length: 10 }, (_, i) => (i < 5 ? `edited text ${i}` : `body ${i}`)))
        expect(sizeOfLast()).toBe(5)
    })
})
