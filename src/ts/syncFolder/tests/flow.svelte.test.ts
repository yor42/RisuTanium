/**
 * The flow of one press of Sync (#410 S7): a fake host presses the buttons of `hostState`. The card, the cover and the
 * background use the real `alertTask`. The run is either scripted, to hold it at each phase, or the real `syncOnPage` over
 * the recording folder (the scenes of `syncScenes.ts`). Synthetic data only. Guards: nothing here exists without the flow;
 * each is falsified by the scratch mutant named beside it.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import { clearLandedPageForTests, markLandedPage, pageHoldsLandedPull } from '../../drive/sync/pullCommit'
import { syncOnPage } from '../../drive/sync/pageDeps'
import type { PageSyncOwn } from '../../drive/sync/pageDeps'
import type { SyncAsk } from '../../drive/sync/syncAsk'
import type { PullDeps } from '../../drive/sync/syncPull'
import { SyncNativeError, type SyncNative, type SyncSessionNative } from '../../drive/sync/syncNative'
import { syncCheck } from '../../drive/sync/syncCheck'
import { rewrap } from '../../drive/sync/syncKeys'
import type { SyncResult, SyncRunInput } from '../../drive/sync/syncRun'
import {
    askOfResult, cheapKdf, folderSnapshot, PUSH_PASSWORD, type RunWorld,
} from '../../drive/sync/tests/syncNativeFake'
import { emptyJoinWithStore, MORE_SCENES, SCENES } from '../../drive/sync/tests/syncScenes'
import {
    alertTask, backgroundTask, backgroundTaskCount, requestTaskCancel, resetTaskHostForTests, setTaskClockForTests,
    setTaskToastPresenter, taskHostView, taskShown,
} from '../../alertTask.svelte'
import type { TaskView } from '../../../lib/Nexus/pattern/taskProgress'
import { createSyncFlow, runLine, type FlowPorts } from '../flow.svelte'
import { answerScreen, hostState, resetHostStateForTests, type HostScreen, type ScreenAnswer } from '../hostState.svelte'

vi.setConfig({ testTimeout: 60_000 })

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: async () => { throw new Error('no Node server in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const PASSWORD = 'correct horse'
const DEVICE = 'Laptop of the test'

type Kind = HostScreen['kind']

/** The next screen of `kind` that is not one of those already seen. */
async function screen<K extends Kind>(kind: K, after = 0): Promise<Extract<HostScreen, { kind: K }>> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind).toBe(kind)
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 30_000, interval: 5 })
    return hostState.screen as Extract<HostScreen, { kind: K }>
}

const press = (held: { readonly id: number }, answer: ScreenAnswer): void => answerScreen(held.id, answer)

type Script = (input: SyncRunInput) => Promise<SyncResult>

interface Rig {
    readonly ports: FlowPorts
    readonly passwords: Uint8Array[]
    readonly prompts: string[]
    readonly restarts: number[]
    typed: (string | null)[]
}

interface RigOptions {
    readonly script?: Script[]
    readonly world?: RunWorld
    readonly landed?: () => boolean
    readonly typed?: (string | null)[]
}

const unused = {} as unknown

/** The ports over a scripted run, or over a world of the recording folder. */
function rig(options: RigOptions = {}): Rig {
    const passwords: Uint8Array[] = []
    const prompts: string[] = []
    const restarts: number[] = []
    const script = [...(options.script ?? [])]
    const world = options.world
    const held: Rig = {
        passwords,
        prompts,
        restarts,
        typed: options.typed ?? [PASSWORD],
        ports: {
            folder: {
                status: async () => ({
                    state: 'bound', label: 'sync', driveRoot: false, running: false, paired: true, name: 'This PC', hostName: null, tag: 'abcdefgh',
                }),
                pick: async () => ({ kind: 'cancelled' }),
                forget: async () => { },
                setName: async () => ({ saved: true }),
                saveRemoved: async () => 'empty',
            },
            slots: (world?.native ?? unused) as SyncNative,
            session: (world?.native ?? unused) as SyncSessionNative,
            init: async () => { throw new Error('no set-up here') },
            deps: async (own: PageSyncOwn) => {
                // Without it a refused pull also shows the message of a backup load.
                expect(own.quietBusy).toBe(true)
                return {
                    ...(world?.deps ?? {}),
                    flush: own.flush,
                    onLowSpace: own.onLowSpace,
                    finishLanded: own.finishLanded,
                    watch: own.watch,
                    askUnsaved: own.askUnsaved,
                } as unknown as PullDeps
            },
            run: async input => {
                passwords.push(input.password)
                const next = script.shift()
                return next === undefined ? await syncOnPage({ ...input, slotOptions: { kdf: cheapKdf } }) : await next(input)
            },
            check: async () => { throw new Error('no Check here') },
            cleanList: async () => { throw new Error('no clean-up here') },
            cleanApply: async () => { throw new Error('no clean-up here') },
            rewrap: async () => { throw new Error('no password change here') },
            landed: options.landed ?? (() => pageHoldsLandedPull()),
            flush: async () => { },
            finishLanded: async hold => {
                if (hold === null) {
                    markLandedPage()
                    return
                }
                await hold.release(true)
            },
            askPassword: async prompt => {
                prompts.push(prompt)
                return held.typed.length > 1 ? held.typed.shift()! : held.typed[0]
            },
            restart: async () => { restarts.push(1) },
            writer: 'test',
            formats: { time: ms => `<${ms}>`, size: bytes => `${bytes} B` },
        },
    }
    return held
}

