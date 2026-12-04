/**
 * The flow of "Update from file" (`runCardUpdate`) with the card reader and the `cardUpdate.ts` engine replaced by
 * recorders, on the real `runImportBatch`, the real task host (`alertTask.svelte.ts`) and the real
 * `CardUpdateSheet.svelte`. This file pins what the flow does between the reader and the engine: which outcomes open the
 * sheet, which never do, what the read card shows, the toast and the one text per refusal. The engine itself is covered by
 * `cardUpdate*.test.ts`; the flow on real cards and a rune database is `cardUpdateFlow.svelte.test.ts`.
 *
 * Labels: (RR) a regression reproducer against the named mutant of `cardUpdateFlow.ts` (the file is new, so no earlier
 * build exists to run it against; each RR was broken by a scratch mutant and failed, see the stage report); (CG) a
 * compatibility guard.
 *
 * MOCKED: the reader (`importCharacterFile`), the engine, the alert module, `getCharImage` and the toast post
 * (`postUndoToast`, recorded). A mocked reader proves the flow's reaction to each outcome, not what a real file yields.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    const alert: { v: { type: string, msg: string }, subs: Set<(v: { type: string, msg: string }) => void> } = { v: { type: 'none', msg: '' }, subs: new Set() }
    return {
        alert,
        alertStore: {
            set: (v: { type: string, msg: string }) => { alert.v = v; for (const run of [...alert.subs]) run(v) },
            subscribe: (run: (v: { type: string, msg: string }) => void) => { alert.subs.add(run); run(alert.v); return () => { alert.subs.delete(run) } },
        },
        alertNormal: vi.fn(),
        read: vi.fn(),
        shape: vi.fn(),
        resolve: vi.fn(),
        summarize: vi.fn(),
        apply: vi.fn(),
        restore: vi.fn(),
        postUndoToast: vi.fn(),
        titlesAtRun: [] as string[],
    }
})

vi.mock('./alert', () => ({
    alertError: (msg: string) => h.alertStore.set({ type: 'error', msg: String(msg) }),
    alertClear: () => h.alertStore.set({ type: 'none', msg: '' }),
    alertWait: (msg: string) => h.alertStore.set({ type: 'wait', msg }),
    alertNormal: (msg: string) => { h.alertNormal(msg); h.alertStore.set({ type: 'normal', msg }) },
}))
vi.mock('./stores.svelte', () => ({ alertStore: h.alertStore }))
vi.mock('./characterCards', () => ({ importCharacterFile: h.read }))
vi.mock('./cardUpdate', () => ({
    shapeIncoming: h.shape, resolveLiveTarget: h.resolve, summarizeUpdate: h.summarize, applyCardUpdate: h.apply, restorePrevious: h.restore,
}))
vi.mock('./toast/toastHost.svelte', () => ({ postUndoToast: h.postUndoToast }))
vi.mock('src/ts/characters', () => ({ getCharImage: vi.fn(async () => null) }))

import { language } from 'src/lang'
import { answerTask, requestTaskCancel, resetTaskHostForTests, setTaskClockForTests, taskHostView, taskResultShowing } from './alertTask.svelte'
import { cardUpdateRefusalText, runCardUpdate } from './cardUpdateFlow'
import type { CardCarriage, CardUpdateSummary, CardUpdateResult, CardUpdateSectionId } from './cardUpdate'
import type { character } from './storage/database.svelte'
import type { TaskClock } from '../lib/Nexus/pattern/taskProgress'
import type { UndoToastInit } from './toast/toastHost.svelte'

const V2: CardCarriage = { format: 'v2', risuExt: true, v3Assets: false, module: false, genData: false }
const OLD: CardCarriage = { format: 'old', risuExt: false, v3Assets: false, module: false, genData: false }

const incomingCard = (over: Partial<character> = {}): character => ({ name: 'Ann', image: '', chaId: 'incoming', ...over }) as unknown as character
const liveCard = (): character => ({ name: 'Ann', image: '', chaId: 'live' }) as unknown as character
const SHAPE = { name: 'Ann' }

function summaryOf(over: Partial<CardUpdateSummary> = {}): CardUpdateSummary {
    const ids: CardUpdateSectionId[] = ['name', 'core', 'prompts', 'greetings', 'examples', 'creator', 'lore', 'regex', 'triggers', 'look', 'advanced']
    return {
        sections: ids.map((id) => ({ id, flag: false, offered: true, changed: id === 'name', entryCount: id === 'name' ? 1 : 0, removeCount: 0 })),
        anyChange: true, nameMismatch: false, versionOld: null, versionNew: null, greetingsChanged: false, imageNew: false,
        ...over,
    }
}

let live: character
const file = () => new File([new Uint8Array([1, 2, 3])], 'ann.png')
const sheet = (): HTMLElement | null => document.querySelector('[data-part="card-update-sheet"]')
const press = (name: string): void => { (document.querySelector(`[data-part="${name}"]`) as HTMLButtonElement).click() }
const sleep = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Seen = { headlines: string[], titles: string[] }

/** Drives the real task card while `runCardUpdate` runs: results and failures are answered, what they said is recorded. */
async function drive(done: Promise<void>, stopAtSheet = false): Promise<Seen> {
    const seen: Seen = { headlines: [], titles: [] }
    let ended = false
    void done.then(() => { ended = true })
    for (let i = 0; i < 400 && !ended && !(stopAtSheet && sheet()); i++) {
        const view = taskHostView()
        if (view) {
            seen.titles.push(view.title)
        }
        if (taskResultShowing()) {
            seen.headlines.push(view?.result?.headline ?? view?.failure?.headline ?? '')
            answerTask({ kind: 'ok' })
        }
        await sleep()
    }
    return seen
}

