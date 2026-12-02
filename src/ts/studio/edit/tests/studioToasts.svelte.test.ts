// @vitest-environment jsdom
// studioToasts.ts against a real toast host on a fake clock: one Undo toast per delete, its action
// through the history service's marked write path (also after Studio closed), refusals that never read
// as success and remove the action, and the dismissal when the delete is undone another way.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { createToastHost, DEFAULT_TOAST_CONFIG, resetToastHostForTests, toastHost, type ToastClock, type ToastHost, type UndoOutcome, type UndoToastInit } from 'src/ts/toast/toastHost.svelte'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, REPLAY_BUDGET_MS, type OwnerHistoryService, type OwnerView, type StudioRefusal, type StudioResult } from '../../history/ownerHistory.svelte'
import { characterOwnerKey, moduleOwnerKey, SAVE_DEBOUNCE_MS } from '../../history/ownerPhase'
import { createFakeClock, drainMicrotasks } from '../../history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../history/tests/studioStoreDoubles'
import { createStudioToasts, goneFileText, listReasonText, refusalText, refusalTextOf, resetStudioToastsForTests, retireAssetToasts, runDismissingConsumed, withListReason, type StudioToasts } from '../studioToasts'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})
vi.mock('src/lang', async () => {
    const helpers = await import('src/ts/studio/studioFixtures.test-helpers')
    const base = helpers.studioLanguageMock()
    // The two texts that name a row answer with the key and the name.
    const named: Record<string, unknown> = {
        studioAssetFileGone: (name: string) => `studioAssetFileGone(${name})`,
        studioAssetFileUnchecked: (name: string) => `studioAssetFileUnchecked(${name})`,
    }
    return { language: new Proxy(named, { get: (target, key) => (typeof key === 'symbol' ? undefined : key in target ? target[key] : base[key]) }) }
})

interface FakeToastClock extends ToastClock {
    advance(ms: number): void
}

function fakeToastClock(): FakeToastClock {
    let time = 0
    let nextKey = 1
    const timers = new Map<number, { at: number; run: () => void }>()
    return {
        now: () => time,
        after(ms, run) {
            const key = nextKey++
            timers.set(key, { at: time + ms, run })
            return () => {
                timers.delete(key)
            }
        },
        advance(ms) {
            const target = time + ms
            for (;;) {
                let next: [number, { at: number; run: () => void }] | null = null
                for (const entry of timers) {
                    if (entry[1].at <= target && (next === null || entry[1].at < next[1].at)) {
                        next = entry
                    }
                }
                if (next === null) {
                    break
                }
                timers.delete(next[0])
                time = next[1].at
                next[1].run()
            }
            time = target
        },
    }
}

const A = characterOwnerKey('A')
let clock: FakeToastClock
let host: ToastHost

// The delete toast reaches only `restoreDeleted`; the asset toast's `view` and `replay` are covered in assetToast.svelte.test.ts.
const unusedAssetPath = (): never => {
    throw new Error('the delete toast never reads the asset path of the service')
}

function serviceReturning(result: StudioResult): { service: Pick<OwnerHistoryService, 'restoreDeleted' | 'view' | 'replay'>; calls: [string, string][] } {
    const calls: [string, string][] = []
    return {
        calls,
        service: {
            restoreDeleted(owner, deletedId) {
                calls.push([owner, deletedId])
                return result
            },
            view: unusedAssetPath,
            replay: unusedAssetPath,
        },
    }
}

beforeEach(() => {
    clock = fakeToastClock()
    host = createToastHost({ clock })
})

afterEach(() => {
    resetToastHostForTests()
})

describe('T-UI4 the toast half: one Undo toast per delete', () => {
    test('each delete posts its own toast with the Undo label', () => {
        const { service } = serviceReturning({ ok: true })
        const toasts = createStudioToasts({ service: () => service, host })
        toasts.postDeleted(A, 'd1')
        toasts.postDeleted(A, 'd2')
        expect(host.visible.map((toast) => [toast.kind, toast.text, toast.actionLabel])).toEqual([
            ['undo', 'studioToastGreetingDeleted', 'studioToastUndo'],
            ['undo', 'studioToastGreetingDeleted', 'studioToastUndo'],
        ])
    })

    test('dismissing a delete ends only the toast with that action id (M56)', () => {
        const { service } = serviceReturning({ ok: true })
        const toasts = createStudioToasts({ service: () => service, host })
        toasts.postDeleted(A, 'd1')
        toasts.postDeleted(A, 'd2')
        toasts.dismissDeleted('d1')
        expect(host.visible).toHaveLength(1)
        expect(host.visible[0].kind).toBe('undo')
        toasts.dismissDeleted('d2')
        expect(host.visible).toHaveLength(0)
    })

    test('with no host given the toast goes to the app singleton', () => {
        const { service } = serviceReturning({ ok: true })
        const toasts = createStudioToasts({ service: () => service })
        toasts.postDeleted(A, 'd1')
        expect(toastHost.visible.map((toast) => toast.kind)).toEqual(['undo'])
        toasts.dismissDeleted('d1')
        expect(toastHost.visible).toHaveLength(0)
    })
})

