/**
 * The set-up of a sync folder through the flow (#410 S7, T1-SETUP): a fake folder and fake slots behind the real
 * `initFolder`, and a scripted run. A fake host presses the buttons of `hostState`. Nothing is written to the folder before
 * the person confirmed the set-up. Synthetic data only. Guards: nothing here exists without the flow.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { language } from '../../../lang'
import { initFolder } from '../../drive/sync/syncKeys'
import type {
    InitBeginState, InitCommitState, PickResult, SyncFolderStatus, SyncNative,
} from '../../drive/sync/syncNative'
import { SyncNativeError } from '../../drive/sync/syncNative'
import type { SyncResult, SyncRunInput } from '../../drive/sync/syncRun'
import { resetTaskHostForTests, taskShown } from '../../alertTask.svelte'
import { createSyncFlow, type FlowPorts } from '../flow.svelte'
import { answerScreen, hostState, resetHostStateForTests, type HostScreen, type ScreenAnswer } from '../hostState.svelte'
import { cleanPcName } from '../setup'
import { folderText } from '../texts'

vi.setConfig({ testTimeout: 30_000 })

const PASSWORD = 'correct horse'

type Kind = HostScreen['kind']

async function screen<K extends Kind>(kind: K, after = 0): Promise<Extract<HostScreen, { kind: K }>> {
    await vi.waitFor(() => {
        expect(hostState.screen?.kind).toBe(kind)
        expect(hostState.screen!.id).toBeGreaterThan(after)
    }, { timeout: 10_000, interval: 5 })
    return hostState.screen as Extract<HostScreen, { kind: K }>
}

const press = (held: { readonly id: number }, answer: ScreenAnswer): void => answerScreen(held.id, answer)
const submit = (held: { readonly id: number }, name: string, password = PASSWORD): void => press(held, { kind: 'setup', name, password })

interface Folder {
    state: SyncFolderStatus['state']
    paired: boolean
    name: string | null
    running: boolean
    begin: InitBeginState
    commit: InitCommitState
    /** What `setName` answers once the folder is paired. */
    saves: boolean
    picks: (PickResult | Error)[]
    /** What `forget` throws instead of forgetting. */
    forgetFails: Error | null
}

function rig(patch: Partial<Folder> = {}, results: SyncResult[] = []) {
    const folder: Folder = {
        state: 'none', paired: false, name: null, running: false, begin: 'fresh', commit: 'created', saves: true,
        picks: [{ kind: 'picked', label: 'sync', overlap: false, pageReach: false, driveRoot: false }],
        forgetFails: null,
        ...patch,
    }
    const calls: string[] = []
    const runs: { readonly password: string, readonly label: string }[] = []
    const prompts: string[] = []
    const typed = [PASSWORD]
    const slots: SyncNative = {
        slotsList: async () => { throw new Error('not in set-up') },
        initBegin: async () => {
            calls.push('initBegin')
            return folder.begin === 'fresh'
                ? { state: 'fresh', folderId: 'f'.repeat(26), slotId: 'e'.repeat(25) + 's' }
                : { state: folder.begin, folderId: null, slotId: null }
        },
        initCommit: async () => {
            calls.push('initCommit')
            return { state: folder.commit }
        },
        slotPublish: async () => { throw new Error('not in set-up') },
        slotsPrune: async () => { throw new Error('not in set-up') },
    }
    const ports: FlowPorts = {
        folder: {
            status: async () => ({
                state: folder.state, label: folder.state === 'bound' ? 'sync' : null, driveRoot: false, running: folder.running,
                paired: folder.paired, name: folder.name, hostName: 'DESKTOP-1', tag: 'abcdefgh',
            }),
            pick: async () => {
                calls.push('pick')
                const next = folder.picks.shift() ?? { kind: 'cancelled' as const }
                if (next instanceof Error) {
                    throw next
                }
                if (next.kind === 'picked') {
                    folder.state = 'bound'
                }
                return next
            },
            forget: async () => {
                calls.push('forget')
                if (folder.forgetFails !== null) {
                    throw folder.forgetFails
                }
                folder.state = 'none'
            },
            setName: async name => {
                calls.push(`setName:${name}`)
                if (folder.paired && folder.saves) {
                    folder.name = name
                    return { saved: true }
                }
                return { saved: false }
            },
            saveRemoved: async () => 'empty',
        },
        slots,
        session: {} as unknown as FlowPorts['session'],
        init: (native, password) => initFolder(native, password, { kdf: async (held, salt) => sha256(Uint8Array.from([...held, ...salt])) }),
        deps: async own => ({ watch: own.watch, device: own.device }) as unknown as Awaited<ReturnType<FlowPorts['deps']>>,
        run: async (input: SyncRunInput) => {
            calls.push('run')
            runs.push({ password: new TextDecoder().decode(input.password), label: input.deps.device.label })
            folder.paired = true
            await input.deps.watch!.phase('check')
            return results.shift() ?? {
                kind: 'done',
                did: {
                    action: 'pushed', resumed: false, pulled: null, notice: null, omitted: [], omittedUnits: [], superseding: null, held: [], repair: null,
                    sweep: null, ownGap: false,
                },
            }
        },
        check: async () => { throw new Error('no Check here') },
        cleanList: async () => { throw new Error('no clean-up here') },
        cleanApply: async () => { throw new Error('no clean-up here') },
        rewrap: async () => { throw new Error('no password change here') },
        landed: () => false,
        flush: async () => { },
        finishLanded: async () => { },
        askPassword: async prompt => {
            prompts.push(prompt)
            return typed[0]
        },
        restart: async () => { },
        writer: 'test',
        formats: { time: ms => `<${ms}>`, size: bytes => `${bytes} B` },
    }
    return { folder, calls, runs, prompts, flow: createSyncFlow(async () => ports) }
}

