/**
 * The press of Sync on a phone: the one warning before the folder is chosen, and the line under the progress card. A fake
 * host presses the buttons of `hostState`; the run is scripted. The platform is mocked; synthetic data only.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { resetTaskHostForTests, taskHostView } from '../../alertTask.svelte'
import type { InitBeginState, SyncFolderStatus, SyncNative } from '../../drive/sync/syncNative'
import type { SyncResult, SyncRunInput } from '../../drive/sync/syncRun'
import { createSyncFlow, type FlowPorts } from '../flow.svelte'
import { answerScreen, hostState, resetHostStateForTests, type HostScreen, type ScreenAnswer } from '../hostState.svelte'

vi.setConfig({ testTimeout: 30_000 })

const box = vi.hoisted(() => ({ android: true }))
vi.mock(import('../../storage/tauriByteTransport'), async (importOriginal) => ({
    ...await importOriginal(),
    isAndroidTransport: () => box.android,
}))

const PASSWORD = 'correct horse'
const TITLE = 'Before you choose a folder'
const LINES = [
    'Use a sync app that keeps a real folder on this device and syncs it both ways. Tested with MEGA.',
    'Let it finish before you choose the folder, and before and after each Sync. Choosing too early can stop sync on all devices. Syncing too early can make you choose whose data to keep, and the rest is lost.',
    'This device never removes old sync data. A PC does. Without one, the folder keeps growing.',
]
const KEEP_OPEN = "Don't lock the screen or switch to another app until this finishes."
const OTHER_PAGES = 'Other pages of this app are fine.'

type Kind = HostScreen['kind']

async function screen<K extends Kind>(kind: K, after = 0): Promise<Extract<HostScreen, { kind: K }>> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind).toBe(kind)
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 10_000, interval: 5 })
    return hostState.screen as Extract<HostScreen, { kind: K }>
}

const press = (held: { readonly id: number }, answer: ScreenAnswer): void => answerScreen(held.id, answer)

const done: SyncResult = {
    kind: 'done',
    did: {
        action: 'pushed', resumed: false, pulled: null, notice: null, omitted: [], omittedUnits: [], superseding: null, held: [], repair: null,
        sweep: null, ownGap: false,
    },
}

interface Options {
    readonly state?: SyncFolderStatus['state']
    readonly paired?: boolean
    readonly begin?: InitBeginState
    readonly overlap?: boolean
    readonly run?: (input: SyncRunInput) => Promise<SyncResult>
}

function rig(options: Options = {}) {
    const paired = options.paired ?? false
    let state = options.state ?? 'none'
    const calls: string[] = []
    const ports: FlowPorts = {
        folder: {
            status: async () => ({
                state, label: state === 'bound' ? 'sync' : null, driveRoot: false, running: false, paired,
                name: paired ? 'Office' : null, hostName: 'Tablet', tag: 'abcdefgh',
            }),
            pick: async () => {
                calls.push('pick')
                if (options.begin === undefined) return { kind: 'cancelled' }
                state = 'bound'
                return { kind: 'picked', label: 'sync', overlap: options.overlap ?? false, pageReach: false, driveRoot: false }
            },
            forget: async () => {
                calls.push('forget')
                state = 'none'
            },
            setName: async () => ({ saved: true }),
            saveRemoved: async () => 'empty',
        },
        slots: {
            initBegin: async () => {
                calls.push('initBegin')
                return { state: options.begin ?? 'markerOk', folderId: 'f'.repeat(26), slotId: 'e'.repeat(25) + 's' }
            },
        } as unknown as SyncNative,
        session: {} as unknown as FlowPorts['session'],
        init: async () => { throw new Error('no commit here') },
        deps: async own => ({
            watch: own.watch, device: own.device, onLowSpace: own.onLowSpace, askUnsaved: own.askUnsaved,
        }) as unknown as Awaited<ReturnType<FlowPorts['deps']>>,
        run: options.run ?? (async () => { throw new Error('no Sync here') }),
        check: async () => { throw new Error('no Check here') },
        cleanList: async () => { throw new Error('no clean-up here') },
        cleanApply: async () => { throw new Error('no clean-up here') },
        rewrap: async () => { throw new Error('no password change here') },
        landed: () => false,
        flush: async () => { },
        finishLanded: async () => { },
        askPassword: async () => PASSWORD,
        restart: async () => { },
        writer: 'test',
        formats: { time: ms => `<${ms}>`, size: bytes => `${bytes} B` },
    }
    return { calls, flow: createSyncFlow(async () => ports) }
}

/** Answers Cancel on the warning and lets the press end; a folder call instead of the end fails at once. */
async function cancel(shown: { readonly id: number }, run: Promise<void>, calls: readonly string[]): Promise<void> {
    let ended = false
    void run.then(() => { ended = true })
    press(shown, { kind: 'prompt', confirmed: false })
    await vi.waitFor(() => expect(ended || calls.length > 0).toBe(true), { timeout: 10_000, interval: 5 })
    expect(calls).toEqual([])
    await run
}

