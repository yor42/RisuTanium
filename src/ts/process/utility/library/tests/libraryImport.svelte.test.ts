/**
 * The import transaction of the skill library (`importLibraryZip`): the order of the write (zip built, store limit, write,
 * read back, then one synchronous live-list step), the refusals that write nothing, the same-name question, and the
 * live-list rules that keep a concurrent change from being lost (T21, T23, T30, T38-T40).
 *
 * `DBState` is a real `$state` object. The asset store, the save and the page storage selection are stand-ins; the busy
 * registry, the restore signal, the page storage mode, the registry and the zip reader are the real modules. Every zip is
 * built by fflate `zipSync`, the producer the import itself uses; a mocked store success is not evidence about a native store.
 */
import { createHash } from 'node:crypto'
import { unzipSync, zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import { beginBusy, busyKinds, isBusy, resetBusyActionsForTest } from '../../../memory/busyActions'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'

//#region module mocks

const world = vi.hoisted(() => ({
    files: new Map<string, Uint8Array>(),
    log: [] as string[],
    busyAtWrite: [] as string[][],
    listAtWrite: [] as unknown[],
    listAtRead: [] as unknown[],
    saveCalls: [] as Uint8Array[],
    failWrite: null as Error | null,
    afterWrite: 'keep' as 'keep' | 'drop' | 'damage',
    /** Runs inside the store write, so a test can change the live list while the write is pending. */
    duringWrite: null as (() => void) | null,
    /** Makes the shared verifier answer the mismatch signal for the zip the import built. */
    failUnpack: false,
    snapshotList: (): unknown => undefined,
    busyKinds: (): string[] => [],
}))
vi.mock(import('../libraryRead'), async importOriginal => {
    const actual = await importOriginal()
    return {
        ...actual,
        unpackLibraryZip: (zip: Uint8Array, hash: string) => (world.failUnpack ? null : actual.unpackLibraryZip(zip, hash)),
    }
})
const requestSaveNow = vi.hoisted(() => vi.fn())

vi.mock(import('../../../../globalApi.svelte'), () => ({
    requestSaveNow,
    saveAsset: vi.fn(async (data: Uint8Array, customId = '', fileName = '') => {
        world.saveCalls.push(data)
        const key = `assets/${customId}.${fileName.split('.').pop()}`
        world.log.push(`write:${key}`)
        world.busyAtWrite.push([...world.busyKinds()])
        world.listAtWrite.push(world.snapshotList())
        if (world.failWrite !== null) {
            throw world.failWrite
        }
        world.duringWrite?.()
        if (world.afterWrite === 'keep') {
            world.files.set(key, data.slice())
        } else if (world.afterWrite === 'damage') {
            const damaged = data.slice()
            damaged[0] ^= 0xff
            world.files.set(key, damaged)
        }
        return key
    }),
}) as unknown as typeof import('../../../../globalApi.svelte'))
vi.mock(import('../../../../storage/store/appStore'), () => ({
    getAppStore: async () => ({
        read: async (key: string) => {
            world.log.push(`read:${key}`)
            world.listAtRead.push(world.snapshotList())
            return { bytes: world.files.get(key) ?? null }
        },
    }),
}) as unknown as typeof import('../../../../storage/store/appStore'))
vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1) } as unknown as typeof import('../../../../stores.svelte')
})

//#endregion

import { DBState } from '../../../../stores.svelte'
import { resolveSkillRefs } from '../../workspace/workspaceConfig'
import { importLibraryZip, type LibraryImportOutcome, type LibraryImportRequest, type SameNameChoice } from '../libraryImport'
import { setLibraryLimit } from '../libraryLimits'
import { readLibraryEntry, readLibraryFile } from '../libraryRead'
import type { LibraryRecord } from '../libraryRecord'

//#region fixtures

type Slot = Record<string, unknown>

const NOW = 1_700_000_000_000
const encoder = new TextEncoder()
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

function skillMd(name: string, description = 'does things', body = 'Body.'): string {
    return `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`
}