afterEach(() => {
    resetHostStateForTests()
    resetTaskHostForTests()
    vi.restoreAllMocks()
})

describe('T1-SETUP: from an empty folder', () => {
    test('nothing is written before the confirm, and the name is prefilled and saved at the first check', async () => {
        const said: unknown[] = []
        for (const method of ['log', 'warn', 'error'] as const) {
            vi.spyOn(console, method).mockImplementation((...args: unknown[]) => { said.push(...args) })
        }
        const r = rig()
        const run = r.flow.press()
        const form = await screen('setup')
        expect([form.mode, form.folderLabel, form.problem, hostState.draft.name]).toEqual(['new', 'sync', null, 'DESKTOP-1'])
        expect(r.calls).toEqual(['pick', 'initBegin'])
        expect(taskShown()).toBe(true)
        submit(form, '  Office  ')
        const result = await screen('result')
        expect(r.calls).toEqual(['pick', 'initBegin', 'initBegin', 'initCommit', 'run', 'setName:Office'])
        expect(r.runs).toEqual([{ password: PASSWORD, label: 'Office' }])
        expect(r.folder.name).toBe('Office')
        expect(r.prompts).toEqual([])
        expect(JSON.stringify([result, hostState.draft, hostState.lastResult, said])).not.toContain(PASSWORD)
        expect(taskShown()).toBe(false)
        press(result, { kind: 'ok' })
        await run
    })

    test('a form that is canceled writes nothing, and the next press finishes the set-up without a pick', async () => {
        const r = rig()
        const run = r.flow.press()
        press(await screen('setup'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'initBegin'])
        expect(taskShown()).toBe(false)

        const again = r.flow.press()
        const form = await screen('setup')
        expect(form.mode).toBe('new')
        expect(r.calls).toEqual(['pick', 'initBegin', 'initBegin'])
        press(form, { kind: 'cancel' })
        await again
    })

    test.each([
        ['an empty name', '   '],
        ['a name of 65 characters', 'n'.repeat(65)],
        ['a name with a control character', 'a\u0007b'],
    ])('%s keeps the form open with the typed text', async (_name, typed) => {
        const r = rig()
        const run = r.flow.press()
        const first = await screen('setup')
        submit(first, typed)
        const second = await screen('setup', first.id)
        expect([second.problem, hostState.draft.name]).toEqual(['name', typed])
        expect(r.calls).toEqual(['pick', 'initBegin'])
        press(second, { kind: 'cancel' })
        await run
    })

    test('a password the format cannot use keeps the form open', async () => {
        const r = rig()
        const run = r.flow.press()
        const first = await screen('setup')
        submit(first, 'Office', '')
        const second = await screen('setup', first.id)
        expect(second.problem).toBe('password')
        press(second, { kind: 'cancel' })
        await run
    })

    test('a commit that finds a folder already there goes on as a join', async () => {
        const r = rig({ commit: 'joinExisting' })
        const run = r.flow.press()
        submit(await screen('setup'), 'Office')
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(r.runs).toHaveLength(1)
    })

    test.each([
        ['leftoverData', language.syncFolder.folder.leftoverData],
        ['markerNewer', language.syncFolder.folder.markerNewer],
        ['markerDamaged', language.syncFolder.folder.markerDamaged],
    ] as const)('a commit that answers %s ends in its message, with nothing run', async (commit, text) => {
        const r = rig({ commit })
        const run = r.flow.press()
        submit(await screen('setup'), 'Office')
        const shown = await screen('message')
        expect(shown.text).toBe(text)
        expect(r.runs).toEqual([])
        press(shown, { kind: 'ok' })
        await run
    })
})

