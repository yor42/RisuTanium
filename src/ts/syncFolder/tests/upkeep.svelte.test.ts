/**
 * The upkeep presses of the sync folder (#410 S7: T2-CLEAN, T2-CHECK, T2-REWRAP, T2-FORGET): a fake host presses the buttons
 * of `hostState`, over the real clean-up, Check and password change with the recording folder. The card, the cover and the
 * background use the real `alertTask`. Synthetic data only. Guards: nothing here exists without the flow; each is falsified
 * by the scratch mutant named beside it.
 */
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import { clearLandedPageForTests, markLandedPage, pageHoldsLandedPull } from '../../drive/sync/pullCommit'
import { syncCheck, type CheckResult, type SyncCheckInput } from '../../drive/sync/syncCheck'
import { syncCleanApply, syncCleanList } from '../../drive/sync/syncClean'
import { classifySlot, rewrap, type RewrapResult } from '../../drive/sync/syncKeys'
import {
    SyncNativeError, toBase64, type CleanApplyReply, type CleanItem, type CleanListReply, type SyncFolderStatus, type SyncNative,
} from '../../drive/sync/syncNative'
import type { PullDeps } from '../../drive/sync/syncPull'
import type { SyncResult } from '../../drive/sync/syncRun'
import { cheapKdf, PUSH_PASSWORD, syncedWorld, type RunWorld } from '../../drive/sync/tests/syncNativeFake'
import {
    backgroundTask, backgroundTaskCount, requestTaskCancel, resetTaskHostForTests, setTaskClockForTests, setTaskToastPresenter,
    taskHostView, taskShown,
} from '../../alertTask.svelte'
import type { TaskView } from '../../../lib/Nexus/pattern/taskProgress'
import { createSyncFlow, type FlowPorts } from '../flow.svelte'
import { answerScreen, hostState, resetHostStateForTests, type HostScreen, type ScreenAnswer } from '../hostState.svelte'
import { cleanResultLines, forgetPrompt, type Formats } from '../texts'

vi.setConfig({ testTimeout: 60_000 })

const platform = vi.hoisted(() => ({ android: false }))
vi.mock(import('../../storage/tauriByteTransport'), async (importOriginal) => ({
    ...await importOriginal(),
    isAndroidTransport: () => platform.android,
}))

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: async () => { throw new Error('no Node server in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

const PASSWORD = new TextDecoder().decode(PUSH_PASSWORD)
const NEW_PASSWORD = 'a new pass phrase'
const formats: Formats = { time: ms => `<${ms}>`, size: bytes => `${bytes} B` }
const texts = language.syncFolder

type Kind = HostScreen['kind']

async function screen<K extends Kind>(kind: K, after = 0): Promise<Extract<HostScreen, { kind: K }>> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind).toBe(kind)
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 30_000, interval: 5 })
    return hostState.screen as Extract<HostScreen, { kind: K }>
}

const press = (held: { readonly id: number }, answer: ScreenAnswer): void => answerScreen(held.id, answer)

/** Closes a message or a result and answers the lines it showed. */
async function close(after = 0): Promise<readonly string[]> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind === 'message' || hostState.screen?.kind === 'result').toBe(true)
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 30_000, interval: 5 })
    const held = hostState.screen!
    const lines = held.kind === 'message' ? [held.text] : held.kind === 'result' ? held.lines : []
    press(held, { kind: 'ok' })
    return lines
}

interface Rig {
    readonly ports: FlowPorts
    status: SyncFolderStatus
    typed: (string | null)[]
    readonly prompts: string[]
    /** What the ports were asked to do, in order. */
    readonly calls: string[]
    /** Every password array a port was handed. */
    readonly secrets: Uint8Array[]
}

const ready: SyncFolderStatus = {
    state: 'bound', label: 'sync', driveRoot: false, running: false, paired: true, name: 'This PC', hostName: 'DESKTOP-1', tag: 'abcdefgh',
}

const SLOT_OPTIONS = { kdf: cheapKdf } as const