beforeEach(() => {
    h.alert.v = { type: 'none', msg: '' }
    for (const mock of [h.alertNormal, h.read, h.shape, h.resolve, h.summarize, h.apply, h.restore, h.postUndoToast]) {
        mock.mockReset()
    }
    h.titlesAtRun.length = 0
    live = liveCard()
    h.read.mockImplementation(async () => {
        h.titlesAtRun.push(taskHostView()?.title ?? '')
        return { kind: 'imported', index: null, character: incomingCard(), carriage: V2 }
    })
    h.shape.mockReturnValue(SHAPE)
    h.resolve.mockImplementation(() => ({ ok: true, index: 0, live }))
    h.summarize.mockImplementation(() => summaryOf())
    h.apply.mockImplementation((_ref, _chaId, _shape, _carriage, sections: CardUpdateSectionId[]) => ({
        ok: true, result: { ref: live, chaId: 'live', snapshotRef: liveCard(), snapshotChaId: 's', trashedAt: 1, entries: [], name: 'Ann', sectionCount: sections.length } as unknown as CardUpdateResult,
    }))
    h.restore.mockReturnValue({ ok: true })
    let now = 0
    const clock: TaskClock = { now: () => (now += 1000), setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>, clearTimeout: () => {}, hidden: () => false }
    setTaskClockForTests(clock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    document.body.innerHTML = ''
    resetTaskHostForTests()
    vi.restoreAllMocks()
})

describe('no sheet and nothing applied', () => {
    // T24. RR vs M32 (the sheet opens after a refusal) and M46 (it opens after Cancel).
    test('(RR M32) a reader refusal and a reader failure open no sheet, apply nothing and show the reader\'s own message', async () => {
        for (const outcome of [{ kind: 'refused', reason: 'not a card' }, { kind: 'failed', error: new Error('boom') }]) {
            h.read.mockImplementation(async () => outcome)
            const done = runCardUpdate(live, file())
            const seen = await drive(done, true)
            await done
            expect(sheet()).toBeNull()
            expect(seen.headlines).toHaveLength(1)
            expect(h.shape).not.toHaveBeenCalled()
            expect(h.summarize).not.toHaveBeenCalled()
            expect(h.apply).not.toHaveBeenCalled()
            expect(h.postUndoToast).not.toHaveBeenCalled()
        }
    })

    test('(RR M32) a reader that says imported without a character is a refusal, not an update', async () => {
        h.read.mockImplementation(async () => ({ kind: 'imported', index: null }))
        const done = runCardUpdate(live, file())
        const seen = await drive(done, true)
        await done
        expect(sheet()).toBeNull()
        expect(seen.headlines).toHaveLength(1)
        expect(h.apply).not.toHaveBeenCalled()
    })

    test('(RR M32) a declined read (the low-level prompt answered No) closes silently: no sheet, no result card, no apply', async () => {
        h.read.mockImplementation(async () => ({ kind: 'declined' }))
        const done = runCardUpdate(live, file())
        const seen = await drive(done, true)
        await done
        expect(sheet()).toBeNull()
        expect(seen.headlines).toEqual([])
        expect(taskHostView()).toBeNull()
        expect(h.shape).not.toHaveBeenCalled()
        expect(h.apply).not.toHaveBeenCalled()
        expect(h.alertNormal).not.toHaveBeenCalled()
    })

    test('(RR M46) a Cancel pressed on the reading card opens no sheet even though the reader had a card', async () => {
        h.read.mockImplementation(async () => {
            requestTaskCancel()
            return { kind: 'imported', index: null, character: incomingCard(), carriage: V2 }
        })
        const done = runCardUpdate(live, file())
        await drive(done, true)
        await done
        expect(sheet()).toBeNull()
        expect(h.shape).not.toHaveBeenCalled()
        expect(h.apply).not.toHaveBeenCalled()
    })

    test('(RR M32) a card that cannot be shaped says it is unreadable, once, and opens no sheet', async () => {
        h.shape.mockReturnValue('unreadable')
        const done = runCardUpdate(live, file())
        await drive(done, true)
        await done
        expect(sheet()).toBeNull()
        expect(h.alertNormal).toHaveBeenCalledTimes(1)
        expect(h.alertNormal).toHaveBeenCalledWith(language.cardUpdate.refusal.unreadable)
        expect(h.apply).not.toHaveBeenCalled()
    })

    test('(RR M32) a summary that throws says unreadable and opens no sheet', async () => {
        h.summarize.mockImplementation(() => { throw new Error('bigint') })
        const done = runCardUpdate(live, file())
        await drive(done, true)
        await done
        expect(sheet()).toBeNull()
        expect(h.alertNormal).toHaveBeenCalledWith(language.cardUpdate.refusal.unreadable)
        expect(h.apply).not.toHaveBeenCalled()
    })

    test('(RR M32) each target refusal found after the read opens no sheet and says its own text', async () => {
        for (const reason of ['gone', 'stub', 'group', 'trashed', 'work', 'groupWork', 'restore'] as const) {
            h.alertNormal.mockClear()
            h.resolve.mockImplementation(() => ({ ok: false, reason }))
            const done = runCardUpdate(live, file())
            await drive(done, true)
            await done
            expect(sheet()).toBeNull()
            expect(h.alertNormal).toHaveBeenCalledTimes(1)
            expect(h.alertNormal).toHaveBeenCalledWith(language.cardUpdate.refusal[reason])
            expect(h.summarize).not.toHaveBeenCalled()
            expect(h.apply).not.toHaveBeenCalled()
        }
    })

    test('(RR M46) Cancel on the sheet applies nothing and posts no toast', async () => {
        const done = runCardUpdate(live, file())
        await drive(done, true)
        expect(sheet()).not.toBeNull()
        press('card-update-cancel')
        await done
        expect(sheet()).toBeNull()
        expect(h.apply).not.toHaveBeenCalled()
        expect(h.postUndoToast).not.toHaveBeenCalled()
    })
})

describe('the read card', () => {
    // T24b. RR vs M44 (the read returns `imported`): a one-item batch with an `imported` outcome ends on a result card whose
    // headline is the import's "Imported 1 item", which is wrong for an update that has not been applied.
    test('(RR M44) the reading card has the update\'s own title, ends with no result card and never says "Imported"', async () => {
        const done = runCardUpdate(live, file())
        const seen = await drive(done, true)
        expect(h.titlesAtRun).toEqual([language.cardUpdate.taskTitle])
        expect(seen.headlines).toEqual([])
        expect(taskHostView()).toBeNull()
        expect(sheet()).not.toBeNull()
        press('card-update-cancel')
        await done
        expect(seen.headlines.join('|')).not.toContain(language.importTaskImported(1))
        expect(language.cardUpdate.taskTitle).not.toBe('')
    })

    test('(CG) the reader is asked for the character back, not for an import, and gets the picked file', async () => {
        const picked = file()
        const done = runCardUpdate(live, picked)
        await drive(done, true)
        press('card-update-cancel')
        await done
        expect(h.read).toHaveBeenCalledTimes(1)
        const [request] = h.read.mock.calls[0]
        expect(request).toMatchObject({ name: 'ann.png', data: picked, returnCharacter: true })
    })
})

describe('the sheet gets plain data computed once', () => {
    test('(RR) the summary is computed once from the live card and the incoming shape, and the sheet shows the read card', async () => {
        h.read.mockImplementation(async () => ({ kind: 'imported', index: null, character: incomingCard({ name: 'Bob', postHistoryInstructions: 'phi' }), carriage: OLD }))
        live.name = 'Ann'
        const done = runCardUpdate(live, file())
        await drive(done, true)
        expect(h.summarize).toHaveBeenCalledTimes(1)
        expect(h.summarize.mock.calls[0][0]).toBe(live)
        expect(h.summarize.mock.calls[0][1]).toBe(SHAPE)
        expect(h.summarize.mock.calls[0][2]).toEqual(OLD)
        expect(document.querySelector('[data-part="card-update-name-old"]')!.textContent).toBe('Ann')
        expect(document.querySelector('[data-part="card-update-name-new"]')!.textContent).toBe('Bob')
        expect(document.querySelector('[data-part="card-update-posthistory-note"]')).not.toBeNull()
        press('card-update-cancel')
        await done
    })

    test('(RR) an old-format card without post-history text shows no post-history note', async () => {
        h.read.mockImplementation(async () => ({ kind: 'imported', index: null, character: incomingCard({ postHistoryInstructions: '' }), carriage: OLD }))
        const done = runCardUpdate(live, file())
        await drive(done, true)
        expect(document.querySelector('[data-part="card-update-posthistory-note"]')).toBeNull()
        press('card-update-cancel')
        await done
    })
})

describe('Update and the toast', () => {
    // T25. RR vs M33 (the toast lacks the name or the section count, or a Restore code lacks its text).
    async function updateWith(sections: number): Promise<UndoToastInit> {
        h.summarize.mockImplementation(() => {
            const summary = summaryOf()
            summary.sections.forEach((section, i) => { section.changed = i < sections })
            return summary
        })
        const done = runCardUpdate(live, file())
        await drive(done, true)
        press('card-update-apply')
        await done
        expect(h.postUndoToast).toHaveBeenCalledTimes(1)
        return h.postUndoToast.mock.calls[0][0] as UndoToastInit
    }

    test('(RR M33) Update applies the ticked sections to the very slot the menu held and posts one toast naming the character, the section count and Trash', async () => {
        const toast = await updateWith(3)
        expect(h.apply).toHaveBeenCalledTimes(1)
        const [ref, chaId, shape, carriage, sections] = h.apply.mock.calls[0]
        expect(ref).toBe(live)
        expect(chaId).toBe('live')
        expect(shape).toBe(SHAPE)
        expect(carriage).toEqual(V2)
        expect(sections).toEqual(['name', 'core', 'prompts'])
        expect(toast.text).toBe(language.cardUpdate.updated('Ann', 3))
        expect(toast.text).toContain('Ann')
        expect(toast.text).toContain('3')
        expect(toast.text).toContain('Trash')
        expect(toast.actionLabel).toBe(language.uiCommon.undo)
        expect(toast.action.failedText).toBe(language.cardUpdate.undoFailed)
        expect(toast.action.id).toBe('card-update:live:1')
    })

    test('(RR M33) one section is said in the singular, many in the plural', async () => {
        const one = await updateWith(1)
        expect(one.text).toBe(language.cardUpdate.updated('Ann', 1))
        expect(language.cardUpdate.updated('Ann', 1)).toContain('1 section.')
        expect(language.cardUpdate.updated('Ann', 2)).toContain('2 sections.')
    })

    test('(RR M33) Undo runs Restore on the applied result and says it was undone', async () => {
        const toast = await updateWith(1)
        const outcome = await toast.action.run()
        expect(h.restore).toHaveBeenCalledTimes(1)
        expect(h.restore.mock.calls[0][0]).toBe(h.apply.mock.results[0].value.result)
        expect(outcome).toEqual({ ok: true, text: language.cardUpdate.restored })
    })

    test('(RR M33) every Restore refusal code has its own non-empty text, and Undo shows it as a failure', async () => {
        const toast = await updateWith(1)
        const codes = ['editedSince', 'snapshotGone', 'gone', 'stub', 'group', 'trashed', 'work', 'groupWork', 'restore', 'unreadable'] as const
        const texts: string[] = []
        for (const reason of codes) {
            h.restore.mockReturnValue({ ok: false, reason })
            const outcome = await toast.action.run()
            expect(outcome.ok).toBe(false)
            expect(outcome.text).toBe(language.cardUpdate.undoRefusal[reason])
            expect(outcome.text).toBeTruthy()
            texts.push(outcome.text)
        }
        expect(new Set(texts).size).toBe(codes.length)
        expect(Object.keys(language.cardUpdate.undoRefusal).sort()).toEqual([...codes].sort())
    })

    test('(RR M33) every apply refusal code has its own text that says nothing was updated, and the flow shows it with no toast', async () => {
        const codes = ['gone', 'stub', 'group', 'trashed', 'work', 'groupWork', 'restore', 'nothingSelected', 'noChange', 'unreadable'] as const
        const texts: string[] = []
        for (const reason of codes) {
            h.alertNormal.mockClear()
            h.apply.mockImplementation(() => ({ ok: false, reason }))
            const done = runCardUpdate(live, file())
            await drive(done, true)
            press('card-update-apply')
            await done
            expect(h.alertNormal).toHaveBeenCalledTimes(1)
            expect(h.alertNormal).toHaveBeenCalledWith(cardUpdateRefusalText(reason))
            expect(cardUpdateRefusalText(reason)).toContain('Nothing was updated')
            texts.push(cardUpdateRefusalText(reason))
        }
        expect(new Set(texts).size).toBe(codes.length)
        expect(h.postUndoToast).not.toHaveBeenCalled()
        expect(Object.keys(language.cardUpdate.refusal).sort()).toEqual([...codes].sort())
    })
})