describe('T-UI5 the Undo action', () => {
    test('Undo restores through the service with the toast owner and id, once, and reports success', async () => {
        const { service, calls } = serviceReturning({ ok: true })
        const toasts = createStudioToasts({ service: () => service, host })
        const id = toasts.postDeleted(A, 'd1')
        await host.activate(id)
        expect(calls).toEqual([[A, 'd1']])
        expect(host.visible.map((toast) => [toast.kind, toast.text, toast.actionLabel])).toEqual([['success', 'studioToastRestored', undefined]])
    })

    test('a post with its own success text shows that text after Undo, and a post without one keeps the greeting text', async () => {
        const { service } = serviceReturning({ ok: true })
        const toasts = createStudioToasts({ service: () => service, host })
        await host.activate(toasts.postDeleted(A, 'd1', 'lore deleted', 'lore restored'))
        expect(host.visible.map((toast) => [toast.kind, toast.text])).toEqual([['success', 'lore restored']])
        await host.activate(toasts.postDeleted(A, 'd2'))
        expect(host.visible.map((toast) => toast.text)).toContain('studioToastRestored')
    })

    test('a restored greeting on a chat without an id says the default first message shows again', async () => {
        const { service } = serviceReturning({ ok: true, fmNotRestored: true })
        const toasts = createStudioToasts({ service: () => service, host })
        await host.activate(toasts.postDeleted(A, 'd1'))
        expect(host.visible[0].text).toBe('studioToastRestoredFmNotice')
        expect(host.visible[0].kind).toBe('success')
    })

    const reasons: StudioRefusal[] = ['loading', 'not-selected', 'duplicate-id', 'group', 'restricted', 'gone', 'no-unique-chat', 'precondition', 'pairSplit', 'empty', 'unknown']

    test.each(reasons)('a refusal (%s) shows its own text, never success, and removes the action (M36)', async (reason) => {
        const { service } = serviceReturning({ ok: false, reason })
        const toasts = createStudioToasts({ service: () => service, host })
        await host.activate(toasts.postDeleted(A, 'd1'))
        const [toast] = host.visible
        expect(toast.kind).not.toBe('success')
        expect(toast.kind).toBe('info')
        expect(toast.text).toBe(refusalText(reason))
        // `after` is absent, so the toast does not keep offering Undo.
        expect(toast.actionLabel).toBeUndefined()
    })

    test('the refusal texts differ where the user needs to act differently', () => {
        const texts = new Set(reasons.map(refusalText))
        expect(texts.size).toBe(9)
    })

    test('with no service built, Undo reports that history is still loading', async () => {
        const toasts = createStudioToasts({ service: () => null, host })
        await host.activate(toasts.postDeleted(A, 'd1'))
        expect(host.visible[0].text).toBe(refusalText('loading'))
        expect(host.visible[0].kind).toBe('info')
    })

    test('a throwing service takes the host failure path with the failed text, not success', async () => {
        const toasts = createStudioToasts({
            service: () => ({
                restoreDeleted() {
                    throw new Error('boom')
                },
                view: unusedAssetPath,
                replay: unusedAssetPath,
            }),
            host,
        })
        await host.activate(toasts.postDeleted(A, 'd1'))
        expect(host.visible[0].text).toBe('studioToastRestoreFailed')
        expect(host.visible[0].kind).toBe('info')
    })

    test('a throwing service shows the failed text the caller passed (#1197)', async () => {
        const toasts = createStudioToasts({
            service: () => ({
                restoreDeleted() {
                    throw new Error('boom')
                },
                view: unusedAssetPath,
                replay: unusedAssetPath,
            }),
            host,
        })
        await host.activate(toasts.postDeleted(A, 'd1', 'lore deleted', 'lore restored', 'lore failed'))
        expect(host.visible[0].text).toBe('lore failed')
    })
})