/** Waits until the press reaches a screen or calls the folder. */
async function started(calls: readonly string[]): Promise<void> {
    await vi.waitFor(() => expect(hostState.screen !== null || calls.length > 0).toBe(true), { timeout: 10_000, interval: 5 })
}

async function warning(): Promise<Extract<HostScreen, { kind: 'low-space' }>> {
    const shown = await screen('low-space')
    expect(shown.prompt.title).toBe(TITLE)
    expect(shown.prompt.lines).toEqual(LINES)
    expect([shown.prompt.confirm, shown.prompt.danger, shown.behind]).toEqual(['Choose a folder', false, null])
    return shown
}

afterEach(() => {
    box.android = true
    resetHostStateForTests()
    resetTaskHostForTests()
    vi.restoreAllMocks()
})

describe('the warning before a phone chooses a folder', () => {
    test('T3 it is on screen before the folder is touched, and Cancel ends the press with nothing done', async () => {
        const r = rig({ begin: 'fresh' })
        const run = r.flow.press()
        await started(r.calls)
        expect(r.calls).toEqual([])
        await cancel(await warning(), run, r.calls)
        expect(hostState.screen).toBeNull()
    })

    test('T3 the way in through the action of a message shows it too', async () => {
        const r = rig({ begin: 'fresh' })
        const run = r.flow.check()
        press(await screen('message'), { kind: 'ok' })
        await vi.waitFor(() => expect(hostState.screen?.kind === 'low-space' || r.calls.length > 0).toBe(true), { timeout: 10_000, interval: 5 })
        expect(r.calls).toEqual([])
        await cancel(await warning(), run, r.calls)
    })

    test('T4 accepted, the folder is picked and the set-up form follows', async () => {
        const r = rig({ begin: 'fresh' })
        const run = r.flow.press()
        await started(r.calls)
        press(await warning(), { kind: 'prompt', confirmed: true })
        const form = await screen('setup')
        expect(r.calls).toEqual(['pick', 'initBegin'])
        press(form, { kind: 'cancel' })
        await run
    })

    test('with no sync folder before, Cancel at the warning of an overlapping folder forgets it', async () => {
        const r = rig({ begin: 'fresh', overlap: true })
        const run = r.flow.press()
        press(await warning(), { kind: 'prompt', confirmed: true })
        press(await screen('pick-warning'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'forget'])
        expect(hostState.screen).toBeNull()
    })

    test.each([
        ['a folder chosen before', { state: 'bound' }],
        ['a record that cannot be read', { state: 'unreadable' }],
    ] as const)('T5 %s: no warning', async (_name, held) => {
        const r = rig(held)
        const run = r.flow.chooseFolder()
        await started(r.calls)
        expect(hostState.screen).toBeNull()
        expect(r.calls).toEqual(['pick'])
        await run
    })

    test('T6 on a PC the folder is picked at once', async () => {
        box.android = false
        const r = rig()
        const run = r.flow.press()
        await started(r.calls)
        expect(hostState.screen).toBeNull()
        expect(r.calls).toEqual(['pick'])
        await run
    })
})

// ---------------------------------------------------------------- the line under the card

/** Holds the scripted run at a point until the test lets it go. */
function gate(): { wait: Promise<void>, go: () => void, reached: Promise<void>, arrive: () => void } {
    let go = () => { }
    let arrive = () => { }
    const wait = new Promise<void>(resolve => { go = resolve })
    const reached = new Promise<void>(resolve => { arrive = resolve })
    return { wait, go, reached, arrive }
}

describe('the line under the card of a Sync on a phone', () => {
    test.each([true, false])('T7 phone %s: the first sentence always, the second exactly with the background button', async android => {
        box.android = android
        const held = Array.from({ length: 6 }, gate)
        const at = async (i: number) => { held[i].arrive(); await held[i].wait }
        const r = rig({
            state: 'bound', paired: true,
            run: async input => {
                const watch = input.deps.watch!
                await at(0)
                await watch.phase('check')
                await input.deps.onLowSpace!(10, 5)
                await at(1)
                await watch.phase('upload')
                await at(2)
                await (input.deps as SyncRunInput['deps'] & { askUnsaved: () => Promise<boolean> }).askUnsaved()
                await at(3)
                await watch.phase('publish')
                await at(4)
                return done
            },
        })
        const run = r.flow.press()
        const seen: (boolean | undefined)[] = []
        const look = () => {
            const view = taskHostView()!
            const expected = view.background === true ? `${KEEP_OPEN} ${OTHER_PAGES}` : KEEP_OPEN
            expect(view.subtitle).toBe(android ? expected : undefined)
            seen.push(view.background)
        }
        await held[0].reached
        look()
        held[0].go()
        press(await screen('low-space'), { kind: 'prompt', confirmed: true })
        await held[1].reached
        look()
        held[1].go()
        await held[2].reached
        look()
        held[2].go()
        press(await screen('unsaved'), { kind: 'prompt', confirmed: true })
        await held[3].reached
        look()
        held[3].go()
        await held[4].reached
        look()
        held[4].go()
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(seen).toEqual([undefined, undefined, true, true, true])
    })
})