function zipOf(files: Record<string, string>): Uint8Array {
    const entries: Record<string, Uint8Array> = {}
    for (const [path, content] of Object.entries(files)) {
        entries[path] = encoder.encode(content)
    }
    return zipSync(entries)
}

const FILES = { 'SKILL.md': skillMd('my-skill'), 'ref/a.md': 'alpha' }

function requestOf(options: {
    files?: Record<string, string>
    bytes?: Uint8Array
    choice?: SameNameChoice
    onConfirm?: () => void
    newId?: string
    storeLimit?: number
} = {}): { request: LibraryImportRequest, confirm: ReturnType<typeof vi.fn> } {
    const confirm = vi.fn(async (): Promise<SameNameChoice> => {
        options.onConfirm?.()
        return options.choice ?? 'replace'
    })
    const request: LibraryImportRequest = {
        bytes: options.bytes ?? zipOf(options.files ?? FILES),
        sourceName: 'my.zip',
        confirmSameName: confirm,
        now: () => NOW,
        newId: () => options.newId ?? 'id-new',
    }
    if (options.storeLimit !== undefined) {
        const limit = options.storeLimit
        request.storeLimitBytes = () => limit
    }
    return { request, confirm }
}

function stored(extra: Partial<LibraryRecord> & { name?: string } = {}): LibraryRecord {
    const name = extra.name ?? 'other-skill'
    return {
        v: 1, id: `id-${name}`, kind: 'skill', name, description: 'd', hash: 'a'.repeat(64), bytes: 100, files: 1, importedAt: 5,
        source: { type: 'zip', name: 'x.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`, ...extra,
    }
}

const fields = (): Slot => DBState.db as unknown as Slot
const liveList = (): unknown[] => fields().utilityLibrary as unknown[]
const snapshotOf = (value: unknown): unknown => $state.snapshot(value)

function installDb(extra: Slot = {}): void {
    DBState.db = { formatversion: 5, characters: [], ...extra } as unknown as Database
}

function okOf(outcome: LibraryImportOutcome): Extract<LibraryImportOutcome, { ok: true }> {
    if (outcome.ok === false) {
        throw new Error(`The import answered ${JSON.stringify(outcome)}.`)
    }
    return outcome
}

function expectNothingWritten(): void {
    expect(world.log).toEqual([])
    expect(world.files.size).toBe(0)
}

beforeEach(() => {
    world.files.clear()
    world.log.length = 0
    world.busyAtWrite.length = 0
    world.listAtWrite.length = 0
    world.listAtRead.length = 0
    world.saveCalls.length = 0
    world.failWrite = null
    world.afterWrite = 'keep'
    world.duringWrite = null
    world.failUnpack = false
    world.snapshotList = () => snapshotOf(fields().utilityLibrary)
    world.busyKinds = busyKinds
    requestSaveNow.mockReset()
    resetBusyActionsForTest()
    resetRestoreInProgressForTests()
    resetPageStorageModeForTests()
    installDb()
})

afterEach(() => {
    resetBusyActionsForTest()
    resetRestoreInProgressForTests()
    resetPageStorageModeForTests()
})

//#endregion

describe('T21: the record an import writes', () => {
    test('a new entry: zip stored under its content name, then one record in the shape the plan names', async () => {
        const { request } = requestOf()
        const outcome = okOf(await importLibraryZip(request))
        const key = `assets/sk-${sha(world.saveCalls[0])}.risuskill`
        expect(world.log).toEqual([`write:${key}`, `read:${key}`])
        expect(outcome.replaced).toBe(false)
        expect(snapshotOf(fields().utilityLibrary)).toEqual([{
            v: 1, id: 'id-new', kind: 'skill', name: 'my-skill', description: 'does things',
            hash: outcome.record.hash, bytes: encoder.encode(FILES['SKILL.md']).length + 5, files: 2, importedAt: NOW,
            source: { type: 'zip', name: 'my.zip' }, asset: key,
        }])
        expect(Object.hasOwn(outcome.record, 'version')).toBe(false)
        expect(Object.keys(unzipSync(world.saveCalls[0])).sort()).toEqual(['SKILL.md', 'ref/a.md'])
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
        expect(isBusy()).toBe(false)
    })

    test('a replace keeps the id, writes a new asset and hash, and a workspace reference then reads updated', async () => {
        const first = okOf(await importLibraryZip(requestOf().request))
        const second = okOf(await importLibraryZip(requestOf({ files: { 'SKILL.md': skillMd('my-skill', 'new words', 'Changed.') }, newId: 'id-other' }).request))
        expect(second.replaced).toBe(true)
        expect(second.record.id).toBe(first.record.id)
        expect(second.record.hash).not.toBe(first.record.hash)
        expect(second.record.asset).not.toBe(first.record.asset)
        expect(liveList()).toHaveLength(1)
        const resolved = resolveSkillRefs({ v: 1, enabledSkills: [{ src: 'user', id: first.record.id, hash: first.record.hash, at: 1 }] }, snapshotOf(fields().utilityLibrary))
        expect(resolved[0].state).toBe('updated')
    })

    test('keep imports nothing and cancel imports nothing; the question is asked once', async () => {
        okOf(await importLibraryZip(requestOf().request))
        world.log.length = 0
        world.saveCalls.length = 0
        const kept = requestOf({ choice: 'keep' })
        expect(await importLibraryZip(kept.request)).toEqual({ ok: false, kind: 'keptExisting' })
        expect(kept.confirm).toHaveBeenCalledTimes(1)
        expect(await importLibraryZip(requestOf({ choice: 'cancel' }).request)).toEqual({ ok: false, kind: 'cancelled' })
        expect(world.log).toEqual([])
        expect(liveList()).toHaveLength(1)
    })

    test('a refused intake writes nothing and never asks', async () => {
        const { request, confirm } = requestOf({ files: { 'a.md': 'no skill file' } })
        expect(await importLibraryZip(request)).toEqual({ ok: false, kind: 'refused', refusal: { reason: 'no-skill-md' } })
        expect(confirm).not.toHaveBeenCalled()
        expectNothingWritten()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('the live file limit decides the intake', async () => {
        installDb({ utilityLibraryLimits: { fileBytes: 1024 } })
        const outcome = await importLibraryZip(requestOf({ files: { ...FILES, 'big.md': 'x'.repeat(4096) } }).request)
        expect(outcome).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'files-refused' } })
        expectNothingWritten()
    })
})