describe('T1-SETUP: a folder that already holds something', () => {
    test('an existing folder asks to join with the password once, and creates nothing', async () => {
        const r = rig({ begin: 'markerOk' })
        const run = r.flow.press()
        const form = await screen('setup')
        expect(form.mode).toBe('join')
        submit(form, 'Office')
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(r.calls).not.toContain('initCommit')
        expect(r.runs).toEqual([{ password: PASSWORD, label: 'Office' }])
        expect(r.prompts).toEqual([])
    })

    test.each([
        ['leftoverData', language.syncFolder.folder.leftoverData],
        ['markerNewer', language.syncFolder.folder.markerNewer],
        ['markerDamaged', language.syncFolder.folder.markerDamaged],
    ] as const)('%s asks for nothing and writes nothing', async (begin, text) => {
        const r = rig({ begin })
        const run = r.flow.press()
        const shown = await screen('message')
        expect(shown.text).toBe(text)
        press(shown, { kind: 'ok' })
        await run
        expect(r.calls).toEqual(['pick', 'initBegin'])
    })
})

describe('the PC name', () => {
    test('a name that was not saved is asked again at the next press, then the password', async () => {
        const r = rig({ saves: false })
        const run = r.flow.press()
        submit(await screen('setup'), 'Office')
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(r.folder.name).toBeNull()

        const next = r.flow.press()
        const form = await screen('setup')
        expect(form.mode).toBe('name')
        r.folder.saves = true
        submit(form, 'Office 2', '')
        press(await screen('result'), { kind: 'ok' })
        await next
        expect(r.prompts).toEqual([language.syncFolder.setup.passwordPrompt])
        expect(r.runs[1]).toEqual({ password: PASSWORD, label: 'Office 2' })
        expect(r.folder.name).toBe('Office 2')
    })

    test('a saved name asks for the password alone', async () => {
        const r = rig({ state: 'bound', paired: true, name: 'Office' })
        const run = r.flow.press()
        press(await screen('result'), { kind: 'ok' })
        await run
        expect(r.calls).toEqual(['run'])
        expect(r.prompts).toEqual([language.syncFolder.setup.passwordPrompt])
    })

    test('the rule is trimmed, 1 to 64 characters, without control characters', () => {
        expect(cleanPcName('  a  ')).toBe('a')
        expect(cleanPcName('n'.repeat(64))).toBe('n'.repeat(64))
        expect(cleanPcName('😀'.repeat(64))).toBe('😀'.repeat(64))
        expect(cleanPcName('n'.repeat(65))).toBeNull()
        expect(cleanPcName('')).toBeNull()
        expect(cleanPcName('a\tb')).toBeNull()
        expect(cleanPcName('a\u0085b')).toBeNull()
    })
})