describe('suspension', () => {
    test('suspendWhileMounted holds the stack until its owner is destroyed', () => {
        const toasts = createStudioToasts({ service: () => null, host })
        expect(host.suspended).toBe(false)
        const stop = $effect.root(() => {
            toasts.suspendWhileMounted()
        })
        flushSync()
        expect(host.suspended).toBe(true)
        stop()
        flushSync()
        expect(host.suspended).toBe(false)
    })
})

describe('runDismissingConsumed ends the toast of every deleted item an action consumed (M56)', () => {
    function viewOf(ids: readonly string[]): OwnerView {
        return {
            ownerKey: A,
            phase: 'ready',
            banner: null,
            restricted: false,
            editable: true,
            persisted: true,
            done: [],
            undone: [],
            deleted: ids.map((id, index) => ({ id, at: index, index, value: id, sideChat: null })),
            restore: null,
            restoreLines: [],
            restoreNotes: [],
        }
    }

    // A service whose deleted list is what the test last set; an action changes it the way a replay would.
    function listOf(initial: readonly string[]): { service: Pick<OwnerHistoryService, 'view'>; set: (ids: readonly string[]) => void } {
        let ids = initial
        return { service: { view: () => viewOf(ids) }, set: (next) => { ids = next } }
    }

    test('a landed action dismisses exactly the toasts whose item left the deleted list', () => {
        const { service, set } = listOf(['d1', 'd2', 'd3'])
        const toasts = createStudioToasts({ service: () => null, host })
        toasts.postDeleted(A, 'd1')
        toasts.postDeleted(A, 'd2')
        toasts.postDeleted(A, 'd3')
        const result = runDismissingConsumed(service, toasts, A, () => {
            set(['d1', 'd3'])
            return { ok: true }
        })
        expect(result).toEqual({ ok: true })
        expect(host.visible).toHaveLength(2)
        toasts.dismissDeleted('d1')
        toasts.dismissDeleted('d3')
        expect(host.visible).toHaveLength(0)
    })

    test('a refused action dismisses nothing, even if the list changed', () => {
        const { service, set } = listOf(['d1'])
        const toasts = createStudioToasts({ service: () => null, host })
        toasts.postDeleted(A, 'd1')
        const result = runDismissingConsumed(service, toasts, A, () => {
            set([])
            return { ok: false, reason: 'precondition' }
        })
        expect(result).toEqual({ ok: false, reason: 'precondition' })
        expect(host.visible).toHaveLength(1)
    })

    test('an action that consumes nothing dismisses nothing', () => {
        const { service } = listOf(['d1'])
        const toasts = createStudioToasts({ service: () => null, host })
        toasts.postDeleted(A, 'd1')
        runDismissingConsumed(service, toasts, A, () => ({ ok: true }))
        expect(host.visible).toHaveLength(1)
    })
})