describe('T23: the order of the write', () => {
    test('the record exists only after the read-back, under one busy entry, with the save asked for after it ends', async () => {
        let busyWhenSaved: boolean | null = null
        requestSaveNow.mockImplementation(() => { busyWhenSaved = isBusy() })
        okOf(await importLibraryZip(requestOf().request))
        expect(world.listAtWrite).toEqual([undefined])
        expect(world.listAtRead).toEqual([undefined])
        expect(world.busyAtWrite).toEqual([['skillLibrary']])
        expect(liveList()).toHaveLength(1)
        expect(busyWhenSaved).toBe(false)
    })

    test('a store that holds damaged bytes, or none, gets no record', async () => {
        for (const mode of ['damage', 'drop'] as const) {
            world.files.clear()
            world.afterWrite = mode
            expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'filesDamaged' })
            expect(fields().utilityLibrary).toBeUndefined()
        }
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a store that fails the write gets no record', async () => {
        world.failWrite = new Error('disk full')
        expect(await importLibraryZip(requestOf().request)).toMatchObject({ ok: false, kind: 'writeFailed' })
        expect(fields().utilityLibrary).toBeUndefined()
    })

    test('a zip over the store limit is refused before any write', async () => {
        const outcome = await importLibraryZip(requestOf({ storeLimit: 50 }).request)
        expect(outcome).toMatchObject({ ok: false, kind: 'entry-too-large-for-store', limit: 50 })
        expectNothingWritten()
        expect(fields().utilityLibrary).toBeUndefined()
    })

    test('a file full of control characters is stored at its raw size, not as escaped text', async () => {
        const text = skillMd('my-skill', 'd', '\u0001\u0002\u0003\u001f'.repeat(500))
        const outcome = okOf(await importLibraryZip(requestOf({ files: { 'SKILL.md': text } }).request))
        expect(outcome.record.bytes).toBe(encoder.encode(text).length)
        expect(new TextDecoder().decode(unzipSync(world.saveCalls[0])['SKILL.md'])).toBe(text)
    })
})