const done = (patch: Partial<Extract<SyncResult, { kind: 'done' }>['did']> = {}): SyncResult => ({
    kind: 'done',
    did: {
        action: 'pushed', resumed: false, pulled: null, notice: null, omitted: [], omittedUnits: [], superseding: null, held: [], repair: null,
        sweep: null, ownGap: false, ...patch,
    },
})

/** Holds the run at a point until `go` is called. */
function gate(): { wait: Promise<void>, go: () => void, reached: Promise<void>, arrive: () => void } {
    let go = () => { }
    let arrive = () => { }
    const wait = new Promise<void>(resolve => { go = resolve })
    const reached = new Promise<void>(resolve => { arrive = resolve })
    return { wait, go, reached, arrive }
}

const views: TaskView[] = []
let toasted: number[] = []
let clock = 0

beforeEach(() => {
    views.length = 0
    toasted = []
    clock = 0
    setTaskClockForTests({
        now: () => (clock += 1000), setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>, clearTimeout: () => { }, hidden: () => false,
    })
    setTaskToastPresenter({
        post: view => { toasted.push(view.id); views.push(view); return view.id },
        update: (_id, view) => { views.push(view) },
        end: () => { },
    })
})

afterEach(() => {
    resetHostStateForTests()
    resetTaskHostForTests()
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

// ---------------------------------------------------------------- the card and the cover

describe('T1-CARD and T1-COVER: what the card offers and when the page is covered', () => {
    test('background only from upload, Cancel only until publish, never in a pull (mutant M18)', async () => {
        const held = [gate(), gate(), gate(), gate(), gate()]
        const at = async (watch: NonNullable<SyncRunInput['deps']['watch']>, i: number) => { held[i].arrive(); await held[i].wait }
        const r = rig({
            script: [async input => {
                const watch = input.deps.watch!
                await at(watch, 0)
                await watch.phase('check')
                await at(watch, 1)
                await watch.phase('pull')
                await at(watch, 2)
                await watch.phase('upload')
                await at(watch, 3)
                await watch.phase('publish')
                await at(watch, 4)
                return done()
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()

        await held[0].reached
        expect([taskHostView()!.cancelOffered, taskHostView()!.background, taskHostView()!.stepIndex]).toEqual([false, undefined, 0])
        expect(taskShown()).toBe(true)
        held[0].go()
        await held[1].reached
        expect([taskHostView()!.cancelOffered, taskHostView()!.background, taskHostView()!.stepIndex]).toEqual([false, undefined, 1])
        held[1].go()
        await held[2].reached
        expect(taskHostView()).toBeNull()
        expect(hostState.screen?.kind).toBe('pulling')
        expect(taskShown()).toBe(true)
        held[2].go()
        await held[3].reached
        expect([taskHostView()!.cancelOffered, taskHostView()!.background, taskHostView()!.stepIndex]).toEqual([true, true, 2])
        expect(hostState.screen).toBeNull()
        held[3].go()
        await held[4].reached
        expect([taskHostView()!.cancelOffered, taskHostView()!.stepIndex]).toEqual([false, 3])
        held[4].go()
        const result = await screen('result')
        expect(taskShown()).toBe(false)
        press(result, { kind: 'ok' })
        await run
        expect(hostState.running).toBe(false)
    })

    test('the cover is lifted only for a card in the background and comes back for a store write-back (mutant M17)', async () => {
        const upload = gate()
        const store = gate()
        const r = rig({
            script: [async input => {
                const watch = input.deps.watch!
                await watch.phase('upload')
                upload.arrive()
                await upload.wait
                await watch.phase('publish')
                await watch.phase('store')
                store.arrive()
                await store.wait
                return done({ held: [{ id: 'side.iris', state: 'broken' }] })
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        await upload.reached
        expect(taskShown()).toBe(true)
        expect(backgroundTask()).toBe(true)
        flushSync()
        expect(taskShown()).toBe(false)
        // Another card taking the slot and leaving it lifts nothing that a screen of the sync put there.
        upload.go()
        await store.reached
        flushSync()
        expect(taskShown()).toBe(true)
        const other = alertTask({ title: 'other', steps: [{ label: 'one' }] })
        other.close()
        expect(taskShown()).toBe(true)
        store.go()
        await run
        expect(taskShown()).toBe(false)
        expect(hostState.screen).toBeNull()
        const last = views[views.length - 1]
        expect(last.state).toBe('done')
        expect(backgroundTaskCount()).toBe(1)
        expect(hostState.lastResult?.[0]).toBe(language.syncFolder.result.uploaded)
    })

    test('a card of another task over the slot leaves the cover in place', async () => {
        const held = gate()
        const r = rig({ script: [async () => { held.arrive(); await held.wait; return done() }] })
        const run = createSyncFlow(async () => r.ports).press()
        await held.reached
        const other = alertTask({ title: 'other', steps: [{ label: 'one' }] })
        other.close()
        expect(taskShown()).toBe(true)
        held.go()
        press(await screen('result'), { kind: 'ok' })
        await run
    })

    test('Cancel during the upload reaches the run, and the canceled line is shown', async () => {
        const upload = gate()
        const answers: unknown[] = []
        const r = rig({
            script: [async input => {
                const watch = input.deps.watch!
                await watch.phase('upload')
                answers.push(watch.upload({ bytes: 1, totalBytes: 4 }))
                upload.arrive()
                await upload.wait
                answers.push(watch.upload({ bytes: 2, totalBytes: 4 }))
                return { kind: 'stopped', stop: { code: 'canceled' } }
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        await upload.reached
        expect(taskHostView()!.bytes).toEqual({ done: 1, total: 4 })
        requestTaskCancel()
        upload.go()
        const shown = await screen('result')
        expect(answers).toEqual([undefined, 'cancel'])
        expect(shown.lines).toEqual([language.syncFolder.stop.canceled])
        expect(taskShown()).toBe(false)
        press(shown, { kind: 'ok' })
        await run
    })

    test.each([
        ['a stop', async (): Promise<SyncResult> => ({ kind: 'stopped', stop: { code: 'io' } })],
        ['a throw', async (): Promise<SyncResult> => { throw new Error('boom') }],
    ])('a card in the background that ends in %s becomes a failed task and uncovers nothing more', async (_name, end) => {
        const upload = gate()
        const r = rig({
            script: [async input => {
                await input.deps.watch!.phase('upload')
                upload.arrive()
                await upload.wait
                return await end()
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        await upload.reached
        backgroundTask()
        flushSync()
        upload.go()
        await run
        expect(views[views.length - 1].state).toBe('failed')
        expect(taskShown()).toBe(false)
        expect(hostState.screen).toBeNull()
        expect(hostState.running).toBe(false)
    })

    test('a question while the card is in the background covers the page again, and the upload goes on uncovered', async () => {
        const upload = gate()
        const after = gate()
        const r = rig({
            script: [async input => {
                await input.deps.watch!.phase('upload')
                upload.arrive()
                await upload.wait
                await input.deps.onLowSpace!(10, 5)
                after.arrive()
                await after.wait
                return done()
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        await upload.reached
        backgroundTask()
        flushSync()
        expect(taskShown()).toBe(false)
        upload.go()
        const asked = await screen('low-space')
        expect(taskShown()).toBe(true)
        press(asked, { kind: 'prompt', confirmed: true })
        await after.reached
        flushSync()
        expect(taskShown()).toBe(false)
        expect(backgroundTaskCount()).toBe(1)
        after.go()
        await run
    })

    test('a canceled upload in the background ends as a canceled task', async () => {
        const upload = gate()
        const r = rig({
            script: [async input => {
                await input.deps.watch!.phase('upload')
                upload.arrive()
                await upload.wait
                return { kind: 'stopped', stop: { code: 'canceled' } }
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        await upload.reached
        backgroundTask()
        flushSync()
        upload.go()
        await run
        const last = views[views.length - 1]
        expect([last.state, last.cancelled]).toEqual(['done', true])
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('a run that throws in the foreground leaves no card and no cover', async () => {
        const r = rig({ script: [async () => { throw new Error('boom') }] })
        const run = createSyncFlow(async () => r.ports).press()
        const shown = await screen('message')
        expect(shown.text).toBe(language.syncFolder.stop.error)
        expect(taskHostView()).toBeNull()
        expect(taskShown()).toBe(false)
        press(shown, { kind: 'ok' })
        await run
    })

    test('a landed page ends on the restart screen, covered, and stays on it', async () => {
        let landed = false
        const r = rig({ script: [async () => { landed = true; throw new Error('boom') }], landed: () => landed })
        const flow = createSyncFlow(async () => r.ports)
        void flow.press()
        const shown = await screen('restart')
        expect(shown.lines).toEqual([language.syncFolder.stop.landedUnsure])
        expect(taskShown()).toBe(true)
        press(shown, { kind: 'cancel' })
        const again = await screen('restart', shown.id)
        press(again, { kind: 'restart' })
        await screen('restart', again.id)
        expect(r.restarts).toHaveLength(1)
        expect(taskShown()).toBe(true)
        expect(hostState.running).toBe(true)
    })

    test('a pull that landed meanwhile is asked about at an end that names none', async () => {
        let landed = false
        const r = rig({ landed: () => landed })
        const ports: FlowPorts = { ...r.ports, askPassword: async () => { landed = true; return null } }
        void createSyncFlow(async () => ports).press()
        const shown = await screen('restart')
        expect(shown.lines).toEqual([language.syncFolder.stop.landedUnsure])
        expect(taskShown()).toBe(true)
    })

    test('a second press while one runs does nothing', async () => {
        const held = gate()
        const r = rig({ script: [async () => { held.arrive(); await held.wait; return done() }] })
        const flow = createSyncFlow(async () => r.ports)
        const run = flow.press()
        await held.reached
        await flow.press()
        await flow.chooseFolder()
        expect(r.passwords).toHaveLength(1)
        expect(r.prompts).toHaveLength(1)
        held.go()
        press(await screen('result'), { kind: 'ok' })
        await run
    })

    test('a page that already holds a pull asks for no password and shows the restart screen', async () => {
        const r = rig({ landed: () => true })
        void createSyncFlow(async () => r.ports).press()
        await screen('restart')
        expect(r.prompts).toEqual([])
        expect(taskShown()).toBe(true)
    })
})

// ---------------------------------------------------------------- questions in the middle of a run

describe('the questions of a run', () => {
    test.each([['continue', true], ['cancel', false]] as const)('low space answered %s', async (answer, confirmed) => {
        const got: string[] = []
        const r = rig({
            script: [async input => {
                got.push(await input.deps.onLowSpace!(10, 5))
                got.push(String(taskHostView()?.stepIndex))
                return confirmed ? done() : { kind: 'declined' }
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        const asked = await screen('low-space')
        expect(asked.behind).toBeNull()
        expect(taskHostView()).toBeNull()
        expect(taskShown()).toBe(true)
        press(asked, { kind: 'prompt', confirmed })
        if (confirmed) {
            press(await screen('result'), { kind: 'ok' })
        }
        await run
        expect(got[0]).toBe(answer)
        // The card comes back at its step.
        expect(got[1]).toBe('0')
        expect(taskShown()).toBe(false)
    })

    test.each([
        ['an upload', ['check'], 'on the drive of the sync folder'],
        ['a pull', ['check', 'pull'], 'on this device'],
        ['an upload after a pull that was dropped', ['check', 'pull', 'check'], 'on the drive of the sync folder'],
    ] as const)('low space names where the room is missing: %s', async (_name, phases, where) => {
        const r = rig({
            script: [async input => {
                for (const phase of phases) {
                    await input.deps.watch!.phase(phase)
                }
                await input.deps.onLowSpace!(10, 5)
                return { kind: 'declined' }
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        const asked = await screen('low-space')
        expect(asked.prompt.lines).toEqual([`This sync needs about 10 B ${where}. 5 B is free.`])
        press(asked, { kind: 'prompt', confirmed: false })
        await run
    })

    test('the unsaved question is asked over the pull screen, which comes back', async () => {
        const after = gate()
        let discard: boolean | null = null
        const r = rig({
            script: [async input => {
                await input.deps.watch!.phase('pull')
                const deps = input.deps as PullDeps & { askUnsaved: () => Promise<boolean> }
                discard = await deps.askUnsaved()
                after.arrive()
                await after.wait
                return { kind: 'stopped', stop: { code: 'guard-declined' } }
            }],
        })
        const run = createSyncFlow(async () => r.ports).press()
        const asked = await screen('unsaved')
        expect(asked.behind).toBe('pulling')
        press(asked, { kind: 'cancel' })
        await after.reached
        expect(discard).toBe(false)
        expect(hostState.screen?.kind).toBe('pulling')
        after.go()
        const shown = await screen('message')
        expect(shown.text).toBe(language.syncFolder.stop.declined)
        press(shown, { kind: 'ok' })
        await run
    })
})

// ---------------------------------------------------------------- the password

describe('T1-PASSWORD: one password a press, wiped at its end and seen nowhere (mutant M28)', () => {
    async function asked(): Promise<SyncAsk> {
        const held = await SCENES.diverged.make()
        return askOfResult(await held.world.sync())
    }

    test('three answers ask once, and the wrong password asks again', async () => {
        const ask = await asked()
        const reply = async (): Promise<SyncResult> => ({ kind: 'ask', ask })
        const r = rig({
            typed: ['wrong one', PASSWORD],
            script: [
                async () => ({ kind: 'unlock', result: { kind: 'wrong', damagedPresent: false, extraSlots: false } }),
                reply, reply, reply,
                async () => done(),
            ],
        })
        const said: unknown[] = []
        for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
            vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { said.push(...args) })
        }
        const run = createSyncFlow(async () => r.ports).press()
        let last = 0
        for (let i = 0; i < 3; i++) {
            const question = await screen('question', last)
            last = question.id
            expect(JSON.stringify([question, hostState.draft])).not.toContain(PASSWORD)
            press(question, { kind: 'choice', option: { kind: 'mine' } })
        }
        const result = await screen('result', last)
        expect(JSON.stringify([result, hostState.draft, hostState.lastResult])).not.toContain(PASSWORD)
        expect(r.prompts).toEqual([language.syncFolder.setup.passwordPrompt, language.syncFolder.unlock.wrong])
        expect(r.passwords.map(bytes => Array.from(bytes).every(byte => byte === 0))).toEqual([true, true, true, true, true])
        expect(JSON.stringify(said)).not.toContain(PASSWORD)
        press(result, { kind: 'ok' })
        await run
    })

    test.each([
        ['done', async (): Promise<SyncResult> => done(), 'result'],
        ['a stop', async (): Promise<SyncResult> => ({ kind: 'stopped', stop: { code: 'busy' } }), 'message'],
        ['a throw', async (): Promise<SyncResult> => { throw new Error(`no ${PASSWORD}`) }, 'message'],
    ] as const)('the bytes are zero after %s', async (_name, end, shown) => {
        const said: unknown[] = []
        vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => { said.push(...args) })
        const r = rig({ script: [end] })
        const run = createSyncFlow(async () => r.ports).press()
        const last = await screen(shown)
        expect(r.passwords).toHaveLength(1)
        expect(Array.from(r.passwords[0]).every(byte => byte === 0)).toBe(true)
        expect(r.passwords[0].length).toBeGreaterThan(0)
        expect(JSON.stringify(said)).not.toContain(PASSWORD)
        press(last, { kind: 'ok' })
        await run
    })

    test('Cancel at a question wipes the bytes and sends nothing more', async () => {
        const ask = await asked()
        const r = rig({ script: [async () => ({ kind: 'ask', ask })] })
        const run = createSyncFlow(async () => r.ports).press()
        press(await screen('question'), { kind: 'choice', option: { kind: 'cancel' } })
        await run
        expect(r.passwords).toHaveLength(1)
        expect(Array.from(r.passwords[0]).every(byte => byte === 0)).toBe(true)
        expect(taskShown()).toBe(false)
        expect(hostState.screen).toBeNull()
    })

    test('Cancel at the password ends the press with nothing run', async () => {
        const r = rig({ typed: [null] })
        await createSyncFlow(async () => r.ports).press()
        expect(r.passwords).toEqual([])
        expect(taskShown()).toBe(false)
    })
})

// ---------------------------------------------------------------- over the real engine

describe('the flow over the real engine', () => {
    async function overWorld(name: keyof typeof SCENES) {
        const held = await SCENES[name].make()
        const r = rig({ world: held.world, typed: [new TextDecoder().decode(PUSH_PASSWORD)] })
        const run = createSyncFlow(async () => r.ports).press()
        return { held, r, run }
    }

    test('Keep this PC\'s data uploads and ends on a result', async () => {
        const { run } = await overWorld('diverged')
        const question = await screen('question')
        expect(question.ask.case).toBe('diverged')
        press(question, { kind: 'choice', option: { kind: 'mine' } })
        const result = await screen('result')
        expect(result.lines[0]).toBe(language.syncFolder.result.uploaded)
        press(result, { kind: 'ok' })
        await run
    })

    test('a pull ends on the restart screen with the other PC\'s line, covered', async () => {
        const { held } = await overWorld('diverged')
        const question = await screen('question')
        press(question, { kind: 'choice', option: question.dialog.choices.find(choice => choice.option.kind === 'use')!.option })
        const shown = await screen('restart')
        expect(shown.lines[0]).toContain('Test PC')
        expect(taskShown()).toBe(true)
        expect(pageHoldsLandedPull()).toBe(true)
        expect(held.world.platform.events).toContain('release:true')
    })

    test('T1-CHANGED: a change between question and answer shows its line, preselects nothing and writes nothing (mutant M22)', async () => {
        const { held, run } = await overWorld('diverged')
        const first = await screen('question')
        await held.world.advanceB('two')
        const before = folderSnapshot(held.world)
        press(first, { kind: 'choice', option: { kind: 'mine' } })
        const second = await screen('question', first.id)
        expect(second.dialog.lines[0]).toBe(language.syncFolder.dialog.somethingChanged)
        expect(second.dialog.stores.map(store => hostState.draft.picks[store.id])).toEqual(second.dialog.stores.map(store => store.initial))
        expect(folderSnapshot(held.world)).toEqual(before)
        press(second, { kind: 'cancel' })
        await run
    })

    test('the confirmation of an empty publish sends the store picks of the first answer (mutant: flow sends the empty picks)', async () => {
        const held = await emptyJoinWithStore()
        const answers: unknown[] = []
        const r = rig({ world: held.world, typed: [new TextDecoder().decode(PUSH_PASSWORD)] })
        const real = r.ports.run
        const ports: FlowPorts = { ...r.ports, run: async input => { answers.push(input.answer); return await real(input) } }
        const run = createSyncFlow(async () => ports).press()
        const question = await screen('question')
        const store = question.dialog.stores[0]
        hostState.draft.picks[store.id] = 'mine'
        press(question, { kind: 'choice', option: { kind: 'mine' } })
        const confirm = await screen('confirm-empty', question.id)
        press(confirm, { kind: 'choice', option: { kind: 'upload-empty' } })
        const result = await screen('result', confirm.id)
        expect(answers[2]).toMatchObject({ act: 'mine', confirmedEmpty: true, stores: { [store.id]: 'mine' } })
        press(result, { kind: 'ok' })
        await run
    })

    test.each([
        ['a sync that broke', () => SCENES['broken-sync'].make()],
        ['an unfinished pull', () => MORE_SCENES['restored-pull whose sync is gone'].make()],
    ])('low space at "Keep" after %s names the drive of the sync folder', async (_name, make) => {
        const held = await make()
        held.world.native.freeBytes = { appDir: null, stage: null, folder: 1 }
        const r = rig({ world: held.world, typed: [new TextDecoder().decode(PUSH_PASSWORD)] })
        const run = createSyncFlow(async () => r.ports).press()
        const question = await screen('question')
        press(question, { kind: 'choice', option: { kind: 'mine' } })
        const low = await screen('low-space', question.id)
        expect(low.prompt.lines[0]).toContain('on the drive of the sync folder')
        press(low, { kind: 'prompt', confirmed: false })
        await run
    })

    test('low space is asked through the screen and goes on', async () => {
        const held = await SCENES['publish with a change over the base'].make()
        held.world.native.freeBytes = { appDir: null, stage: null, folder: 1 }
        const r = rig({ world: held.world, typed: [new TextDecoder().decode(PUSH_PASSWORD)] })
        const run = createSyncFlow(async () => r.ports).press()
        const question = await screen('question')
        press(question, { kind: 'choice', option: { kind: 'mine' } })
        const low = await screen('low-space', question.id)
        press(low, { kind: 'prompt', confirmed: true })
        const result = await screen('result', low.id)
        expect(result.lines[0]).toBe(language.syncFolder.result.uploaded)
        press(result, { kind: 'ok' })
        await run
    })
})

// ---------------------------------------------------------------- the line of a development build

describe('the console line', () => {
    test('codes and counts only', () => {
        const line = runLine({
            kind: 'result',
            result: done({ omitted: [{ kind: 'asset', reason: 'changed', count: 3 }], notice: { kind: 'superseded', device: DEVICE } }),
        })
        expect(line).toBe('sync done pushed sweep=- retention=- deleted=0 omitted=3 units=0 held=0 repaired=0 gone=0')
        expect(runLine({ kind: 'result', result: { kind: 'stopped', stop: { code: 'missing', device: DEVICE, count: 2 } } }))
            .toBe('sync stopped missing items=0 count=2')
    })

    test('one line a press, in a development build', async () => {
        vi.stubEnv('DEV', true)
        const said: unknown[] = []
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => { said.push(...args) })
        const r = rig({ script: [async () => done()] })
        const run = createSyncFlow(async () => r.ports).press()
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(said.filter(value => String(value).startsWith('sync '))).toHaveLength(1)
        vi.unstubAllEnvs()
    })
})

// ---------------------------------------------------------------- what only a phone's folder refuses

describe('the refusals of a phone folder', () => {
    const text = language.syncFolder
    const refused = (code: string) => async (): Promise<never> => { throw new SyncNativeError(code) }
    const lostSlots = (): SyncNative => ({
        slotsList: refused('access-lost'), initBegin: refused('access-lost'), initCommit: refused('access-lost'),
        slotPublish: refused('access-lost'), slotsPrune: refused('access-lost'),
    })

    /** A press over `patch`, ended at its message screen. */
    async function message(patch: Partial<FlowPorts>, start: (flow: ReturnType<typeof createSyncFlow>) => Promise<void>, answer?: (held: Rig) => Promise<void>) {
        const held = rig()
        const ports: FlowPorts = { ...held.ports, ...patch }
        const run = start(createSyncFlow(async () => ports))
        await answer?.(held)
        const shown = await screen('message')
        const got = { text: shown.text, action: shown.action }
        press(shown, { kind: 'cancel' })
        await run
        return got
    }

    const lost = { text: text.stop.accessLost, action: 'choose-folder' }

    test('T22 a lost folder says the same and offers the folder choice in a Sync, a Check, set-up and a password change', async () => {
        expect(await message({ slots: lostSlots() }, flow => flow.press())).toEqual(lost)
        expect(await message({ slots: lostSlots(), check: async input => await syncCheck(input) }, flow => flow.check())).toEqual(lost)
        const unpaired: FlowPorts['folder'] = {
            ...rig().ports.folder,
            status: async () => ({
                state: 'bound', label: 'sync', driveRoot: false, running: false, paired: false, name: null, hostName: null, tag: 'abcdefgh',
            }),
        }
        expect(await message({ folder: unpaired, slots: lostSlots() }, flow => flow.press())).toEqual(lost)
        const changed = await message({ slots: lostSlots(), rewrap }, flow => flow.changePassword(), async () => {
            press(await screen('change-password'), { kind: 'change-password', current: PASSWORD, next: 'another phrase' })
        })
        expect(changed).toEqual(lost)
    })

    test.each([
        ['overlap', () => text.folder.workspaceOverlap],
        ['pick-place', () => text.folder.pickPlace],
    ] as const)('T22 a pick refused with %s shows its own text', async (code, expected) => {
        const folder: FlowPorts['folder'] = { ...rig().ports.folder, pick: refused(code) }
        expect(await message({ folder }, flow => flow.chooseFolder())).toEqual({ text: expected(), action: 'ok' })
    })
})
