// @vitest-environment happy-dom
/**
 * The grant client over the real folder wire fake (D1-2a): the page reset that fails closed, the gates of the one
 * authority call, the platform guards, the boot reconcile and the delete step's own behaviour. The native side is proved by
 * its own tests; replies here use the shapes the native serializers produce (camelCase, kebab-case kinds).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { WireOs } from '../../../../storage/tests/tauriWireFake'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { assistantDeleteStepsInOrder, resetAssistantDeleteSteps } from '../../../utility/assistants/assistantDeleteSteps'
import { clearAssistantDeleting, markAssistantDeleting } from '../../../utility/assistants/assistantModel'
import { bindFolder, clearFolderConsentForRestore, getFolderConsent, resetFolderConsentForTests, unbindFolder } from '../folderConsent'
import {
    ensureFolderPageReset, folderGrantsAtBoot, listFolderGrants, openFolderRun, reconcileFolderGrantsAtBoot, registerFolderGrantsDeleteStep,
    resetFolderGrantsForTests, revokeAllFolderGrants, revokeFolderGrantsOfSubject, sealFolderGrants,
} from '../folderGrants'
import { defaultFolderReply, installFolderWire, RejectWith, type FolderWire } from './folderWire'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, db: { db: {} as Record<string, unknown> } }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: h.db, selIdState: { selId: 0 } }))

const X = 'C:\\work\\x'
const A1 = { kind: 'assistant', id: 'a1' } as const
const record = (id: string) => ({ v: 1, id, presetId: 'p1' })

let store: MemoryByteStore
let fw: FolderWire

function grantView(id: string, kind: 'assistant' | 'utility-task', subjectId: string) {
    return { id, subject: { kind, id: subjectId }, label: 'l', canon: X, rights: ['read'], duration: 'remembered', state: 'ok', at: 1 }
}

type Replies = Partial<Record<string, unknown>>
let replies: Replies

function install(os: WireOs = 'windows'): void {
    fw?.uninstall()
    fw = installFolderWire(os)
    fw.reply = (cmd, args) => {
        const set = replies[cmd]
        if (set !== undefined) {
            return typeof set === 'function' ? (set as (a: unknown) => unknown)(args) : set
        }
        switch (cmd) {
            case 'folder_grants_list': return { grants: [], store: 'loaded' }
            case 'folder_grants_revoke_subject': return { revoked: 1, kept: true }
            case 'folder_run_open': return { run: 'r1', handles: [], refused: [] }
            default: return defaultFolderReply(cmd)
        }
    }
}

const setAssistants = (value: unknown) => { h.db.db.utilityAssistants = value }

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    replies = {}
    resetFolderConsentForTests()
    resetFolderGrantsForTests()
    resetAssistantDeleteSteps()
    resetPageStorageModeForTests()
    h.db.db = {}
    setAssistants([record('a1')])
    install('windows')
    setPageStorageMode({ kind: 'store2' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    resetAssistantDeleteSteps()
    clearAssistantDeleting('a1')
    vi.restoreAllMocks()
})

describe('the page reset fails closed (F1 to F7)', () => {
    test('F1 page_reset_runs_once_before_first_grant_call', async () => {
        expect((await openFolderRun(A1, [])).ok).toBe(true)
        expect((await openFolderRun(A1, [])).ok).toBe(true)

        expect(fw.names()).toEqual(['folder_page_reset', 'folder_run_open', 'folder_run_open'])
    })

    test('F2 failed_page_reset_refuses_run_open_without_native_call', async () => {
        replies.folder_page_reset = new RejectWith('io')

        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'io' })

        expect(fw.names()).toEqual(['folder_page_reset'])
    })

    test('F3 failed_page_reset_is_retried_on_next_grant_call', async () => {
        let resets = 0
        replies.folder_page_reset = () => (++resets === 1 ? new RejectWith('io') : {})

        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'io' })
        expect((await openFolderRun(A1, [])).ok).toBe(true)

        expect(fw.names()).toEqual(['folder_page_reset', 'folder_page_reset', 'folder_run_open'])
    })

    test('F4 failed_page_reset_leaves_workspace_bindings_working', async () => {
        replies.folder_page_reset = new RejectWith('io')
        await openFolderRun(A1, [])

        expect(await bindFolder('w1', X)).toEqual({ ok: true, persisted: true })
        expect(await getFolderConsent('w1')).toBe(X)
        expect(await unbindFolder('w1')).toEqual({ ok: true, persisted: true })

        expect(fw.names().filter((name) => name === 'folder_page_reset')).toHaveLength(1)
    })

    test('F5 boot_reset_only_on_desktop_store2', async () => {
        await folderGrantsAtBoot()
        expect(fw.names().filter((name) => name === 'folder_page_reset')).toHaveLength(1)

        for (const [os, mode] of [['android', { kind: 'store2' }], ['windows', { kind: 'unset' }]] as const) {
            resetFolderGrantsForTests()
            install(os)
            setPageStorageMode(mode)
            await folderGrantsAtBoot()
            expect(fw.calls, os + mode.kind).toEqual([])
        }
    })

    test('F6 concurrent_grant_calls_share_one_reset', async () => {
        let release: (value: unknown) => void = () => { }
        replies.folder_page_reset = new Promise((resolve) => { release = resolve })

        const first = openFolderRun(A1, [])
        const second = openFolderRun(A1, [])
        await vi.waitFor(() => expect(fw.names()).toEqual(['folder_page_reset']))
        release({})

        expect((await first).ok).toBe(true)
        expect((await second).ok).toBe(true)
        expect(fw.names()).toEqual(['folder_page_reset', 'folder_run_open', 'folder_run_open'])
    })

    test('F7 seal_refuses_run_open_and_is_rechecked_after_reset', async () => {
        let release: (value: unknown) => void = () => { }
        replies.folder_page_reset = new Promise((resolve) => { release = resolve })

        const running = openFolderRun(A1, [])
        await vi.waitFor(() => expect(fw.names()).toEqual(['folder_page_reset']))
        const unseal = sealFolderGrants()
        release({})

        expect(await running).toEqual({ ok: false, code: 'grant-expired' })
        expect(fw.names()).toEqual(['folder_page_reset'])
        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'grant-expired' })

        unseal()
        unseal()
        expect((await openFolderRun(A1, [])).ok).toBe(true)
        expect(fw.names()).toEqual(['folder_page_reset', 'folder_run_open'])
    })

    test('the run_open arguments and reply follow the native shapes', async () => {
        replies.folder_run_open = { run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['read'] }], refused: [{ grant: 'g2', code: 'root-missing' }] }

        const opened = await openFolderRun(A1, ['g1', 'g2'], true)

        expect(opened).toEqual({ ok: true, run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['read'] }], refused: [{ grant: 'g2', code: 'root-missing' }] })
        expect(fw.callsOf('folder_run_open')[0].args).toEqual({ subject: { kind: 'assistant', id: 'a1' }, grants: ['g1', 'g2'], undo: true })
        replies.folder_run_open = { run: 'r9' }
        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'io' })
    })
})

describe('nothing is sent off a desktop store2 page (OD1)', () => {
    const rows = [
        ['android + store2', 'android', { kind: 'store2' }],
        ['windows + unset', 'windows', { kind: 'unset' }],
        ['windows + read-only', 'windows', { kind: 'read-only' }],
    ] as const

    test.each(rows)('OD1 grant_wrappers_send_nothing_off_desktop_or_off_store2 (%s)', async (_name, os, mode) => {
        install(os)
        setPageStorageMode(mode as never)
        const unsupported = { ok: false, code: 'folder-unsupported' }

        expect(await revokeFolderGrantsOfSubject(A1)).toEqual(unsupported)
        expect(await listFolderGrants()).toEqual(unsupported)
        expect(await openFolderRun(A1, [])).toEqual(unsupported)
        expect(await ensureFolderPageReset()).toEqual(unsupported)

        expect(fw.calls).toEqual([])
    })

    test.each(['android'] as const)('revokeAllFolderGrants sends nothing off the desktop transport (%s)', async (os) => {
        install(os)

        expect(await revokeAllFolderGrants()).toEqual({ ok: false, code: 'folder-unsupported' })
        expect(fw.calls).toEqual([])
    })

    test('revokeAllFolderGrants follows the desktop transport, whatever the page mode', async () => {
        for (const mode of [{ kind: 'unset' }, { kind: 'read-only' }, { kind: 'store2' }] as const) {
            fw.calls.length = 0
            setPageStorageMode(mode as never)

            expect(await revokeAllFolderGrants()).toEqual({ ok: true })
            expect(fw.names()).toEqual(['folder_grants_revoke_all'])
        }
    })

    test('revokeAllFolderGrants answers the code of a rejection and io for a non-object reply', async () => {
        replies.folder_grants_revoke_all = new RejectWith('io')
        expect(await revokeAllFolderGrants()).toEqual({ ok: false, code: 'io' })
        replies.folder_grants_revoke_all = new RejectWith({ weird: true })
        expect(await revokeAllFolderGrants()).toEqual({ ok: false, code: 'io' })
        replies.folder_grants_revoke_all = null
        expect(await revokeAllFolderGrants()).toEqual({ ok: false, code: 'io' })
    })
})

describe('the boot reconcile (T5)', () => {
    const calls = (cmd: string) => fw.callsOf(cmd).map((call) => call.args)

    test('T5a boot_reconcile_revokes_absent_subjects', async () => {
        setAssistants([record('A')])
        replies.folder_grants_list = {
            grants: [grantView('g1', 'assistant', 'A'), grantView('g2', 'assistant', 'B'), grantView('g3', 'assistant', 'B'), grantView('g4', 'utility-task', 'U')],
            store: 'loaded',
        }

        expect(await reconcileFolderGrantsAtBoot(new Set(['A']), true)).toEqual({ revoked: 1 })

        expect(calls('folder_grants_revoke_subject')).toEqual([{ subject: { kind: 'assistant', id: 'B' } }])
    })

    test('T5a-boot folderGrantsAtBoot resets the page, then reconciles', async () => {
        setAssistants([record('A')])
        replies.folder_grants_list = { grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' }

        await folderGrantsAtBoot()

        expect(fw.names()).toEqual(['folder_page_reset', 'folder_grants_list', 'folder_grants_revoke_subject'])
    })

    test('T5a-boot a failed reset does not stop the reconcile, which only removes', async () => {
        setAssistants([record('A')])
        replies.folder_page_reset = new RejectWith('io')
        replies.folder_grants_list = { grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' }

        await folderGrantsAtBoot()

        expect(fw.names()).toEqual(['folder_page_reset', 'folder_grants_list', 'folder_grants_revoke_subject'])
    })

    test('T5a a failed revoke is logged and the loop goes on', async () => {
        replies.folder_grants_list = { grants: [grantView('g1', 'assistant', 'B'), grantView('g2', 'assistant', 'C')], store: 'loaded' }
        let count = 0
        replies.folder_grants_revoke_subject = () => (++count === 1 ? new RejectWith('io') : { revoked: 1, kept: false })

        expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), true)).toEqual({ revoked: 0 })

        expect(fw.callsOf('folder_grants_revoke_subject')).toHaveLength(2)
    })

    test('T5b boot_reconcile_skips_list_with_unreadable_entry', async () => {
        replies.folder_grants_list = { grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' }
        for (const stored of [[record('a1'), { junk: true }], [record('a1'), record('a1')]]) {
            setAssistants(stored)
            fw.calls.length = 0

            await folderGrantsAtBoot()

            expect(fw.names().filter((name) => name === 'folder_grants_revoke_subject')).toEqual([])
        }
        expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), false)).toEqual({ skipped: 'incomplete' })
    })

    test('T5c boot_reconcile_skips_degraded_load', async () => {
        replies.folder_grants_list = { grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' }
        setAssistants('not an array')
        await folderGrantsAtBoot()
        expect(fw.names()).not.toContain('folder_grants_revoke_subject')

        setAssistants([record('a1')])
        setPageStorageMode({ kind: 'read-only' } as never)
        fw.calls.length = 0
        expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), true)).toEqual({ skipped: 'unavailable' })
        expect(fw.calls).toEqual([])
    })

    test('T5d boot_reconcile_keeps_assistant_created_during_list', async () => {
        let release: (value: unknown) => void = () => { }
        replies.folder_grants_list = new Promise((resolve) => { release = resolve })

        const running = reconcileFolderGrantsAtBoot(new Set(['a1']), true)
        await vi.waitFor(() => expect(fw.names()).toEqual(['folder_grants_list']))
        setAssistants([record('a1'), record('B')])
        release({ grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' })

        expect(await running).toEqual({ revoked: 0 })
        expect(fw.names()).toEqual(['folder_grants_list'])
    })

    test('T5e boot_reconcile_skips_while_sealed_and_on_failed_list', async () => {
        const unseal = sealFolderGrants()
        expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), true)).toEqual({ skipped: 'sealed' })
        expect(fw.calls).toEqual([])
        unseal()

        replies.folder_grants_list = new RejectWith('io')
        expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), true)).toEqual({ skipped: 'list-failed' })

        for (const malformed of [{ grants: [{ id: 'g' }], store: 'loaded' }, { grants: [], store: 'future' }, { grants: 'x', store: 'loaded' }, null]) {
            replies.folder_grants_list = malformed
            expect(await reconcileFolderGrantsAtBoot(new Set(['a1']), true), JSON.stringify(malformed)).toEqual({ skipped: 'list-failed' })
        }
        expect(fw.names().filter((name) => name === 'folder_grants_revoke_subject')).toEqual([])
    })

    test('T5f boot_reconcile_rechecks_completeness_after_the_list', async () => {
        for (const replacement of ['not an array', [record('a1'), { junk: true }]]) {
            setAssistants([record('a1')])
            fw.calls.length = 0
            let release: (value: unknown) => void = () => { }
            replies.folder_grants_list = new Promise((resolve) => { release = resolve })

            const running = reconcileFolderGrantsAtBoot(new Set(['a1']), true)
            await vi.waitFor(() => expect(fw.names()).toEqual(['folder_grants_list']))
            setAssistants(replacement)
            release({ grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' })

            expect(await running).toEqual({ skipped: 'incomplete' })
            expect(fw.names()).toEqual(['folder_grants_list'])
        }
    })

    test('T5g boot_reconcile_rechecks_the_seal_after_the_list', async () => {
        let release: (value: unknown) => void = () => { }
        replies.folder_grants_list = new Promise((resolve) => { release = resolve })

        const running = reconcileFolderGrantsAtBoot(new Set(['a1']), true)
        await vi.waitFor(() => expect(fw.names()).toEqual(['folder_grants_list']))
        const unseal = sealFolderGrants()
        release({ grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' })

        expect(await running).toEqual({ skipped: 'sealed' })
        expect(fw.names()).toEqual(['folder_grants_list'])
        unseal()
    })
})

describe('the delete step (T6)', () => {
    test('T6c grants_step_invalidate_is_sync_idempotent_without_native_call', () => {
        registerFolderGrantsDeleteStep()
        const step = assistantDeleteStepsInOrder().find((held) => held.key === 'grants')!

        expect(step.invalidate('a1')).toBeUndefined()
        expect(step.invalidate('a1')).toBeUndefined()

        expect(fw.calls).toEqual([])
    })

    test('T6d run_open_refused_for_deleting_assistant', async () => {
        markAssistantDeleting('a1')

        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'grant-expired' })
        expect(await openFolderRun({ kind: 'assistant', id: 'never-existed' }, [])).toEqual({ ok: false, code: 'grant-expired' })

        expect(fw.calls).toEqual([])
    })

    test('a utility-task subject needs no assistant', async () => {
        expect((await openFolderRun({ kind: 'utility-task', id: 'u1' }, [])).ok).toBe(true)
    })

    test('T6e delete_step_registers_once_at_order_100_without_confirm_line', () => {
        registerFolderGrantsDeleteStep()
        registerFolderGrantsDeleteStep()

        const steps = assistantDeleteStepsInOrder()
        expect(steps.map((step) => [step.key, step.order])).toEqual([['grants', 100]])
        expect(steps[0].describe({ raw: null, index: 0, readable: true, id: 'a1', presetId: 'p1', name: null, memory: false })).toBeNull()

        resetAssistantDeleteSteps()
        registerFolderGrantsDeleteStep()
        expect(assistantDeleteStepsInOrder().map((step) => step.key)).toEqual(['grants'])
    })
})

describe('a grant revoke never narrows the allow set (T7a)', () => {
    test('T7a grant_revoke_never_narrows_allow_set', async () => {
        replies.folder_grants_list = { grants: [grantView('g2', 'assistant', 'B')], store: 'loaded' }

        await revokeAllFolderGrants()
        await revokeFolderGrantsOfSubject(A1)
        await listFolderGrants()
        await reconcileFolderGrantsAtBoot(new Set(['a1']), true)
        await folderGrantsAtBoot()
        await openFolderRun(A1, [])

        expect(fw.names().length).toBeGreaterThan(0)
        expect(fw.names().filter((name) => ['folder_retain', 'folder_forget', 'folder_forget_all', 'folder_pick'].includes(name))).toEqual([])
    })
})
describe('the restore clear seals the grant authority calls (T2s)', () => {
    const U1 = { kind: 'utility-task', id: 'u1' } as const

    test('T2s clear_in_flight_refuses_run_open_and_ok_keeps_it_refused_until_release', async () => {
        let release: (value: unknown) => void = () => { }
        replies.folder_grants_revoke_all = new Promise((resolve) => { release = resolve })

        const clearing = clearFolderConsentForRestore()
        await vi.waitFor(() => expect(fw.names()).toContain('folder_grants_revoke_all'))
        expect(await openFolderRun(U1, [])).toEqual({ ok: false, code: 'grant-expired' })
        release({})
        const result = await clearing

        expect(result.ok).toBe(true)
        expect(await openFolderRun(U1, [])).toEqual({ ok: false, code: 'grant-expired' })
        expect(fw.names()).not.toContain('folder_run_open')
        if (result.ok) {
            result.release()
        }
        expect((await openFolderRun(U1, [])).ok).toBe(true)
        expect(fw.names()).toContain('folder_run_open')
    })

    test('T2s failed_clear_releases_the_grants_seal', async () => {
        replies.folder_grants_revoke_all = new RejectWith('io')

        const result = await clearFolderConsentForRestore()

        expect(result).toEqual({ ok: false, detail: 'folder_grants_revoke_all: io' })
        expect((await openFolderRun(U1, [])).ok).toBe(true)
        expect(fw.names()).toContain('folder_run_open')
    })
})