describe('T38: guards before and after the question', () => {
    test('busy work, a restore and a read-only page refuse before the intake, asking nothing', async () => {
        const busy = beginBusy('import')
        const a = requestOf()
        expect(await importLibraryZip(a.request)).toEqual({ ok: false, kind: 'busy' })
        busy.end()
        beginRestoreRun()
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'restoring' })
        resetRestoreInProgressForTests()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'readOnly' })
        expect(a.confirm).not.toHaveBeenCalled()
        expectNothingWritten()
    })

    test('busy work begun during the question refuses at the second check with no asset written', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill' })] })
        const { request } = requestOf({ onConfirm: () => { beginBusy('import') } })
        expect(await importLibraryZip(request)).toEqual({ ok: false, kind: 'busy' })
        expectNothingWritten()
    })

    test('a restore begun during the question refuses at the second check', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill' })] })
        const { request } = requestOf({ onConfirm: () => { beginRestoreRun() } })
        expect(await importLibraryZip(request)).toEqual({ ok: false, kind: 'restoring' })
        expectNothingWritten()
    })
})

describe('T39: the live list at the write', () => {
    test('records added while the write is pending, unreadable ones included, are kept verbatim beside the new one', async () => {
        installDb({ utilityLibrary: [stored({ name: 'first' })] })
        const added = stored({ name: 'added-meanwhile' })
        const future = { v: 2, id: 'future', anything: [1, { deep: true }] }
        world.duringWrite = () => { liveList().push(added, future) }
        const outcome = okOf(await importLibraryZip(requestOf().request))
        expect(snapshotOf(fields().utilityLibrary)).toEqual([stored({ name: 'first' }), added, future, outcome.record])
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('a record with the same name that appears while the write is pending gives listChanged and no save', async () => {
        world.duringWrite = () => { fields().utilityLibrary = [stored({ name: 'my-skill', id: 'racer' })] }
        const outcome = await importLibraryZip(requestOf().request)
        expect(outcome).toEqual({ ok: false, kind: 'listChanged' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual([stored({ name: 'my-skill', id: 'racer' })])
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a replace whose target is gone but whose name was taken meanwhile gives listChanged', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'target' })] })
        world.duringWrite = () => { fields().utilityLibrary = [stored({ name: 'my-skill', id: 'racer' })] }
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'listChanged' })
    })

    test('a replace whose target was deleted meanwhile adds the entry as new, never under the old id', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'target' })] })
        world.duringWrite = () => { fields().utilityLibrary = [] }
        const outcome = okOf(await importLibraryZip(requestOf().request))
        expect(outcome.replaced).toBe(false)
        expect(outcome.record.id).toBe('id-new')
        expect(liveList()).toHaveLength(1)
    })

    test('the entries cap is checked on the live list, not on the list read before the write', async () => {
        installDb({ utilityLibrary: [stored({ name: 'first' })], utilityLibraryLimits: { entries: 2 } })
        world.duringWrite = () => { liveList().push(stored({ name: 'second' })) }
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'overLimit', limit: 'entries' })
        expect(liveList()).toHaveLength(2)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('the entries cap reads the live limits, not the limits read before the write', async () => {
        installDb({ utilityLibrary: [stored({ name: 'first' })] })
        world.duringWrite = () => { fields().utilityLibraryLimits = { entries: 1 } }
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'overLimit', limit: 'entries' })
    })

    test('the total bytes cap holds on the live list', async () => {
        installDb({ utilityLibrary: [stored({ name: 'first', bytes: 2000 })], utilityLibraryLimits: { totalBytes: 2048 } })
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'overLimit', limit: 'totalBytes' })
        expect(liveList()).toHaveLength(1)
    })
})