describe('T-UI5b the Undo outlives Studio and goes through the marked write path', () => {
    interface LiveCharacter {
        chaId: string
        type: string
        desc: string
        alternateGreetings: string[]
        chats: { id: string; note: string; fmIndex?: number }[]
        chatPage: number
    }

    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

    beforeEach(() => {
        h.marks = 0
        tracker.character.length = 0
        resetCharacterSaveMarksForTest()
        installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
        resetStudioScreenForTests()
        const character: LiveCharacter = {
            chaId: 'A',
            type: 'character',
            desc: 'd0',
            alternateGreetings: ['g0', 'g1', 'g2'],
            chats: [{ id: 'c1', note: '', fmIndex: 2 }],
            chatPage: 0,
        }
        DBState.db.characters = [character] as unknown as typeof DBState.db.characters
        selIdState.selId = 0
        studioScreen.chaId = 'A'
    })

    afterEach(() => {
        resetCharacterSaveMarksForTest()
        resetStudioScreenForTests()
    })

    test('after Studio closed, Undo restores the greeting, marks the character and enqueues a save, with no ack', async () => {
        const historyClock = createFakeClock()
        const store = createMemoryStudioStore()
        const service = createOwnerHistoryService({
            store,
            claim: createClaimDouble(),
            clock: historyClock,
            pageSession: 'p1',
            getVisitId: () => 'v1',
            registerLeaveFlush: () => () => {},
        })
        await service.whenReady(A)
        expect(service.greetingDelete(A, 1).ok).toBe(true)
        const op = service.view(A).done.at(-1)?.ops.find((candidate) => candidate.op === 'listRemove')
        expect(op?.op).toBe('listRemove')
        const deletedId = op?.op === 'listRemove' ? op.deletedId : ''
        const live = DBState.db.characters[0] as unknown as LiveCharacter
        expect(live.alternateGreetings).toEqual(['g0', 'g2'])

        const toasts = createStudioToasts({ service: () => service, host })
        const id = toasts.postDeleted(A, deletedId)
        // Studio closes; the toast and the selection of the character outlive it.
        studioScreen.open = false
        const marksBefore = h.marks
        const savesBefore = store.counts.save
        await host.activate(id)

        expect(live.alternateGreetings).toEqual(['g0', 'g1', 'g2'])
        expect(host.visible[0].kind).toBe('success')
        expect(h.marks).toBeGreaterThan(marksBefore)
        await historyClock.advance(SAVE_DEBOUNCE_MS)
        expect(store.counts.save).toBeGreaterThan(savesBefore)
    })

    test('restoring the item from History ends its toast, over the real service', async () => {
        const service = createOwnerHistoryService({
            store: createMemoryStudioStore(),
            claim: createClaimDouble(),
            clock: createFakeClock(),
            pageSession: 'p1',
            getVisitId: () => 'v1',
            registerLeaveFlush: () => () => {},
        })
        await service.whenReady(A)
        expect(service.greetingDelete(A, 1).ok).toBe(true)
        const op = service.view(A).done.at(-1)?.ops.find((candidate) => candidate.op === 'listRemove')
        const deletedId = op?.op === 'listRemove' && op.deletedId !== null ? op.deletedId : ''
        expect(deletedId).not.toBe('')
        const toasts = createStudioToasts({ service: () => service, host })
        toasts.postDeleted(A, deletedId)
        expect(host.visible).toHaveLength(1)
        const result = runDismissingConsumed(service, toasts, A, () => service.restoreDeleted(A, deletedId))
        expect(result.ok).toBe(true)
        expect((DBState.db.characters[0] as unknown as LiveCharacter).alternateGreetings).toEqual(['g0', 'g1', 'g2'])
        expect(host.visible).toHaveLength(0)
    })

    test('Undo after the selection moved refuses and writes nothing', async () => {
        const historyClock = createFakeClock()
        const service = createOwnerHistoryService({
            store: createMemoryStudioStore(),
            claim: createClaimDouble(),
            clock: historyClock,
            pageSession: 'p1',
            getVisitId: () => 'v1',
            registerLeaveFlush: () => () => {},
        })
        await service.whenReady(A)
        expect(service.greetingDelete(A, 1).ok).toBe(true)
        const op = service.view(A).done.at(-1)?.ops.find((candidate) => candidate.op === 'listRemove')
        const deletedId = op?.op === 'listRemove' ? op.deletedId : ''
        const toasts = createStudioToasts({ service: () => service, host })
        const id = toasts.postDeleted(A, deletedId)
        studioScreen.chaId = 'B'
        const marksBefore = h.marks
        await host.activate(id)
        const live = DBState.db.characters[0] as unknown as LiveCharacter
        expect(live.alternateGreetings).toEqual(['g0', 'g2'])
        expect(h.marks).toBe(marksBefore)
        expect(host.visible[0].kind).toBe('info')
        expect(host.visible[0].text).toBe(refusalText('not-selected'))
    })
})

