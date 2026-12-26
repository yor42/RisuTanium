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
    closeFolderRun, createFolderGrant, ensureFolderPageReset, folderGrantSubjectRunning, folderGrantsAtBoot, grantRunEntries, listFolderGrants, narrowFolderGrant, openFolderRun, openUndoRun,
    pickFolderGrant, reconcileFolderGrantsAtBoot, registerFolderGrantsDeleteStep, resetFolderGrantsForTests, revokeAllFolderGrants,
    revokeFolderGrant, revokeFolderGrantsOfSubject, sealFolderGrants, setFolderGrantRunProbe,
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
    return { id, subject: { kind, id: subjectId }, label: 'l', canon: X, rights: ['read'], duration: 'remembered', state: 'ok', at: 1, name: null, auto: null, always: { changes: false, delete: null } }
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

        const opened = await openFolderRun(A1, ['g1', 'g2'])

        expect(opened).toEqual({ ok: true, run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['read'], auto: null }], refused: [{ grant: 'g2', code: 'root-missing' }] })
        expect(fw.callsOf('folder_run_open')[0].args).toEqual({ subject: { kind: 'assistant', id: 'a1' }, grants: ['g1', 'g2'] })
        replies.folder_run_open = { run: 'r9' }
        expect(await openFolderRun(A1, [])).toEqual({ ok: false, code: 'io' })
    })

    test('E5 the run_open reply keeps the armed count of a handle, reads an absent one as unarmed and refuses a malformed one', async () => {
        replies.folder_run_open = { run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['create'], auto: 3 }, { grant: 'g2', handle: 'h2', rights: ['create'], auto: null }, { grant: 'g3', handle: 'h3', rights: ['create'] }], refused: [] }

        const opened = await openFolderRun(A1, ['g1', 'g2', 'g3'])

        expect(opened).toEqual({ ok: true, run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['create'], auto: 3 }, { grant: 'g2', handle: 'h2', rights: ['create'], auto: null }, { grant: 'g3', handle: 'h3', rights: ['create'], auto: null }], refused: [] })
        for (const malformed of ['3', -1, 1.5, true, {}]) {
            replies.folder_run_open = { run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['create'], auto: malformed }], refused: [] }
            expect(await openFolderRun(A1, ['g1']), JSON.stringify(malformed)).toEqual({ ok: false, code: 'io' })
        }
    })

    test('E-T8 entries_from_run_open_reply_carry_auto_count: the run entries keep the armed count of their handle and an unarmed handle gives null', async () => {
        const view = (id: string) => ({ ...grantView(id, 'assistant', 'a1'), rights: ['read', 'create'], duration: 'session' })
        replies.folder_grants_list = { grants: [view('g1'), view('g2'), view('g3')], store: 'loaded' }
        replies.folder_run_open = { run: 'r9', handles: [{ grant: 'g1', handle: 'h1', rights: ['read', 'create'], auto: 3 }, { grant: 'g2', handle: 'h2', rights: ['read', 'create'], auto: null }, { grant: 'g3', handle: 'h3', rights: ['read', 'create'] }], refused: [] }

        const listed = await listFolderGrants()
        const opened = await openFolderRun(A1, ['g1', 'g2', 'g3'])
        if (!listed.ok || !opened.ok) {
            throw new Error('the replies were not read')
        }
        const entries = await grantRunEntries(A1, opened.handles, listed.grants)

        expect(entries.map((entry) => [entry.grant, entry.auto])).toEqual([['g1', 3], ['g2', null], ['g3', null]])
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
        expect(steps[0].describe({ raw: null, index: 0, readable: true, id: 'a1', presetId: 'p1', name: null, memory: false, readsAppData: false, readsEpoch: '', persona: '', icon: '', states: new Map(), emotionMethod: 'off' })).toBeNull()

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

describe('the grant wrappers (D1-3a)', () => {
    const G1 = 'a'.repeat(32)
    const CLAIM = 'c'.repeat(32)
    const HANDLE = 'b'.repeat(32)
    const view = (rights: string[] = ['read']) => ({ ...grantView(G1, 'assistant', 'a1'), rights })
    const sentCalls = () => fw.calls.filter((call) => call.cmd !== 'folder_page_reset')

    test('W1 pick_parses_both_reply_shapes_and_refuses_others', async () => {
        replies.folder_grant_pick = { claim: CLAIM, canon: X, label: 'x' }
        expect(await pickFolderGrant(A1)).toEqual({ ok: true, cancelled: false, claim: CLAIM, canon: X, label: 'x' })
        replies.folder_grant_pick = { cancelled: true }
        expect(await pickFolderGrant(A1)).toEqual({ ok: true, cancelled: true })
        for (const malformed of [null, {}, { claim: CLAIM }, { claim: CLAIM, canon: X, label: 1 }, { cancelled: false }, [], 'x']) {
            replies.folder_grant_pick = malformed
            expect(await pickFolderGrant(A1), JSON.stringify(malformed)).toEqual({ ok: false, code: 'io' })
        }
    })

    test('W2 create_sends_claim_subject_rights_duration_and_run', async () => {
        replies.folder_grant_create = { grant: view(['read', 'create']), kept: true, handle: HANDLE }
        const created = await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read', 'create'], duration: 'session', run: 'r1' })
        expect(created).toEqual({ ok: true, grant: view(['read', 'create']), kept: true, handle: HANDLE })
        expect(fw.callsOf('folder_grant_create')[0].args).toEqual({ claim: CLAIM, subject: { kind: 'assistant', id: 'a1' }, rights: ['read', 'create'], duration: 'session', run: 'r1' })

        replies.folder_grant_create = { grant: view(), kept: false }
        const without = await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read'], duration: 'once' })
        expect(without).toEqual({ ok: true, grant: view(), kept: false })
        const args = fw.callsOf('folder_grant_create')[1].args as Record<string, unknown>
        expect('run' in args).toBe(false)
        expect('auto' in args).toBe(false)

        replies.folder_grant_create = { grant: view(['read', 'create']), kept: true }
        await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read', 'create'], duration: 'session', auto: { create: 7 } })
        expect(fw.callsOf('folder_grant_create')[2].args).toEqual({ claim: CLAIM, subject: { kind: 'assistant', id: 'a1' }, rights: ['read', 'create'], duration: 'session', auto: { create: 7 } })

        for (const malformed of [{ grant: view(), kept: true, handle: 5 }, { grant: view() }, { kept: true }, { grant: { id: 1 }, kept: true }, null]) {
            replies.folder_grant_create = malformed
            expect(await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read'], duration: 'once', run: 'r1' }), JSON.stringify(malformed)).toEqual({ ok: false, code: 'io' })
        }
    })

    test('W3 narrow_and_revoke_send_the_grant_and_parse_their_replies', async () => {
        replies.folder_grant_narrow = { grant: view(), kept: true }
        expect(await narrowFolderGrant(G1, ['read'])).toEqual({ ok: true, grant: view(), kept: true })
        expect(fw.callsOf('folder_grant_narrow')[0].args).toEqual({ grant: G1, rights: ['read'] })
        expect('auto' in (fw.callsOf('folder_grant_narrow')[0].args as Record<string, unknown>)).toBe(false)
        await narrowFolderGrant(G1, ['read', 'create'], 5)
        await narrowFolderGrant(G1, ['read', 'create'], 0)
        expect(fw.callsOf('folder_grant_narrow')[1].args).toEqual({ grant: G1, rights: ['read', 'create'], auto: 5 })
        expect(fw.callsOf('folder_grant_narrow')[2].args).toEqual({ grant: G1, rights: ['read', 'create'], auto: 0 })
        replies.folder_grant_narrow = { kept: true }
        expect(await narrowFolderGrant(G1, ['read'])).toEqual({ ok: false, code: 'io' })

        replies.folder_grant_revoke = { kept: false }
        expect(await revokeFolderGrant(G1)).toEqual({ ok: true, kept: false })
        expect(fw.callsOf('folder_grant_revoke')[0].args).toEqual({ grant: G1 })
        replies.folder_grant_revoke = { kept: 'no' }
        expect(await revokeFolderGrant(G1)).toEqual({ ok: false, code: 'io' })
    })

    test('W4 close_sends_the_run', async () => {
        expect(await closeFolderRun('r1')).toEqual({ ok: true })
        expect(fw.callsOf('folder_run_close')[0].args).toEqual({ run: 'r1' })
        replies.folder_run_close = null
        expect(await closeFolderRun('r1')).toEqual({ ok: false, code: 'io' })
    })

    test('W5 open_undo_run_is_a_one_grant_undo_open', async () => {
        replies.folder_run_open = { run: 'r9', handles: [{ grant: G1, handle: HANDLE, rights: ['read'] }], refused: [] }
        expect(await openUndoRun(A1, G1)).toEqual({ ok: true, run: 'r9', handles: [{ grant: G1, handle: HANDLE, rights: ['read'], auto: null }], refused: [] })
        expect(fw.callsOf('folder_run_open')[0].args).toEqual({ subject: { kind: 'assistant', id: 'a1' }, grants: [G1], undo: true })
    })

    test('W9 open_folder_run_never_sends_undo', async () => {
        const widened = openFolderRun as unknown as (subject: typeof A1, grants: string[], undo: boolean) => ReturnType<typeof openFolderRun>
        await widened(A1, ['g1'], true)
        const args = fw.callsOf('folder_run_open')[0].args as Record<string, unknown>
        expect('undo' in args).toBe(false)
    })

    test('W6 pick_create_run_and_undo_open_are_gated', async () => {
        const gated: [string, () => Promise<unknown>][] = [
            ['pick', () => pickFolderGrant(A1)],
            ['create', () => createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read'], duration: 'once' })],
            ['run', () => openFolderRun(A1, [G1])],
            ['undo', () => openUndoRun(A1, G1)],
        ]
        const unseal = sealFolderGrants()
        for (const [name, run] of gated) {
            expect(await run(), name).toEqual({ ok: false, code: 'grant-expired' })
        }
        unseal()
        markAssistantDeleting('a1')
        for (const [name, run] of gated) {
            expect(await run(), name).toEqual({ ok: false, code: 'grant-expired' })
        }
        clearAssistantDeleting('a1')
        expect(fw.calls).toEqual([])

        replies.folder_page_reset = new RejectWith('io')
        for (const [name, run] of gated) {
            expect(await run(), name).toEqual({ ok: false, code: 'io' })
        }
        expect(sentCalls()).toEqual([])
        expect(fw.names()).toEqual(['folder_page_reset', 'folder_page_reset', 'folder_page_reset', 'folder_page_reset'])
    })

    test('W7 removals_are_never_gated', async () => {
        const unseal = sealFolderGrants()
        markAssistantDeleting('a1')
        replies.folder_grant_narrow = { grant: view(), kept: true }
        replies.folder_grant_revoke = { kept: true }
        expect((await narrowFolderGrant(G1, ['read'])).ok).toBe(true)
        expect((await revokeFolderGrant(G1)).ok).toBe(true)
        expect((await closeFolderRun('r1')).ok).toBe(true)
        expect(fw.names()).toEqual(['folder_grant_narrow', 'folder_grant_revoke', 'folder_run_close'])
        unseal()
        clearAssistantDeleting('a1')

        for (const [os, mode] of [['android', { kind: 'store2' }], ['windows', { kind: 'unset' }]] as const) {
            install(os)
            setPageStorageMode(mode as never)
            const unsupported = { ok: false, code: 'folder-unsupported' }
            expect(await narrowFolderGrant(G1, ['read'])).toEqual(unsupported)
            expect(await revokeFolderGrant(G1)).toEqual(unsupported)
            expect(await closeFolderRun('r1')).toEqual(unsupported)
            expect(await pickFolderGrant(A1)).toEqual(unsupported)
            expect(await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read'], duration: 'once' })).toEqual(unsupported)
            expect(await openUndoRun(A1, G1)).toEqual(unsupported)
            expect(fw.calls, os).toEqual([])
        }
    })

    test('W8 grant_codes_pass_through_and_non_codes_are_io', async () => {
        for (const code of ['bad-handle', 'grant-expired', 'no-right', 'once-used', 'identity-changed', 'claim-gone', 'overlap', 'not-saved', 'run-limit', 'other-share', 'this-pc', 'wsl-folder', 'profile-share']) {
            replies.folder_grant_pick = new RejectWith(code)
            replies.folder_grant_create = new RejectWith(code)
            replies.folder_grant_narrow = new RejectWith(code)
            replies.folder_grant_revoke = new RejectWith(code)
            replies.folder_run_close = new RejectWith(code)
            replies.folder_run_open = new RejectWith(code)
            const expected = { ok: false, code }
            expect(await pickFolderGrant(A1), code).toEqual(expected)
            expect(await createFolderGrant({ claim: CLAIM, subject: A1, rights: ['read'], duration: 'once' }), code).toEqual(expected)
            expect(await narrowFolderGrant(G1, ['read']), code).toEqual(expected)
            expect(await revokeFolderGrant(G1), code).toEqual(expected)
            expect(await closeFolderRun('r1'), code).toEqual(expected)
            expect(await openUndoRun(A1, G1), code).toEqual(expected)
        }
        replies.folder_grant_pick = new RejectWith('nonsense')
        expect(await pickFolderGrant(A1)).toEqual({ ok: false, code: 'io' })
        replies.folder_grant_revoke = new RejectWith(new Error('x'))
        expect(await revokeFolderGrant(G1)).toEqual({ ok: false, code: 'io' })
    })
})

describe('the run probe a grant undo waits on (MC-13512)', () => {
    const subject = { kind: 'assistant', id: 'a1' } as const

    test('with no probe registered the subject counts as running: a page that cannot tell fails closed', () => {
        expect(folderGrantSubjectRunning(subject)).toBe(true)
    })

    test('a registered probe answers per subject; null removes it; the test reset removes it', () => {
        const seen: string[] = []
        setFolderGrantRunProbe((asked) => { seen.push(`${asked.kind}:${asked.id}`); return asked.id === 'busy' })

        expect(folderGrantSubjectRunning({ kind: 'assistant', id: 'busy' })).toBe(true)
        expect(folderGrantSubjectRunning(subject)).toBe(false)
        expect(seen).toEqual(['assistant:busy', 'assistant:a1'])

        setFolderGrantRunProbe(null)
        expect(folderGrantSubjectRunning(subject)).toBe(true)
        setFolderGrantRunProbe(() => false)
        resetFolderGrantsForTests()
        expect(folderGrantSubjectRunning(subject)).toBe(true)
    })
})