describe('T40: a list this build cannot read', () => {
    test('a container that is not an array is never written and nothing is saved', async () => {
        const container = { v: 9, items: [] }
        installDb({ utilityLibrary: container })
        const { request, confirm } = requestOf()
        expect(await importLibraryZip(request)).toEqual({ ok: false, kind: 'listUnreadable' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual(container)
        expect(confirm).not.toHaveBeenCalled()
        expectNothingWritten()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a container that turns unreadable during the write is not replaced', async () => {
        world.duringWrite = () => { fields().utilityLibrary = { v: 9 } as unknown as LibraryRecord[] }
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'listUnreadable' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual({ v: 9 })
    })
})

describe('T30: lowered limits keep what is stored', () => {
    test('a lowered entries limit keeps the records, refuses growth and lets a replace through', async () => {
        installDb({ utilityLibrary: [stored({ name: 'first' }), stored({ name: 'my-skill', id: 'mine' })], utilityLibraryLimits: { entries: 1 } })
        const before = snapshotOf(fields().utilityLibrary)
        expect(await importLibraryZip(requestOf({ files: { 'SKILL.md': skillMd('brand-new') } }).request)).toEqual({ ok: false, kind: 'overLimit', limit: 'entries' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual(before)
        const replaced = okOf(await importLibraryZip(requestOf().request))
        expect(replaced.replaced).toBe(true)
        expect(liveList()).toHaveLength(2)
    })

    test('a lowered total limit lets a replace that does not grow the total through', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 50000 })], utilityLibraryLimits: { totalBytes: 1024 } })
        // The new entry is over the lowered limit by itself but smaller than the record it replaces, so the total does not grow.
        const outcome = await importLibraryZip(requestOf({ files: { ...FILES, 'more.md': 'x'.repeat(3000) } }).request)
        expect(okOf(outcome).replaced).toBe(true)
    })

    test('a replace that grows the total past a lowered limit is refused', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 100 })], utilityLibraryLimits: { totalBytes: 1024 } })
        const outcome = await importLibraryZip(requestOf({ files: { ...FILES, 'more.md': 'x'.repeat(3000) } }).request)
        expect(outcome).toEqual({ ok: false, kind: 'overLimit', limit: 'totalBytes' })
    })

    test('a lowered per-entry limit: a replace no larger than the record it replaces passes, a larger one and a new entry do not', async () => {
        const MIB = 1024 * 1024
        const chunk = 'x'.repeat(900 * 1024)
        const bigFiles = (count: number): Record<string, string> => {
            const files: Record<string, string> = { 'SKILL.md': skillMd('my-skill') }
            for (let index = 0; index < count; index++) {
                files[`d${index}.md`] = chunk
            }
            return files
        }
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 4 * MIB })], utilityLibraryLimits: { entryBytes: MIB } })
        // 2 MiB replaces a 4 MiB record under a 1 MiB limit; 5.3 MiB is larger than the record and is refused.
        expect(okOf(await importLibraryZip(requestOf({ files: bigFiles(2) }).request)).replaced).toBe(true)
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 4 * MIB })], utilityLibraryLimits: { entryBytes: MIB } })
        const before = snapshotOf(fields().utilityLibrary)
        expect(await importLibraryZip(requestOf({ files: bigFiles(6) }).request)).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', limit: 4 * MIB } })
        expect(snapshotOf(fields().utilityLibrary)).toEqual(before)
        // A new entry has no record to match, so the lowered limit applies.
        installDb({ utilityLibraryLimits: { entryBytes: MIB } })
        expect(await importLibraryZip(requestOf({ files: bigFiles(2) }).request)).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', limit: MIB } })
        expect(fields().utilityLibrary).toBeUndefined()
        // The same rule for the file count.
        const many = (count: number): Record<string, string> => {
            const files: Record<string, string> = { 'SKILL.md': skillMd('my-skill') }
            for (let index = 0; index < count - 1; index++) {
                files[`f${index}.md`] = 'a'
            }
            return files
        }
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', files: 10 })], utilityLibraryLimits: { entryFiles: 3 } })
        expect(okOf(await importLibraryZip(requestOf({ files: many(5) }).request)).replaced).toBe(true)
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', files: 10 })], utilityLibraryLimits: { entryFiles: 3 } })
        expect(await importLibraryZip(requestOf({ files: many(12) }).request)).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'too-many-files', limit: 10 } })
        installDb({ utilityLibraryLimits: { entryFiles: 3 } })
        expect(await importLibraryZip(requestOf({ files: many(5) }).request)).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'too-many-files', limit: 3 } })
    })

    test('the live step decides the per-entry limit: a record that shrank during the write lowers the allowance', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 4096 })], utilityLibraryLimits: { entryBytes: 1024 } })
        // The intake saw 4096 bytes and let 2000 bytes through; by the write the record holds 100 bytes.
        world.duringWrite = () => { (liveList()[0] as { bytes: number }).bytes = 100 }
        const outcome = await importLibraryZip(requestOf({ files: { 'SKILL.md': skillMd('my-skill', 'd', 'x'.repeat(2000)) } }).request)
        expect(outcome).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', limit: 1024 } })
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('the live step decides the file-count limit the same way', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', files: 10 })], utilityLibraryLimits: { entryFiles: 3 } })
        world.duringWrite = () => { (liveList()[0] as { files: number }).files = 1 }
        const files: Record<string, string> = { 'SKILL.md': skillMd('my-skill'), 'a.md': 'a', 'b.md': 'b', 'c.md': 'c', 'd.md': 'd' }
        expect(await importLibraryZip(requestOf({ files }).request)).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'too-many-files', limit: 3 } })
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('T30+: a 900 KiB file read back after the file limit is lowered to 64 KiB', async () => {
        const big = Array.from({ length: 900 * 1024 / 8 }, (_, index) => (index * 2654435761 >>> 0).toString(36).padStart(7, 'x') + '\n').join('')
        const files = { 'SKILL.md': skillMd('big-one'), 'data.txt': big }
        installDb({ utilityLibraryLimits: { fileBytes: 2 * 1024 * 1024 } })
        const outcome = okOf(await importLibraryZip(requestOf({ files }).request))
        expect(setLibraryLimit('fileBytes', 64 * 1024)).toEqual({ ok: true })
        const entry = await readLibraryEntry(outcome.record)
        expect(entry.ok && entry.files.find(file => file.path === 'data.txt')?.text).toBe(big)
        const file = await readLibraryFile(outcome.record, 'data.txt', big.length)
        expect(file).toEqual({ ok: true, text: big, truncated: false })
    })
})