describe('the pick', () => {
    const picked = (flags: Partial<Extract<PickResult, { kind: 'picked' }>>): PickResult =>
        ({ kind: 'picked', label: 'sync', overlap: false, pageReach: false, driveRoot: false, ...flags })

    test('the flags show their warnings, and Choose another picks again', async () => {
        const r = rig({ picks: [picked({ driveRoot: true, overlap: true, pageReach: true }), picked({ overlap: true })] })
        const run = r.flow.press()
        const first = await screen('pick-warning')
        const overlap = [language.syncFolder.folder.overlap, language.syncFolder.folder.overlapTools]
        expect(first.warnings).toEqual([language.syncFolder.folder.driveRoot, ...overlap, language.syncFolder.folder.pageReach])
        press(first, { kind: 'warning', choice: 'another' })
        const second = await screen('pick-warning', first.id)
        expect(second.warnings).toEqual(overlap)
        press(second, { kind: 'warning', choice: 'continue' })
        press(await screen('setup'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'pick', 'initBegin'])
    })

    test.each(['driveRoot', 'overlap', 'pageReach'] as const)(
        'with no sync folder before, Cancel at the %s warning forgets the chosen folder and looks into nothing', async flag => {
            const r = rig({ picks: [picked({ [flag]: true })] })
            const run = r.flow.press()
            press(await screen('pick-warning'), { kind: 'cancel' })
            await run
            expect(r.calls).toEqual(['pick', 'forget'])
            expect(r.folder.state).toBe('none')
            expect(hostState.screen).toBeNull()
            expect(taskShown()).toBe(false)
        })

    test('with no sync folder before, Choose another and a canceled picker forget the folder that was turned down', async () => {
        const r = rig({ picks: [picked({ overlap: true })] })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        await run
        expect(r.calls).toEqual(['pick', 'pick', 'forget'])
        expect(r.folder.state).toBe('none')
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('with no sync folder before, a refusal after Choose another forgets the folder that was turned down and says why', async () => {
        const r = rig({ picks: [picked({ overlap: true }), new SyncNativeError('app-data')] })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        const shown = await screen('message')
        expect(shown.text).toBe(language.syncFolder.folder.insideAppData)
        expect(r.calls).toEqual(['pick', 'pick', 'forget'])
        expect(r.folder.state).toBe('none')
        expect(taskShown()).toBe(false)
        press(shown, { kind: 'ok' })
        await run
    })

    test('with no sync folder before, Cancel at the warning of a second folder forgets that one', async () => {
        const r = rig({ picks: [picked({ overlap: true }), picked({ driveRoot: true })] })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        const second = await screen('pick-warning')
        expect(second.warnings).toEqual([language.syncFolder.folder.driveRoot])
        press(second, { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'pick', 'forget'])
        expect(r.folder.state).toBe('none')
    })

    test('a refusal after Choose another whose forget fails shows that failure and leaves the folder chosen', async () => {
        const r = rig({ picks: [picked({ overlap: true }), new SyncNativeError('app-data')], forgetFails: new SyncNativeError('io') })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        const shown = await screen('message')
        expect(shown.text).toBe(folderText('io'))
        expect(r.calls).toEqual(['pick', 'pick', 'forget'])
        expect(r.folder.state).toBe('bound')
        press(shown, { kind: 'ok' })
        await run
    })

    const held = [
        ['a folder that is set up', { state: 'bound', paired: true, name: 'Office' }],
        ['a folder that is not set up', { state: 'bound' }],
        ['settings that cannot be read', { state: 'unreadable' }],
    ] as const

    test.each(held)('%s before the press: Cancel at a warning forgets nothing', async (_name, start) => {
        const r = rig({ ...start, picks: [picked({ overlap: true })] })
        const run = r.flow.chooseFolder()
        press(await screen('pick-warning'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick'])
        expect(r.folder.state).toBe('bound')
    })

    test.each(held)('%s before the press: Choose another and a canceled picker forget nothing', async (_name, start) => {
        const r = rig({ ...start, picks: [picked({ overlap: true })] })
        const run = r.flow.chooseFolder()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        await run
        expect(r.calls).toEqual(['pick', 'pick'])
        expect(r.folder.state).toBe('bound')
    })

    test.each(held)('%s before the press: a refusal after Choose another forgets nothing', async (_name, start) => {
        const r = rig({ ...start, picks: [picked({ overlap: true }), new SyncNativeError('app-data')] })
        const run = r.flow.chooseFolder()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        const shown = await screen('message')
        press(shown, { kind: 'ok' })
        await run
        expect(r.calls).toEqual(['pick', 'pick'])
        expect(r.folder.state).toBe('bound')
    })

    test('a refusal at the first try forgets nothing', async () => {
        const r = rig({ picks: [new SyncNativeError('app-data')] })
        const run = r.flow.press()
        press(await screen('message'), { kind: 'ok' })
        await run
        expect(r.calls).toEqual(['pick'])
    })

    test('Continue and a canceled set-up form keep the chosen folder', async () => {
        const r = rig({ picks: [picked({ overlap: true })] })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'continue' })
        press(await screen('setup'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'initBegin'])
        expect(r.folder.state).toBe('bound')
    })

    test('Choose another, a folder without a warning and a canceled set-up form keep that folder', async () => {
        const r = rig({ picks: [picked({ overlap: true }), picked({})] })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'warning', choice: 'another' })
        press(await screen('setup'), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['pick', 'pick', 'initBegin'])
        expect(r.folder.state).toBe('bound')
    })

    test('a forget that fails says so and leaves the folder chosen', async () => {
        const r = rig({ picks: [picked({ driveRoot: true })], forgetFails: new SyncNativeError('io') })
        const run = r.flow.press()
        press(await screen('pick-warning'), { kind: 'cancel' })
        const shown = await screen('message')
        expect(shown.text).toBe(folderText('io'))
        expect(r.calls).toEqual(['pick', 'forget'])
        expect(r.folder.state).toBe('bound')
        expect(taskShown()).toBe(false)
        press(shown, { kind: 'ok' })
        await run
    })

    test('a canceled pick ends with no screen', async () => {
        const r = rig({ picks: [] })
        await r.flow.press()
        expect(r.calls).toEqual(['pick'])
        expect(hostState.screen).toBeNull()
        expect(taskShown()).toBe(false)
    })

    test('a refusal shows the folder text', async () => {
        const r = rig({ picks: [new SyncNativeError('app-data')] })
        const run = r.flow.press()
        const shown = await screen('message')
        expect(shown.text).toBe(language.syncFolder.folder.insideAppData)
        expect(taskShown()).toBe(false)
        press(shown, { kind: 'ok' })
        await run
    })

    test('Choose another folder picks even when a folder is set up', async () => {
        const r = rig({ state: 'bound', paired: true, name: 'Office', picks: [] })
        await r.flow.chooseFolder()
        expect(r.calls).toEqual(['pick'])
    })

    test('a stop that has no folder offers to choose one', async () => {
        const r = rig({ state: 'bound', paired: true, name: 'Office' }, [{ kind: 'stopped', stop: { code: 'not-bound' } }])
        const run = r.flow.press()
        const shown = await screen('message')
        expect(shown.action).toBe('choose-folder')
        press(shown, { kind: 'ok' })
        press(await screen('setup', shown.id), { kind: 'cancel' })
        await run
        expect(r.calls).toEqual(['run', 'pick', 'initBegin'])
    })
})

describe('a folder that cannot be used', () => {
    test.each([
        ['unreadable', language.syncFolder.folder.unreadable],
        ['newer', language.syncFolder.folder.newerSettings],
    ] as const)('status %s shows its text and nothing else', async (state, text) => {
        const r = rig({ state })
        const run = r.flow.press()
        const shown = await screen('message')
        expect(shown.text).toBe(text)
        press(shown, { kind: 'ok' })
        await run
        expect(r.calls).toEqual([])
    })

    test('a run already on the folder is busy', async () => {
        const r = rig({ state: 'bound', paired: true, name: 'Office', running: true })
        const run = r.flow.press()
        const shown = await screen('message')
        expect(shown.text).toBe(language.syncFolder.stop.busy)
        press(shown, { kind: 'ok' })
        await run
        expect(r.calls).toEqual([])
    })
})