/** The ports over the real clean-up, Check and password change of a world; `patch` replaces one of them. */
function rig(world: RunWorld | null = null, patch: Partial<FlowPorts> = {}): Rig {
    const calls: string[] = []
    const prompts: string[] = []
    const secrets: Uint8Array[] = []
    const native = (world?.native ?? {}) as FlowPorts['session']
    const held: Rig = {
        status: ready,
        typed: [PASSWORD],
        prompts,
        calls,
        secrets,
        ports: {
            folder: {
                status: async () => held.status,
                pick: async () => ({ kind: 'cancelled' }),
                forget: async () => {
                    calls.push('forget')
                    held.status = { ...ready, state: 'none', paired: false, name: null }
                },
                setName: async name => { calls.push(`setName:${name}`); return { saved: true } },
                saveRemoved: async () => 'saved',
            },
            slots: (world?.native ?? {}) as SyncNative,
            session: native,
            init: async () => { throw new Error('no set-up here') },
            deps: async own => ({
                ...(world?.deps ?? {}), flush: own.flush, onLowSpace: own.onLowSpace, finishLanded: own.finishLanded,
                askUnsaved: own.askUnsaved, device: own.device,
            }) as unknown as PullDeps,
            run: async () => { throw new Error('no Sync here') },
            check: async input => {
                calls.push('check')
                secrets.push(input.password)
                return await syncCheck({ ...input, slotOptions: SLOT_OPTIONS })
            },
            cleanList: async input => {
                calls.push('cleanList')
                secrets.push(input.password)
                return await syncCleanList({ ...input, slotOptions: SLOT_OPTIONS })
            },
            cleanApply: async (input, items) => {
                calls.push('cleanApply')
                secrets.push(input.password)
                return await syncCleanApply({ ...input, slotOptions: SLOT_OPTIONS }, items)
            },
            rewrap: async (slots, current, next) => {
                calls.push('rewrap')
                secrets.push(current, next)
                return await rewrap(slots, current, next, { ...SLOT_OPTIONS, cost: { m: 8, t: 1 } })
            },
            landed: () => pageHoldsLandedPull(),
            flush: async () => { calls.push('flush') },
            finishLanded: async () => { },
            askPassword: async prompt => {
                prompts.push(prompt)
                return held.typed.length > 1 ? held.typed.shift()! : held.typed[0]
            },
            restart: async () => { },
            writer: 'test',
            formats,
            ...patch,
        },
    }
    return held
}

const flowOf = (held: Rig) => createSyncFlow(async () => held.ports)

const wiped = (held: Rig): boolean => held.secrets.every(bytes => bytes.length > 0 && bytes.every(byte => byte === 0))

function gate(): { wait: Promise<void>, go: () => void, reached: Promise<void>, arrive: () => void } {
    let go = () => { }
    let arrive = () => { }
    const wait = new Promise<void>(resolve => { go = resolve })
    const reached = new Promise<void>(resolve => { arrive = resolve })
    return { wait, go, reached, arrive }
}

const views: TaskView[] = []
let clock = 0

beforeEach(() => {
    views.length = 0
    clock = 0
    setTaskClockForTests({
        now: () => (clock += 1000), setTimeout: () => 0 as unknown as ReturnType<typeof setTimeout>, clearTimeout: () => { }, hidden: () => false,
    })
    setTaskToastPresenter({
        post: view => { views.push(view); return view.id },
        update: (_id, view) => { views.push(view) },
        end: () => { },
    })
})