describe('the asset Undo toast runs through the replay queue', () => {
    interface LiveCharacter {
        chaId: string
        desc: string
        alternateGreetings: string[]
        chats: { id: string; note: string; fmIndex?: number }[]
        chatPage: number
        additionalAssets: string[][]
        emotionImages: string[][]
    }

    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    const never = new Promise<void>(() => {})

    // The file reader the service is given: a path is present unless listed; each question first waits for the next entry
    // of `waits`, so a test can hold an answer back or never give it.
    interface Files {
        gone: Set<string>
        failing: Set<string>
        waits: (Promise<void> | null)[]
    }

    interface Fixture {
        service: OwnerHistoryService
        toasts: StudioToasts
        files: Files
        historyClock: ReturnType<typeof createFakeClock>
        // The spec of the toast the last `postAssetAction` posted, so its action can be run and its outcome read.
        run: () => Promise<UndoOutcome>
    }

    const live = (): LiveCharacter => DBState.db.characters[0] as unknown as LiveCharacter

    async function setup(): Promise<Fixture> {
        const files: Files = { gone: new Set(), failing: new Set(), waits: [] }
        const historyClock = createFakeClock()
        let spec: UndoToastInit | null = null
        const capturing: ToastHost = {
            ...host,
            postUndo(next) {
                spec = next
                return host.postUndo(next)
            },
        }
        const service = createOwnerHistoryService({
            store: createMemoryStudioStore(),
            claim: createClaimDouble(),
            clock: historyClock,
            pageSession: 'p1',
            getVisitId: () => 'v1',
            registerLeaveFlush: () => () => {},
            onLanded: retireAssetToasts,
            openAssetFileReader: async () => ({
                concurrency: 1,
                stateOf: async (path) => {
                    const wait = files.waits.shift()
                    if (wait) {
                        await wait
                    }
                    if (files.failing.has(path)) {
                        throw new Error('read failed')
                    }
                    return files.gone.has(path) ? 'gone' : 'present'
                },
            }),
        })
        await service.whenReady(A)
        const toasts = createStudioToasts({ service: () => service, host: capturing })
        return {
            service,
            toasts,
            files,
            historyClock,
            run: () => {
                if (spec === null) {
                    throw new Error('no toast was posted')
                }
                return Promise.resolve(spec.action.run())
            },
        }
    }

    beforeEach(() => {
        h.marks = 0
        tracker.character.length = 0
        resetCharacterSaveMarksForTest()
        installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
        resetStudioScreenForTests()
        resetStudioToastsForTests()
        DBState.db.characters = [
            {
                chaId: 'A',
                type: 'character',
                desc: 'd0',
                alternateGreetings: ['g0'],
                chats: [{ id: 'c1', note: '', fmIndex: 0 }],
                chatPage: 0,
                additionalAssets: [['smile', 'assets/smile.png', 'png'], ['grin', 'assets/grin.png', 'png']],
                emotionImages: [],
            },
        ] as unknown as typeof DBState.db.characters
        selIdState.selId = 0
        studioScreen.chaId = 'A'
    })

    afterEach(() => {
        resetCharacterSaveMarksForTest()
        resetStudioScreenForTests()
        resetStudioToastsForTests()
    })

    // Deletes the `grin` row and posts the toast the setter's caller posts for the landed step.
    function deleteGrinWithToast(fixture: Fixture): string {
        const result = fixture.service.assetDelete(A, 'additionalAssets', [1])
        if (result.ok === false || result.stepId === undefined) {
            throw new Error('the delete did not land')
        }
        fixture.toasts.postAssetAction(A, result.stepId, 'Deleted grin')
        return result.stepId
    }

    test('an instance ends the toast another instance posted when a step lands on the owner', () => {
        const first = createStudioToasts({ service: () => null, host })
        const second = createStudioToasts({ service: () => null, host })
        first.postAssetAction(A, 's1', 'Deleted grin')
        expect(host.visible).toHaveLength(1)
        second.retireAssetToasts(A, 's2')
        expect(host.visible).toHaveLength(0)
    })

    test('the toast of an owner whose step is still on top stays, and so does another owner\'s', () => {
        const toasts = createStudioToasts({ service: () => null, host })
        toasts.postAssetAction(A, 's1', 'Deleted grin')
        retireAssetToasts(characterOwnerKey('B'), null)
        retireAssetToasts(A, 's1')
        expect(host.visible).toHaveLength(1)
        retireAssetToasts(A, null)
        expect(host.visible).toHaveLength(0)
    })

    test('Undo with its file present puts the row back and the toast shows Undone', async () => {
        const fixture = await setup()
        deleteGrinWithToast(fixture)
        expect(await fixture.run()).toEqual({ ok: true, text: 'studioAssetUndone' })
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['smile', 'grin'])
    })

    test('Undo with its file gone names the row, puts nothing back and drops the step', async () => {
        const fixture = await setup()
        deleteGrinWithToast(fixture)
        fixture.files.gone.add('assets/grin.png')
        expect(await fixture.run()).toEqual({ ok: true, text: 'studioAssetFileGone(grin)' })
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['smile'])
        expect(fixture.service.view(A).done).toHaveLength(0)
    })

    // B-T14 (toast site): a removed main photo whose file is gone says the portrait sentence, with no row name and no path.
    test('Undo of a removed main photo whose file is gone says the portrait file is gone, leaves the portrait as it is and drops the step', async () => {
        const main = 'assets/' + 'm'.repeat(64) + '.png'
        Object.assign(DBState.db.characters[0], { image: main, ccAssets: [] })
        const fixture = await setup()
        const result = fixture.service.portraitRemove(A, 'main')
        if (result.ok === false || result.stepId === undefined) {
            throw new Error('the removal did not land')
        }
        fixture.toasts.postAssetAction(A, result.stepId, 'Removed the photo')
        fixture.files.gone.add(main)
        expect(await fixture.run()).toEqual({ ok: true, text: 'studioPortraitFileGone' })
        expect((DBState.db.characters[0] as unknown as { image: string }).image).toBe('')
        expect(fixture.service.view(A).done).toHaveLength(0)
    })

    test('Undo with a file that could not be checked says so, names the row and changes nothing', async () => {
        const fixture = await setup()
        deleteGrinWithToast(fixture)
        fixture.files.failing.add('assets/grin.png')
        const marks = h.marks
        expect(await fixture.run()).toEqual({ ok: false, text: 'studioAssetFileUnchecked(grin)' })
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['smile'])
        expect(fixture.service.view(A).done).toHaveLength(1)
        expect(h.marks).toBe(marks)
    })

    test('a step that lands while the files are asked closes the toast with the history-panel text and applies nothing', async () => {
        const fixture = await setup()
        deleteGrinWithToast(fixture)
        let release!: () => void
        fixture.files.waits.push(new Promise<void>((done) => { release = done }))
        const outcome = fixture.run()
        await fixture.historyClock.advance(0)
        expect(fixture.service.editField(A, 'desc', 'typed').ok).toBe(true)
        release()
        expect(await outcome).toEqual({ ok: false, text: 'studioAssetToastUseHistory', after: 'close' })
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['smile'])
        expect(live().desc).toBe('typed')
    })

    test('answers that come after the deadline leave the refusal as the outcome and land nothing', async () => {
        const fixture = await setup()
        deleteGrinWithToast(fixture)
        let release!: () => void
        fixture.files.waits.push(new Promise<void>((done) => { release = done }))
        let outcome: UndoOutcome | null = null
        void fixture.run().then((value) => { outcome = value })
        await drainMicrotasks()
        await fixture.historyClock.advance(REPLAY_BUDGET_MS)
        expect(outcome).toEqual({ ok: false, text: 'studioAssetFileUnchecked(grin)' })
        release()
        await fixture.historyClock.advance(0)
        expect(live().additionalAssets.map((row) => row[0])).toEqual(['smile'])
        expect(fixture.service.view(A).done).toHaveLength(1)
    })

    test('an Undo queued behind a replay whose reader hangs settles with its own refusal before the host gives up', async () => {
        const fixture = await setup()
        const id = (deleteGrinWithToast(fixture), host.visible[0].id)
        fixture.files.waits.push(never, never)
        const keyboard = fixture.service.replay(A, { kind: 'undo' })
        const activated = host.activate(id)
        await drainMicrotasks()
        // The host's clock is at the budget when the replay gives up, still short of the host's own timeout.
        clock.advance(REPLAY_BUDGET_MS)
        await fixture.historyClock.advance(REPLAY_BUDGET_MS)
        await activated
        expect(await keyboard).toEqual({ ok: false, reason: 'asset-file-unchecked', name: 'grin' })
        expect(host.visible).toHaveLength(1)
        expect(host.visible[0].text).toBe('studioAssetFileUnchecked(grin)')
    })

    test('the replay budget leaves the host margin of its own Undo timeout', () => {
        expect(REPLAY_BUDGET_MS).toBeLessThanOrEqual(DEFAULT_TOAST_CONFIG.undoRunTimeoutMs - 2000)
    })
})