describe('F1: an accepted import always reads back', () => {
    const BOM = [0xef, 0xbb, 0xbf]
    const withBytes = (members: Record<string, Uint8Array>): Uint8Array => zipSync(members)

    test('a member that starts with two BOMs imports, then reads back as the imported text and hash', async () => {
        const bytes = withBytes({
            'SKILL.md': encoder.encode(skillMd('my-skill')),
            'ref/b.md': new Uint8Array([...BOM, ...BOM, ...encoder.encode('hello')]),
        })
        const outcome = okOf(await importLibraryZip(requestOf({ bytes }).request))
        const entry = await readLibraryEntry(outcome.record)
        expect(entry.ok).toBe(true)
        expect(entry.ok && entry.files.find(file => file.path === 'ref/b.md')?.text).toBe('\uFEFFhello')
        const file = await readLibraryFile(outcome.record, 'ref/b.md')
        expect(file).toEqual({ ok: true, text: '\uFEFFhello', truncated: false })
        expect(outcome.record.bytes).toBe(encoder.encode(skillMd('my-skill')).length + encoder.encode('\uFEFFhello').length)
    })

    test('a SKILL.md that starts with two BOMs imports, then reads back', async () => {
        const text = skillMd('my-skill')
        const bytes = withBytes({ 'SKILL.md': new Uint8Array([...BOM, ...BOM, ...encoder.encode(text)]) })
        const outcome = okOf(await importLibraryZip(requestOf({ bytes }).request))
        const file = await readLibraryFile(outcome.record, 'SKILL.md')
        expect(file).toEqual({ ok: true, text: '\uFEFF' + text, truncated: false })
        const entry = await readLibraryEntry(outcome.record)
        expect(entry.ok).toBe(true)
    })
})