afterEach(() => {
    platform.android = false
    resetHostStateForTests()
    resetTaskHostForTests()
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

// ---------------------------------------------------------------- the line under the card

const KEEP_OPEN = "Don't lock the screen or switch to another app until this finishes."
const BOTH = `${KEEP_OPEN} Other pages of this app are fine.`

describe('T8: the line under the card on a phone', () => {
    test.each([[true, BOTH], [false, undefined]] as const)('a Check, also while it repairs (phone %s)', async (android, line) => {
        platform.android = android
        const checking = gate()
        const repairing = gate()
        const held = rig(null, {
            check: async (input: SyncCheckInput) => {
                checking.arrive()
                await checking.wait
                input.onProgress!({ bytes: 4, totalBytes: 4, done: true })
                repairing.arrive()
                await repairing.wait
                return report
            },
        })
        const run = flowOf(held).check()
        await checking.reached
        expect([taskHostView()!.background, taskHostView()!.subtitle]).toEqual([true, line])
        checking.go()
        await repairing.reached
        expect([taskHostView()!.stepIndex, taskHostView()!.background, taskHostView()!.subtitle]).toEqual([2, true, line])
        repairing.go()
        await close()
        await run
    })

    test.each([true, false])('a password change has none (phone %s)', async android => {
        platform.android = android
        const changing = gate()
        const held = rig(null, { rewrap: async () => { changing.arrive(); await changing.wait; return { kind: 'ok', slotId: 'x', created: 1n, prune: 'kept' } satisfies RewrapResult } })
        const run = flowOf(held).changePassword()
        const form = await screen('change-password')
        press(form, { kind: 'change-password', current: PASSWORD, next: NEW_PASSWORD })
        await changing.reached
        expect([taskHostView()!.title, taskHostView()!.subtitle]).toEqual([texts.tools.changePassword, undefined])
        changing.go()
        await close()
        await run
    })
})

// ---------------------------------------------------------------- clean-up

const item = (kind: CleanItem['kind'], name: string, why: CleanItem['why'] = null): CleanItem =>
    ({ kind, name, size: 4, bytes: 8, firstSeen: 1, why })
const ITEMS: readonly CleanItem[] = [item('pack', 'one.rtp'), item('root', 'two.rtr', 'body'), item('root', 'three.rtr', 'bytes')]
const LIST: CleanListReply = {
    stop: null, by: null, items: ITEMS, held: [{ name: 'kept.rtr', size: 7 }], waiting: { count: 0, bytes: 0 }, gaps: [],
}
const APPLIED: CleanApplyReply = { stop: null, by: null, moved: 1, deleted: 1, failed: 0, skipped: 1, freedBytes: 8, logged: true }

async function cleanWorld(list: CleanListReply = LIST): Promise<RunWorld> {
    const world = await syncedWorld()
    world.native.cleanListReply = list
    world.native.cleanApplyReply = APPLIED
    return world
}

describe('T2-CLEAN: the list is shown first, and only what was chosen is acted on', () => {
    test('one password, the listed objects themselves, a file of another version unticked, then the result (mutants M34, M35)', async () => {
        const held = rig(await cleanWorld())
        const sent: (readonly CleanItem[])[] = []
        const real = held.ports.cleanApply
        const ports: FlowPorts = { ...held.ports, cleanApply: async (input, items) => { sent.push(items); return await real(input, items) } }
        const run = createSyncFlow(async () => ports).cleanUp()
        const asked = await screen('clean')
        expect(asked.line).toBeNull()
        expect(asked.held).toEqual(LIST.held)
        expect(hostState.draft.selected).toEqual([true, false, true])
        expect(taskShown()).toBe(true)
        press(asked, { kind: 'clean', items: [asked.items[0], asked.items[2]] })
        const lines = await close(asked.id)
        await run
        expect(sent).toHaveLength(1)
        expect(sent[0]).toHaveLength(2)
        expect(sent[0][0]).toBe(asked.items[0])
        expect(sent[0][1]).toBe(asked.items[2])
        expect(held.prompts).toEqual([texts.setup.passwordPrompt])
        expect(lines).toEqual(cleanResultLines(APPLIED, formats))
        expect(lines).toContain(texts.clean.changed(1))
        expect(hostState.lastResult).toEqual(lines)
        expect(held.calls).toEqual(['cleanList', 'cleanApply'])
        expect(held.secrets).toHaveLength(2)
        expect(wiped(held)).toBe(true)
        expect(taskShown()).toBe(false)
    })

    test('Cancel at the list applies nothing and wipes the password', async () => {
        const held = rig(await cleanWorld())
        const run = flowOf(held).cleanUp()
        press(await screen('clean'), { kind: 'cancel' })
        await run
        expect(held.calls).toEqual(['cleanList'])
        expect(wiped(held)).toBe(true)
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('a wrong password is asked again, for the list and the apply together', async () => {
        const held = rig(await cleanWorld())
        held.typed = ['not the password', PASSWORD]
        const run = flowOf(held).cleanUp()
        press(await screen('clean'), { kind: 'cancel' })
        await run
        expect(held.prompts).toEqual([texts.setup.passwordPrompt, texts.unlock.wrong])
        expect(wiped(held)).toBe(true)
    })

    test('a stop beside items says so over the list', async () => {
        const held = rig(await cleanWorld({ ...LIST, stop: 'absence' }))
        const run = flowOf(held).cleanUp()
        const asked = await screen('clean')
        expect(asked.line).toBe(`${texts.clean.closed} ${texts.clean.absence}`)
        press(asked, { kind: 'cancel' })
        await run
    })

    test.each([
        ['nothing at all', { ...LIST, items: [], held: [] }, texts.clean.nothing],
        ['files that are still kept', { ...LIST, items: [], waiting: { count: 2, bytes: 5 } }, texts.clean.nothingYet(2, '5 B')],
        ['a stop for everything', { ...LIST, items: [], stop: 'record', waiting: null }, texts.clean.record],
    ] as const)('nothing to do, %s: a message and no dialog', async (_name, list, text) => {
        const held = rig(await cleanWorld(list))
        const run = flowOf(held).cleanUp()
        expect(await close()).toEqual([text])
        await run
        expect(held.calls).toEqual(['cleanList'])
        expect(taskShown()).toBe(false)
    })

    test('a page that lands a pull while the list is made ends on the restart screen', async () => {
        const held = rig(await cleanWorld(), {
            cleanList: async () => { markLandedPage(); return { kind: 'stopped', stop: { code: 'restart' } } },
        })
        void flowOf(held).cleanUp()
        expect((await screen('restart')).lines).toEqual([texts.retry.restart])
        expect(taskShown()).toBe(true)
    })
})

// ---------------------------------------------------------------- Check and repair

/** A folder with one damaged object that this PC can seal again. */
async function damagedWorld(): Promise<RunWorld> {
    const world = await syncedWorld()
    const leaf = [...world.native.objects].find(([, held]) => held.kind === 1)![0]
    world.native.damaged.add(leaf)
    return world
}

const report: CheckResult = {
    kind: 'done',
    report: { checked: 3, total: 3, cancelled: false, repaired: 0, elsewhere: [], unrepaired: 0, unchecked: 0, incomplete: false },
}

describe('T2-CHECK', () => {
    test('(a) the save comes before the Check (mutant M32)', async () => {
        const held = rig(await syncedWorld())
        const run = flowOf(held).check()
        expect(await close()).toEqual([expect.stringMatching(/fine/)])
        await run
        expect(held.calls).toEqual(['flush', 'check'])
        expect(wiped(held)).toBe(true)
        expect(taskShown()).toBe(false)
    })

    test('(a) a throw in the save checks nothing', async () => {
        const held = rig(null, { flush: async () => { throw new Error('no page') } })
        const run = flowOf(held).check()
        expect(await close()).toEqual([texts.retry.error])
        await run
        expect(held.calls).toEqual([])
        expect(taskHostView()).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('(b)(c) Cancel and the background are there from the start; Cancel ends with the last step (mutant M33)', async () => {
        const saving = gate()
        const first = gate()
        const last = gate()
        const held = rig(null, {
            flush: async () => { saving.arrive(); await saving.wait },
            check: async (input: SyncCheckInput) => {
                expect(input.onProgress!({ bytes: 1, totalBytes: 4, done: false })).toBeUndefined()
                first.arrive()
                await first.wait
                expect(input.onProgress!({ bytes: 4, totalBytes: 4, done: true })).toBeUndefined()
                last.arrive()
                await last.wait
                return report
            },
        })
        const run = flowOf(held).check()
        const card = () => [taskHostView()!.title, taskHostView()!.cancelOffered, taskHostView()!.background, taskHostView()!.stepIndex]
        await saving.reached
        expect(card()).toEqual([texts.check.cardTitle, true, true, 0])
        expect(taskShown()).toBe(true)
        saving.go()
        await first.reached
        expect(card()).toEqual([texts.check.cardTitle, true, true, 1])
        expect(taskHostView()!.bytes).toEqual({ done: 1, total: 4 })
        first.go()
        await last.reached
        expect(card()).toEqual([texts.check.cardTitle, false, true, 2])
        expect(taskHostView()!.steps.map(step => step.label)).toEqual([texts.stepSaving, texts.stepChecking, texts.check.stepRepairing])
        last.go()
        await close()
        await run
    })

    test('Cancel during the save checks nothing', async () => {
        const saving = gate()
        const held = rig(null, { flush: async () => { saving.arrive(); await saving.wait } })
        const run = flowOf(held).check()
        await saving.reached
        requestTaskCancel()
        saving.go()
        expect(await close()).toEqual([texts.check.canceled])
        await run
        expect(held.calls).toEqual([])
    })

    test('(c) a Cancel before the last step reaches the Check, which then repairs nothing', async () => {
        const world = await damagedWorld()
        world.native.checkStepBytes = 1
        const held = rig(world, {
            check: async input => await syncCheck({
                ...input, slotOptions: SLOT_OPTIONS,
                onProgress: progress => { requestTaskCancel(); return input.onProgress!(progress) },
            }),
        })
        const run = flowOf(held).check()
        const lines = await close()
        await run
        expect(lines[0]).toBe(texts.check.canceled)
        expect(world.native.log).not.toContain('repairBegin')
    })

    test('(d) a low-space question while the Check is in the background opens, covers the page and is answered', async () => {
        const world = await damagedWorld()
        world.native.freeBytes = { appDir: null, stage: null, folder: 1 }
        const held = rig(world, {
            check: async input => await syncCheck({
                ...input, slotOptions: SLOT_OPTIONS,
                onProgress: progress => {
                    if (backgroundTaskCount() === 0) {
                        expect(backgroundTask()).toBe(true)
                        flushSync()
                        expect(taskShown()).toBe(false)
                    }
                    return input.onProgress!(progress)
                },
            }),
        })
        const run = flowOf(held).check()
        const asked = await screen('low-space')
        expect(taskShown()).toBe(true)
        expect(asked.prompt.lines[0]).toContain('on the drive of the sync folder')
        press(asked, { kind: 'prompt', confirmed: true })
        await run
        flushSync()
        expect(taskShown()).toBe(false)
        expect(hostState.screen).toBeNull()
        const last = views[views.length - 1]
        expect([last.state, last.cancelled ?? false]).toEqual(['done', false])
        expect(hostState.lastResult).toEqual([texts.check.repaired(1)])
    })

    test('(d) the card comes back with the background after a low-space question in the foreground', async () => {
        const after = gate()
        const held = rig(null, {
            check: async (input: SyncCheckInput) => {
                input.onProgress!({ bytes: 4, totalBytes: 4, done: true })
                await input.deps.onLowSpace!(10, 5)
                after.arrive()
                await after.wait
                return report
            },
        })
        const run = flowOf(held).check()
        const asked = await screen('low-space')
        expect(taskHostView()).toBeNull()
        press(asked, { kind: 'prompt', confirmed: true })
        await after.reached
        expect([taskHostView()!.cancelOffered, taskHostView()!.background, taskHostView()!.stepIndex]).toEqual([false, true, 2])
        after.go()
        await close()
        await run
    })

    test('(e) a repair is reported, over the real engine', async () => {
        const held = rig(await damagedWorld())
        const run = flowOf(held).check()
        expect(await close()).toEqual([texts.check.repaired(1)])
        await run
    })

    test('(e) a canceled Check in the background ends as a canceled task', async () => {
        const held = rig(null, {
            check: async () => {
                backgroundTask()
                flushSync()
                return { kind: 'done', report: { ...(report as Extract<CheckResult, { kind: 'done' }>).report, cancelled: true, checked: 1 } }
            },
        })
        await flowOf(held).check()
        const last = views[views.length - 1]
        expect([last.state, last.cancelled]).toEqual(['done', true])
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('a wrong password is asked again over a covered page', async () => {
        const held = rig(await syncedWorld())
        held.typed = ['not the password', PASSWORD]
        const run = flowOf(held).check()
        await close()
        await run
        expect(held.prompts).toEqual([texts.setup.passwordPrompt, texts.unlock.wrong])
        expect(held.calls).toEqual(['flush', 'check', 'flush', 'check'])
        expect(wiped(held)).toBe(true)
    })

    test.each([
        ['a stop', async (): Promise<CheckResult> => ({ kind: 'stopped', stop: { code: 'changed' } }), texts.retry.changed],
        ['a throw', async (): Promise<CheckResult> => { throw new SyncNativeError('io') }, texts.retry.error],
        ['a folder that takes no password', async (): Promise<CheckResult> => ({ kind: 'unlock', result: { kind: 'newer' } }), texts.folder.markerNewer],
    ])('%s ends with the text of a retry and no card', async (_name, check, text) => {
        const held = rig(null, { check })
        const run = flowOf(held).check()
        expect(await close()).toEqual([text])
        await run
        expect(taskHostView()).toBeNull()
        expect(taskShown()).toBe(false)
        expect(hostState.running).toBe(false)
    })

    test('the device of the Check is the PC name, else the computer name', async () => {
        for (const [name, label] of [['Office', 'Office'], [null, 'DESKTOP-1']] as const) {
            const seen: string[] = []
            const held = rig(null, { check: async input => { seen.push(input.deps.device.label); return report } })
            held.status = { ...ready, name }
            const run = flowOf(held).check()
            await close()
            await run
            expect(seen).toEqual([label])
        }
    })
})

// ---------------------------------------------------------------- password change

/** Slots kept by their own id, as the folder keeps them. */
function slotFolder(world: RunWorld): SyncNative & { readonly files: Map<string, Uint8Array> } {
    const files = new Map(world.native.slotFiles)
    const folderId = world.native.folderId
    return {
        files,
        slotsList: async () => ({
            marker: 'ok', copies: false, folderId, created: null, newerPresent: false, damagedPresent: false, tooMany: false,
            slots: [...files].flatMap(([slotId, bytes]) => {
                const got = classifySlot(slotId, bytes, bytes.length, folderId)
                return got.class === 'candidate'
                    ? [{ slotId, created: Number(got.slot.created), replaces: got.slot.replaces, bytes: toBase64(bytes) }]
                    : []
            }),
        }),
        slotPublish: async bytes => {
            files.set(new TextDecoder().decode(bytes.subarray(66, 92)), bytes.slice())
            return { flushed: true }
        },
        slotsPrune: async keep => {
            for (const slotId of [...files.keys()]) {
                if (slotId !== keep) {
                    files.delete(slotId)
                }
            }
            return { deleted: [], sizeChanged: [] }
        },
        initBegin: async () => { throw new Error('no set-up here') },
        initCommit: async () => { throw new Error('no set-up here') },
    }
}

const changeAnswer = (current: string, next = NEW_PASSWORD): ScreenAnswer => ({ kind: 'change-password', current, next })

describe('T2-REWRAP', () => {
    test('a wrong current password brings the form back with why; the right one changes it; both are wiped', async () => {
        const world = await syncedWorld()
        const slots = slotFolder(world)
        const before = [...slots.files.keys()]
        const held = rig(world, { slots })
        const said: unknown[] = []
        for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
            vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { said.push(...args) })
        }
        const run = flowOf(held).changePassword()
        const first = await screen('change-password')
        expect(first.problem).toBeNull()
        press(first, changeAnswer('not the password'))
        const second = await screen('change-password', first.id)
        expect(second.problem).toBe(texts.unlock.wrong)
        expect(JSON.stringify([second, hostState.draft, hostState.lastResult])).not.toContain('not the password')
        press(second, changeAnswer(PASSWORD))
        expect(await close(second.id)).toEqual([texts.password.changed])
        await run
        expect(JSON.stringify([hostState.draft, hostState.lastResult])).not.toContain(NEW_PASSWORD)
        expect(JSON.stringify(said)).not.toContain(NEW_PASSWORD)
        expect(JSON.stringify(said)).not.toContain(PASSWORD)
        expect([...slots.files.keys()]).toHaveLength(1)
        expect([...slots.files.keys()]).not.toEqual(before)
        expect(held.secrets).toHaveLength(4)
        expect(wiped(held)).toBe(true)
        expect(taskShown()).toBe(false)
    })

    test.each([
        ['ok, old slots gone', { kind: 'ok', slotId: 'x', created: 1n, prune: 'done' }, texts.password.changed],
        ['ok, old slot left', { kind: 'ok', slotId: 'x', created: 1n, prune: 'failed' }, texts.password.oldMayOpen],
        ['ok, prune skipped', { kind: 'ok', slotId: 'x', created: 1n, prune: 'skipped' }, texts.password.oldMayOpen],
        ['ok, old slots kept', { kind: 'ok', slotId: 'x', created: 1n, prune: 'kept' }, texts.password.kept],
        ['verify', { kind: 'failed', stage: 'verify' }, texts.password.failed],
        ['publish', { kind: 'failed', stage: 'publish' }, texts.password.unsure],
        ['readback', { kind: 'failed', stage: 'readback' }, texts.password.unsure],
        ['damaged slots', { kind: 'unlock', result: { kind: 'slotsDamaged' } }, texts.unlock.slotsDamaged],
    ] as const)('%s', async (_name, result, text) => {
        const held = rig(null, { rewrap: async (): Promise<RewrapResult> => result })
        const run = flowOf(held).changePassword()
        press(await screen('change-password'), changeAnswer(PASSWORD))
        expect(await close()).toEqual([text])
        await run
    })

    test('a newer password in the folder brings the form back', async () => {
        const held = rig(null, { rewrap: async (): Promise<RewrapResult> => ({ kind: 'newer' }) })
        const run = flowOf(held).changePassword()
        const first = await screen('change-password')
        press(first, changeAnswer(PASSWORD))
        const second = await screen('change-password', first.id)
        expect(second.problem).toBe(texts.password.newer)
        press(second, { kind: 'cancel' })
        await run
        expect(taskShown()).toBe(false)
    })

    test('both passwords are wiped when the change throws', async () => {
        const secrets: Uint8Array[] = []
        const held = rig(null, {
            rewrap: async (_slots, current, next) => { secrets.push(current, next); throw new SyncNativeError('io') },
        })
        const run = flowOf(held).changePassword()
        press(await screen('change-password'), changeAnswer(PASSWORD))
        expect(await close()).toEqual([texts.retry.error])
        await run
        expect(secrets).toHaveLength(2)
        expect(secrets.every(bytes => bytes.length > 0 && bytes.every(byte => byte === 0))).toBe(true)
        expect(taskShown()).toBe(false)
    })
})

// ---------------------------------------------------------------- the name and the saved list

describe('T33: a password change that keeps the old key files', () => {
    test('says that the old password still works, and closes the form', async () => {
        const held = rig(null, { rewrap: async (): Promise<RewrapResult> => ({ kind: 'ok', slotId: 'x', created: 1n, prune: 'kept' }) })
        const run = flowOf(held).changePassword()
        press(await screen('change-password'), changeAnswer(PASSWORD))
        const lines = await close()
        expect(lines).toEqual([texts.password.kept])
        expect(lines[0]).not.toBe(texts.password.changed)
        expect(lines[0]).toContain('The old one still works')
        await run
        expect(hostState.screen).toBeNull()
    })
})

describe('rename', () => {
    test('the form is prefilled, a bad name asks again and the new one is saved', async () => {
        const held = rig()
        const run = flowOf(held).rename()
        const first = await screen('setup')
        expect([first.mode, hostState.draft.name]).toEqual(['rename', 'This PC'])
        press(first, { kind: 'setup', name: '   ', password: '' })
        const second = await screen('setup', first.id)
        expect(second.problem).toBe('name')
        press(second, { kind: 'setup', name: ' Office ', password: '' })
        expect(await close()).toEqual([texts.savedList.saved])
        await run
        expect(held.calls).toEqual(['setName:Office'])
        expect(hostState.screen).toBeNull()
        expect(held.prompts).toEqual([])
    })

    test('a name that was not saved is a failure', async () => {
        const held = rig()
        const ports: FlowPorts = { ...held.ports, folder: { ...held.ports.folder, setName: async () => ({ saved: false }) } }
        const run = createSyncFlow(async () => ports).rename()
        press(await screen('setup'), { kind: 'setup', name: 'Office', password: '' })
        expect(await close()).toEqual([texts.retry.error])
        await run
    })
})

describe('the list of deletes', () => {
    test.each([
        ['saved', async () => 'saved' as const, texts.savedList.saved],
        ['empty', async () => 'empty' as const, texts.savedList.empty],
        ['inside the app data', async () => { throw new SyncNativeError('app-data') }, texts.savedList.insideAppData],
        ['a failed write', async () => { throw new SyncNativeError('io') }, texts.savedList.failed],
    ])('%s', async (_name, saveRemoved, text) => {
        const held = rig()
        const ports: FlowPorts = { ...held.ports, folder: { ...held.ports.folder, saveRemoved } }
        const run = createSyncFlow(async () => ports).saveList()
        expect(await close()).toEqual([text])
        await run
    })

    test('a closed save dialog says nothing', async () => {
        const held = rig()
        const ports: FlowPorts = { ...held.ports, folder: { ...held.ports.folder, saveRemoved: async () => 'cancelled' } }
        await createSyncFlow(async () => ports).saveList()
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })
})

// ---------------------------------------------------------------- forget

describe('T2-FORGET', () => {
    test('nothing is forgotten before the confirm; Cancel keeps everything', async () => {
        const held = rig()
        const run = flowOf(held).forget()
        const asked = await screen('forget')
        expect(asked.prompt).toEqual(forgetPrompt())
        expect(held.calls).toEqual([])
        press(asked, { kind: 'prompt', confirmed: false })
        await run
        expect(held.calls).toEqual([])
        expect(held.status.state).toBe('bound')
    })

    test('confirmed, the folder and its name are gone', async () => {
        const held = rig()
        const run = flowOf(held).forget()
        press(await screen('forget'), { kind: 'prompt', confirmed: true })
        await run
        expect(held.calls).toEqual(['forget'])
        expect([held.status.state, held.status.name]).toEqual(['none', null])
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('settings that cannot be read can be forgotten', async () => {
        const held = rig()
        held.status = { ...ready, state: 'unreadable', paired: false }
        const run = flowOf(held).forget()
        press(await screen('forget'), { kind: 'prompt', confirmed: true })
        await run
        expect(held.calls).toEqual(['forget'])
    })

    test('the message of a Sync that needs the folder forgotten leads to the confirm', async () => {
        const held = rig(null, { run: async (): Promise<SyncResult> => ({ kind: 'stopped', stop: { code: 'folder-changed' } }) })
        const run = flowOf(held).press()
        const shown = await screen('message')
        expect(shown.action).toBe('forget')
        press(shown, { kind: 'ok' })
        const asked = await screen('forget', shown.id)
        expect(held.calls).toEqual([])
        press(asked, { kind: 'prompt', confirmed: true })
        await run
        expect(held.calls).toEqual(['forget'])
    })

    test('Cancel on that message forgets nothing and asks nothing', async () => {
        const held = rig(null, { run: async (): Promise<SyncResult> => ({ kind: 'stopped', stop: { code: 'folder-changed' } }) })
        const run = flowOf(held).press()
        press(await screen('message'), { kind: 'cancel' })
        await run
        expect(held.calls).toEqual([])
        expect(hostState.screen).toBeNull()
    })
})

// ---------------------------------------------------------------- what every press shares

const ALL = ['cleanUp', 'check', 'changePassword', 'rename', 'saveList', 'forget'] as const

describe('every press', () => {
    test.each(ALL)('%s on a page that holds a pull shows only the restart screen', async name => {
        markLandedPage()
        const held = rig()
        void flowOf(held)[name]()
        await screen('restart')
        expect(held.prompts).toEqual([])
        expect(held.calls).toEqual([])
        expect(taskShown()).toBe(true)
    })

    test('a pull that lands while a command runs ends on the restart screen, whatever the command answered', async () => {
        const held = rig(null, { rewrap: async (): Promise<RewrapResult> => { markLandedPage(); return { kind: 'failed', stage: 'verify' } } })
        void flowOf(held).changePassword()
        press(await screen('change-password'), changeAnswer(PASSWORD))
        expect((await screen('restart')).lines).toEqual([texts.stop.landedUnsure])
        expect(taskShown()).toBe(true)
    })

    test.each(ALL)('%s clears the last result when it starts, whatever its end (a failed one too)', async name => {
        hostState.lastResult = [texts.result.uploaded]
        const held = rig()
        const run = flowOf(held)[name]()
        expect(hostState.lastResult).toBeNull()
        expect(hostState.upkeep).toBe(true)
        await vi.waitFor(() => expect(hostState.screen !== null || !hostState.running).toBe(true), { timeout: 30_000 })
        if (hostState.screen !== null) {
            press(hostState.screen, { kind: 'cancel' })
        }
        await run
        expect(hostState.upkeep).toBe(false)
    })

    test('a failed Sync leaves no line of the one before', async () => {
        hostState.lastResult = [texts.result.uploaded]
        const held = rig(null, { run: async (): Promise<SyncResult> => ({ kind: 'stopped', stop: { code: 'io' } }) })
        const run = flowOf(held).press()
        await close()
        await run
        expect(hostState.lastResult).toBeNull()
    })

    test('one press at a time, of any kind', async () => {
        const held = rig()
        const flow = flowOf(held)
        const run = flow.forget()
        const asked = await screen('forget')
        await flow.press()
        await flow.check()
        await flow.saveList()
        expect(hostState.screen?.id).toBe(asked.id)
        expect(held.calls).toEqual([])
        press(asked, { kind: 'cancel' })
        await run
    })

    test.each(['cleanUp', 'check', 'changePassword', 'rename'] as const)('%s during another run of the folder asks to wait', async name => {
        const held = rig()
        held.status = { ...ready, running: true }
        const run = flowOf(held)[name]()
        expect(await close()).toEqual([texts.retry.busy])
        await run
        expect(held.prompts).toEqual([])
    })

    test.each(['cleanUp', 'check'] as const)('%s: Cancel at the password runs nothing', async name => {
        const held = rig()
        held.typed = [null]
        await flowOf(held)[name]()
        expect(held.calls).toEqual([])
        expect(taskShown()).toBe(false)
    })
})