describe('T-RT refusalTextOf names a module only for a module owner', () => {
    const moduleReasons: [StudioRefusal, string][] = [
        ['not-selected', 'studioRefusalModuleNotSelected'],
        ['gone', 'studioRefusalModuleGone'],
    ]

    test.each(moduleReasons)('a module owner reads %s as %s', (reason, key) => {
        expect(refusalTextOf({ reason }, moduleOwnerKey('M1'))).toBe(key)
    })

    test('every other reason keeps its own text for a module owner', () => {
        for (const reason of ['loading', 'precondition', 'duplicate-id', 'restricted', 'empty', 'asset-no-undo'] as const) {
            expect(refusalTextOf({ reason }, moduleOwnerKey('M1'))).toBe(refusalText(reason))
        }
        expect(refusalTextOf({ reason: 'asset-file-unchecked', name: 'grin' }, moduleOwnerKey('M1'))).toBe('studioAssetFileUnchecked(grin)')
    })

    test('a character owner or no owner keeps the character and asset wording for the same reasons', () => {
        for (const [reason] of moduleReasons) {
            expect(refusalTextOf({ reason }, characterOwnerKey('A'))).toBe(refusalText(reason))
            expect(refusalTextOf({ reason })).toBe(refusalText(reason))
        }
        expect(refusalText('not-selected')).toBe('studioRefusalNotSelected')
        expect(refusalText('gone')).toBe('studioRefusalGone')
    })
})

