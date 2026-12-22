// @vitest-environment happy-dom
/**
 * The journal and undo rules of the Android phone folder (#2591, S3b): a hash that answers `root-revoked` refuses an undo with
 * its own reason, and the resolution of a previous page's pending entries waits while a native write is still outstanding.
 * Real consent, backend and journal over the memory store and the write fake at the invoke wire.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { language } from 'src/lang'
import { executeFolderUndo, folderJournalAtBoot, folderRootKey, journaledWrite, listFolderUndo, precheckFolderUndo, settleFolderJournalForTests } from '../folderUndo'
import type { FolderBinding } from '../folderApproval'
import { FOLDER_UNDO_BLOB_PREFIX } from '../folderUndoPlan'
import { refusalLine, UNDO_REFUSAL_KEY } from '../folderUndoUi'
import { createRig, entryOf, putIndex, readIndexOf, sha, type Rig } from './folderUndoRig'
import { RejectWith } from './folderWire'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { utilityWorkspaces: [{ id: 'ws1', name: 'One', createdAt: 1, files: [] }] } as unknown as Database },
    selIdState: { selId: 0 },
    selectedCharID: writable(-1),
}))
vi.mock('../../toolGrants', () => ({ removeWorkspaceToolGrants: async () => undefined }))

const enc = (text: string) => new TextEncoder().encode(text)
let rig: Rig | null = null

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
})

afterEach(() => {
    rig?.dispose()
    rig = null
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

async function doneReplace(r: Rig): Promise<string> {
    r.fake.file('a.md', 'old')
    const written = await journaledWrite({
        ws: 'ws1', conv: 'c1', run: 'r1', canon: r.canon, undo: 'keep', signal: new AbortController().signal,
        op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
    })
    if (!written.ok || written.entryId === null) {
        throw new Error('the setup write failed')
    }
    return written.entryId
}

describe('root-revoked refuses an undo with its own reason (MC-15031)', () => {
    test('T-S3-P5 undo refuses when a hash answers root-revoked', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        await rig.bind()
        const id = await doneReplace(rig)
        rig.failNext('folder_hash', 'root-revoked')
        const before = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })).toEqual({ kind: 'refused', reason: 'root-revoked' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(before)
    })

    test('T-S3-P5b undo refuses when the hash answers not-found and the list probe answers root-revoked', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        await rig.bind()
        const id = await doneReplace(rig)
        rig.failNext('folder_hash', 'not-found')
        rig.failNext('folder_list', 'root-revoked')
        const before = rig.sent.filter((call) => call.cmd === 'folder_write').length
        expect(await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })).toEqual({ kind: 'refused', reason: 'root-revoked' })
        expect(rig.sent.filter((call) => call.cmd === 'folder_write').length).toBe(before)
    })

    test('T-S3-P6 a revoked root check refuses the pre-check and the execution with root-revoked and its own words', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        await rig.bind()
        const id = await doneReplace(rig)
        rig.failNext('folder_check_root', 'root-revoked')
        expect(await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })).toEqual({ kind: 'refused', reason: 'root-revoked' })

        rig.fake.file('a.md', 'external')
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })
        if (pre.kind !== 'choose') {
            throw new Error(`expected choose, got ${pre.kind}`)
        }
        rig.failNext('folder_check_root', 'root-revoked')
        expect(await executeFolderUndo(pre.ticket, 'restore-anyway')).toEqual({ refused: 'root-revoked' })
        expect(rig.fake.dump().files['a.md'].text).toBe('external')

        expect(UNDO_REFUSAL_KEY['root-revoked']).toBe('folderUndoAccessRemoved')
        expect(refusalLine('root-revoked').parts[0].text).toBe(language.utility.workspaces.folderUndoAccessRemoved)
        expect(language.utility.workspaces.folderUndoAccessRemoved).not.toBe(language.utility.workspaces.folderNotFound)
    })

    test('a missing folder still reads as root-missing (compatibility guard, passes before and after)', async () => {
        rig = createRig(h)
        await rig.bind()
        const id = await doneReplace(rig)
        rig.rootMissing(true)
        expect(await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })).toEqual({ kind: 'refused', reason: 'root-missing' })
    })
})

const SAF = 'saf:content://tree/ws'

describe('an unverified write and the phone body transport', () => {
    test('T-S3-P3 a write answered verified:false settles its entry done and keeps the copy', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        rig.fake.file('a.md', 'old')
        rig.unverifiedNext()
        const written = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'a.md', bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
        })
        expect(written).toMatchObject({ ok: true, settled: true, verified: false })
        const entries = readIndexOf(rig.store).entries
        expect(entries).toHaveLength(1)
        expect(entries[0].state).toBe('done')
        expect(rig.store.files.has(entries[0].preKey as string)).toBe(true)
    })

    test('T-S3-P3 an empty pre-image left empty: the entry is done and its Undo completes without error', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        rig.fake.file('e.md', '')
        rig.unverifiedNext()
        const written = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'replace', rel: 'e.md', bytes: enc('new'), preHash: sha(''), preImage: enc('') },
        })
        if (!written.ok || written.entryId === null) {
            throw new Error('the setup write failed')
        }
        expect(readIndexOf(rig.store).entries[0].state).toBe('done')
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id: written.entryId })
        expect(pre).toMatchObject({ kind: 'done', result: { restored: 1, stop: null } })
        expect(rig.fake.dump().files['e.md'].text).toBe('')
    })

    test('T-S3-P10 an undo restore answered verified:false stops with unknown after its entry is settled', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        const id = await doneReplace(rig)
        rig.unverifiedNext()
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })
        if (pre.kind !== 'done') {
            throw new Error(`expected done, got ${pre.kind}`)
        }
        expect(pre.result.stop).toEqual({ kind: 'failed', rel: 'a.md', reason: 'unknown' })
        expect(pre.result.restored).toBe(0)
        expect(readIndexOf(rig.store).entries.every((entry) => entry.state === 'done')).toBe(true)
    })

    test('T-S3-P10 the undo of a create, a move and a delete runs through the fake backend on a saf canon', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        const journal = (op: Parameters<typeof journaledWrite>[0]['op']) => journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig!.canon, undo: 'keep', signal: new AbortController().signal, op,
        })
        // A move restores two paths: the destination is removed and the source returns.
        const undoStep = async (id: string | null, restored: number) => {
            if (id === null) {
                throw new Error('the setup write left no entry')
            }
            expect(await precheckFolderUndo('ws1', rig!.canon, { kind: 'step', id })).toMatchObject({ kind: 'done', result: { restored, stop: null } })
        }
        const files = () => rig!.fake.dump().files

        const created = await journal({ op: 'create', rel: 'n.md', bytes: enc('n') })
        expect(created).toMatchObject({ ok: true })
        expect(files()['n.md'].text).toBe('n')
        await undoStep(created.ok ? created.entryId : null, 1)
        expect(files()['n.md']).toBeUndefined()

        rig.fake.file('m.md', 'mv')
        const moved = await journal({ op: 'move', rel: 'm.md', to: 'm2.md', preHash: sha('mv'), preImage: enc('mv') })
        expect(moved).toMatchObject({ ok: true })
        expect(files()['m2.md'].text).toBe('mv')
        expect(files()['m.md']).toBeUndefined()
        await undoStep(moved.ok ? moved.entryId : null, 2)
        expect(files()['m.md'].text).toBe('mv')
        expect(files()['m2.md']).toBeUndefined()

        rig.fake.file('d.md', 'dd')
        const deleted = await journal({ op: 'delete', rel: 'd.md', preHash: sha('dd'), preImage: enc('dd') })
        expect(deleted).toMatchObject({ ok: true })
        expect(files()['d.md']).toBeUndefined()
        await undoStep(deleted.ok ? deleted.entryId : null, 1)
        expect(files()['d.md'].text).toBe('dd')
    })

    test('T-S3-P10 (A8) after an unverified restore stops with unknown, the offered Undo steps return the model version then the pre version', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        const original = await doneReplace(rig)
        const stepOf = async (id: string) => {
            const pre = await precheckFolderUndo('ws1', rig!.canon, { kind: 'step', id })
            if (pre.kind !== 'done') {
                throw new Error(`expected done, got ${JSON.stringify(pre)}`)
            }
            return pre.result
        }
        rig.unverifiedNext()
        expect((await stepOf(original)).stop).toEqual({ kind: 'failed', rel: 'a.md', reason: 'unknown' })
        expect(rig.fake.dump().files['a.md'].text).toBe('old')

        // Only the undo's own entry is offered now; the model's write is offered again once that entry is undone.
        const offered = (await listFolderUndo('ws1', rig.canon)).items.filter((item) => item.undoable === 'yes')
        expect(offered.map((item) => [item.isUndo, item.id === original ? 'model-write' : 'undo-entry'])).toEqual([[true, 'undo-entry']])

        const undoEntry = offered[0]
        expect(await stepOf(undoEntry.id)).toMatchObject({ restored: 1, stop: null })
        expect(rig.fake.dump().files['a.md'].text).toBe('new')

        const next = (await listFolderUndo('ws1', rig.canon)).items.filter((item) => item.undoable === 'yes')
        expect(next.map((item) => [item.isUndo, item.id === original ? 'model-write' : 'other'])).toContainEqual([false, 'model-write'])
        expect(await stepOf(original)).toMatchObject({ restored: 1, stop: null })
        expect(rig.fake.dump().files['a.md'].text).toBe('old')
    })

    test('T-S3-P15 a journaled replace and its Undo land the exact bytes over the base64 body of an android wire', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        const id = await doneReplace(rig)
        expect(rig.fake.dump().files['a.md'].text).toBe('new')
        const pre = await precheckFolderUndo('ws1', rig.canon, { kind: 'step', id })
        expect(pre).toMatchObject({ kind: 'done', result: { restored: 1, stop: null } })
        expect(rig.fake.dump().files['a.md'].text).toBe('old')
    })

    test('T-S3-P15 the fake refuses a malformed, non-canonical or extra-key base64 body as invalid', () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        const call = (body: unknown, size: number, tmp: string) => rig!.fake.reply('folder_write', body, {
            headers: { 'x-risu-folder-args': encodeURIComponent(JSON.stringify({ root: SAF, rel: 'n.md', expectPreHash: 'absent', tmp, size })) },
        })
        const invalid = (answer: unknown) => answer instanceof RejectWith && answer.value === 'invalid'
        expect(invalid(call({ bodyBase64: 'YWJ' }, 2, '.rt-0000000000000001.tmp'))).toBe(true)
        expect(invalid(call({ bodyBase64: 'YWI' }, 2, '.rt-0000000000000002.tmp'))).toBe(true)
        expect(invalid(call({ bodyBase64: 'YWI=', extra: 1 }, 2, '.rt-0000000000000003.tmp'))).toBe(true)
        expect(invalid(call({ bodyBase64: 'YWI=' }, 3, '.rt-0000000000000004.tmp'))).toBe(true)
        expect(invalid(call({ bodyBase64: 'YWI=' }, 2, '.rt-0000000000000005.tmp'))).toBe(false)
    })
})

describe('the journal around a phone write', () => {
    const write = (r: Rig, undo: 'keep' | 'off', rel = 'a.md') => journaledWrite({
        ws: 'ws1', conv: 'c1', run: 'r1', canon: r.canon, undo, signal: new AbortController().signal,
        op: { op: 'replace', rel, bytes: enc('new'), preHash: sha('old'), preImage: enc('old') },
    })
    const wireWrites = (r: Rig) => r.sent.filter((call) => call.cmd === 'folder_write')

    test('T-S3-P4 an outcome-unknown write: the entry and copy are durable before the call, and a new launch resolves by state (compatibility guard)', async () => {
        for (const leg of ['pre', 'partial', 'post'] as const) {
            rig = createRig(h, { os: 'android', canon: SAF })
            await rig.bind()
            rig.fake.file('a.md', 'old')
            const inner = rig.fw.reply
            let pendingAtWrite = -1
            rig.fw.reply = (cmd, args, options) => {
                if (cmd === 'folder_write') {
                    pendingAtWrite = readIndexOf(rig!.store).entries.filter((entry) => entry.state === 'pending' && entry.preKey !== null).length
                }
                return inner(cmd, args, options)
            }
            rig.failNext('folder_write', new Error('the reply was lost'))
            expect(await write(rig, 'keep')).toMatchObject({ ok: false, kind: 'unknown' })
            expect(pendingAtWrite).toBe(1)
            const [entry] = readIndexOf(rig.store).entries
            expect(entry.state).toBe('pending')

            if (leg === 'partial') {
                rig.fake.file('a.md', 'half')
            } else if (leg === 'post') {
                rig.fake.file('a.md', 'new')
            }
            rig.newLaunch()
            await folderJournalAtBoot({ desktop: () => true })
            await settleFolderJournalForTests()

            const after = readIndexOf(rig.store).entries
            if (leg === 'pre') {
                expect(after).toEqual([])
                expect(rig.store.files.has(entry.preKey as string)).toBe(false)
                expect(rig.sent.some((call) => call.cmd === 'folder_remove_temp')).toBe(true)
            } else {
                expect(after.map((item) => item.state)).toEqual(['done'])
            }
            rig.dispose()
            rig = null
        }
    })

    test('T-S3-P8 (b) journal mode off: no entry and exactly one native write', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        rig.fake.file('a.md', 'old')
        expect(await write(rig, 'off')).toMatchObject({ ok: true, entryId: null })
        expect(readIndexOf(rig.store).entries).toEqual([])
        expect(wireWrites(rig)).toHaveLength(1)
    })

    test('T-S3-P8 (c) mode keep with a copy that cannot be saved answers copy-failed and sends no native write (kills M113)', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        rig.fake.file('a.md', 'old')
        const store = rig.store
        const original = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key.startsWith(FOLDER_UNDO_BLOB_PREFIX)) {
                throw new Error('disk full')
            }
            return await original(key, bytes, condition)
        }
        expect(await write(rig, 'keep')).toEqual({ ok: false, kind: 'copy-failed' })
        expect(wireWrites(rig)).toEqual([])
        expect(rig.fake.dump().files['a.md'].text).toBe('old')
    })

    test('T-S3-P11 the file-changes tier covers a phone root: keep is eligible, off and a runnable file are not', async () => {
        const { folderTierEligible } = await import('../folderTier')
        const target = { kind: 'root' as const, folder: { workspaceId: 'ws1', canon: SAF } }
        const binding = (over: Partial<FolderBinding>): FolderBinding => ({
            tool: 'folder_write', op: 'replace', rels: ['a.md'], rootKey: 'rk', alias: null, handle: null, argsJson: '{}', preHash: sha('old'),
            preImage: enc('old'), preSize: 3, afterBytes: enc('new'), undo: 'keep', inPlaceRoot: true, replacements: null, ...over,
        })
        expect(folderTierEligible(target, 'folder-write', 'folder-write', binding({}), undefined)).toBe(true)
        expect(folderTierEligible(target, 'folder-write', 'folder-write', binding({ undo: 'off' }), undefined)).toBe(false)
        expect(folderTierEligible(target, 'folder-write', 'folder-write', binding({ rels: ['run.sh'] }), undefined)).toBe(false)
    })

    test('AM-2 a write that settles done on an index at the cap leaves the index within the caps', async () => {
        rig = createRig(h, { os: 'android', canon: SAF })
        await rig.bind()
        const done = Array.from({ length: 50 }, (_x, index) => entryOf({ op: 'create', rel: `f${index}.md`, at: 1_000 + index }))
        putIndex(rig.store, done)
        const created = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r1', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'create', rel: 'fresh.md', bytes: enc('x') },
        })
        expect(created.ok).toBe(true)
        await settleFolderJournalForTests()
        const entries = readIndexOf(rig.store).entries
        expect(entries).toHaveLength(50)
        expect(entries.some((entry) => entry.rel === 'fresh.md' && entry.state === 'done')).toBe(true)
        expect(entries.some((entry) => entry.rel === 'f0.md')).toBe(false)
    })
})

describe('resolution waits for outstanding native writes (S3-I12)', () => {
    async function pendingReplace(r: Rig): Promise<string> {
        await r.bind()
        r.fake.file('a.md', 'old')
        const pending = entryOf({
            op: 'replace', rel: 'a.md', state: 'pending', at: Date.now(), rootKey: await folderRootKey(r.canon),
            preHash: sha('old'), postHash: sha('new'),
        })
        putIndex(r.store, [pending])
        return pending.id
    }

    const states = (r: Rig) => readIndexOf(r.store).entries.map((entry) => [entry.id, entry.state])

    test('T-S3-P13 a pending replace at its pre state stays pending while a write is outstanding', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        const id = await pendingReplace(rig)
        rig.setOutstanding(1)
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(states(rig)).toEqual([[id, 'pending']])
    })

    test('T-S3-P13 (ii) with nothing outstanding the entry resolves as before (compatibility guard)', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        await pendingReplace(rig)
        rig.setOutstanding(0)
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(states(rig)).toEqual([])
    })

    test('T-S3-P13 (iii) a failed outstanding query skips the resolution', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        const id = await pendingReplace(rig)
        rig.setOutstanding(new RejectWith('io'))
        await folderJournalAtBoot({ desktop: () => true })
        await settleFolderJournalForTests()
        expect(states(rig)).toEqual([[id, 'pending']])
    })

    test('T-S3-P13 (iv) a new write in the root proceeds while the old entry stays pending', async () => {
        rig = createRig(h, { os: 'android', canon: 'saf:content://tree/ws' })
        const id = await pendingReplace(rig)
        rig.setOutstanding(1)
        const written = await journaledWrite({
            ws: 'ws1', conv: 'c1', run: 'r2', canon: rig.canon, undo: 'keep', signal: new AbortController().signal,
            op: { op: 'create', rel: 'b.md', bytes: enc('b') },
        })
        expect(written.ok).toBe(true)
        expect(states(rig)).toContainEqual([id, 'pending'])
        expect(rig.fake.dump().files['b.md'].text).toBe('b')
    })
})