describe('F2: a member stored as __proto__', () => {
    const PLACEHOLDER = 'aaaaaaaaa'

    /** Renames the placeholder member to `__proto__` in the local and central headers (the same length, so no offset moves). */
    function renamed(bytes: Uint8Array): Uint8Array {
        const out = bytes.slice()
        const needle = encoder.encode(PLACEHOLDER)
        const target = encoder.encode('__proto__')
        let found = 0
        for (let at = 0; at + needle.length <= out.length; at++) {
            if (needle.every((byte, offset) => out[at + offset] === byte)) {
                out.set(target, at)
                found++
            }
        }
        expect(found).toBe(2)
        return out
    }

    test.each([
        ['at the root', { 'SKILL.md': skillMd('my-skill'), [PLACEHOLDER]: 'a'.repeat(256 * 1024) }, '__proto__'],
        ['under the one top folder', { 'pk/SKILL.md': skillMd('my-skill'), [`pk/${PLACEHOLDER}`]: 'a'.repeat(256 * 1024) }, 'pk/__proto__'],
    ])('%s is refused by the intake with its name, nothing written', async (_label, files, name) => {
        const { request, confirm } = requestOf({ bytes: renamed(zipOf(files)) })
        const outcome = await importLibraryZip(request)
        expect(outcome).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'files-refused', refused: [{ name, reason: 'bad-name' }] } })
        expect(confirm).not.toHaveBeenCalled()
        expect(world.saveCalls).toHaveLength(0)
        expectNothingWritten()
        expect(fields().utilityLibrary).toBeUndefined()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('E5: the verification before the save', () => {
    test('a zip the shared verifier cannot read back as the hashed files answers filesDamaged, with no asset and no record', async () => {
        world.failUnpack = true
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'filesDamaged' })
        expect(world.saveCalls).toHaveLength(0)
        expectNothingWritten()
        expect(fields().utilityLibrary).toBeUndefined()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('E6: the live step for a replace target that vanished during the write', () => {
    test('a replace larger than the lowered entryBytes is refused, and the list stays without the removed target', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill', id: 'mine', bytes: 4096 })], utilityLibraryLimits: { entryBytes: 1024 } })
        // The intake lets 2000 bytes through on the 4096-byte record; the target is spliced out before the live step.
        world.duringWrite = () => { liveList().splice(0, 1) }
        const outcome = await importLibraryZip(requestOf({ files: { 'SKILL.md': skillMd('my-skill', 'd', 'x'.repeat(2000)) } }).request)
        expect(outcome).toMatchObject({ ok: false, kind: 'refused', refusal: { reason: 'entry-too-large', limit: 1024 } })
        expect(snapshotOf(fields().utilityLibrary)).toEqual([])
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('E2: guards inside the question and the record ceiling', () => {
    test('a page that turns read-only during the question refuses at the second check, nothing written', async () => {
        installDb({ utilityLibrary: [stored({ name: 'my-skill' })] })
        const before = snapshotOf(fields().utilityLibrary)
        const { request } = requestOf({ onConfirm: () => setPageStorageMode({ kind: 'read-only', reason: 'server-capability' }) })
        expect(await importLibraryZip(request)).toEqual({ ok: false, kind: 'readOnly' })
        expectNothingWritten()
        expect(snapshotOf(fields().utilityLibrary)).toEqual(before)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('an unreadable record counts toward the entries ceiling', async () => {
        installDb({ utilityLibrary: [{ v: 7, mystery: true }], utilityLibraryLimits: { entries: 1 } })
        expect(await importLibraryZip(requestOf().request)).toEqual({ ok: false, kind: 'overLimit', limit: 'entries' })
        expect(liveList()).toHaveLength(1)
    })
})