describe('goneFileText: the one line a gone file is said in, for every place that says it', () => {
    test('a row names itself, by the replayed name first and its path otherwise', () => {
        expect(goneFileText({ goneRows: ['assets/a.png'], goneName: 'grin' })).toBe('studioAssetFileGone(grin)')
        expect(goneFileText({ goneRows: ['assets/a.png'] })).toBe('studioAssetFileGone(assets/a.png)')
    })

    test('a portrait file says its own sentence, which names neither a row nor a path', () => {
        expect(goneFileText({ goneRows: ['assets/a.png'], goneName: 'assets/a.png', goneKind: 'portrait' })).toBe('studioPortraitFileGone')
    })

    test('nothing gone says nothing', () => {
        expect(goneFileText({})).toBeNull()
        expect(goneFileText({ goneRows: [] })).toBeNull()
        expect(goneFileText({ goneKind: 'portrait' })).toBeNull()
    })
})

describe('U-6a: the one riskyConfirm code reads per kind through the paths it names', () => {
    test('a refusal naming the module path reads as the module text, wherever no owner is passed', () => {
        expect(refusalTextOf({ reason: 'riskyConfirm', paths: ['moduleLowLevelAccess'] })).toBe('studioRefusalConfirmLowLevel')
        expect(refusalTextOf({ reason: 'riskyConfirm', paths: ['moduleLowLevelAccess'] }, moduleOwnerKey('M1'))).toBe('studioRefusalConfirmLowLevel')
    })

    test('a character path, no paths and the bare reason read as the generic text', () => {
        expect(refusalTextOf({ reason: 'riskyConfirm', paths: ['utilityBot'] })).toBe('studioRefusalRiskyConfirm')
        expect(refusalTextOf({ reason: 'riskyConfirm' })).toBe('studioRefusalRiskyConfirm')
        expect(refusalText('riskyConfirm')).toBe('studioRefusalRiskyConfirm')
    })

    test('paths change no other reason\'s text', () => {
        expect(refusalTextOf({ reason: 'precondition', paths: ['moduleLowLevelAccess'] })).toBe('studioRefusalPrecondition')
    })
})

describe('the list reason joins a precondition refusal only', () => {
    test('the reason sentences follow the outcome sentence, joined with a space', () => {
        expect(listReasonText('neither')).toBe('studioHistoryListChangedElsewhere')
        expect(listReasonText('other')).toBe('studioHistoryListSaveUnfinished')
        expect(listReasonText(undefined)).toBeNull()
        expect(withListReason('note', 'neither')).toBe('note studioHistoryListChangedElsewhere')
        expect(withListReason('note', 'other')).toBe('note studioHistoryListSaveUnfinished')
        expect(withListReason('note')).toBe('note')
    })

    test('a precondition refusal carries the reason, any other refusal ignores it', () => {
        expect(refusalTextOf({ reason: 'precondition', listReason: 'other' })).toBe('studioRefusalPrecondition studioHistoryListSaveUnfinished')
        expect(refusalTextOf({ reason: 'precondition', listReason: 'neither' })).toBe('studioRefusalPrecondition studioHistoryListChangedElsewhere')
        expect(refusalTextOf({ reason: 'precondition' })).toBe('studioRefusalPrecondition')
        expect(refusalTextOf({ reason: 'pairSplit', listReason: 'neither' })).toBe(refusalText('pairSplit'))
    })
})
