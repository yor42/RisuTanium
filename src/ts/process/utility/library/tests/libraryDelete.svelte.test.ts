/**
 * Delete of one library entry (`deleteLibraryEntry`): the confirm names the referencing workspaces, the element is found
 * again by identity on the live list after the question, workspace references stay (and resolve as missing), and no asset
 * file is touched (T37, T37+, T40).
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import { beginBusy, resetBusyActionsForTest } from '../../../memory/busyActions'
import { beginRestoreRun, resetRestoreInProgressForTests } from '../../../../drive/restoreInProgress'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'

const requestSaveNow = vi.hoisted(() => vi.fn())
const storeAccesses = vi.hoisted(() => ({ count: 0 }))

vi.mock(import('../../../../globalApi.svelte'), () => ({
    requestSaveNow,
    saveAsset: vi.fn(async () => { storeAccesses.count += 1; return '' }),
}) as unknown as typeof import('../../../../globalApi.svelte'))
vi.mock(import('../../../../storage/store/appStore'), () => ({
    getAppStore: async () => { storeAccesses.count += 1; return { read: async () => ({ bytes: null }) } },
}) as unknown as typeof import('../../../../storage/store/appStore'))
vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1) } as unknown as typeof import('../../../../stores.svelte')
})

import { DBState } from '../../../../stores.svelte'
import { resolveSkillRefs } from '../../workspace/workspaceConfig'
import { deleteLibraryEntry, workspacesReferencing, type ReferencingWorkspace } from '../libraryImport'
import type { LibraryRecord } from '../libraryRecord'

type Slot = Record<string, unknown>

function record(name: string): LibraryRecord {
    return {
        v: 1, id: `id-${name}`, kind: 'skill', name, description: 'd', hash: 'a'.repeat(64), bytes: 100, files: 1, importedAt: 5,
        source: { type: 'zip', name: 'x.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`,
    }
}

const fields = (): Slot => DBState.db as unknown as Slot
const liveList = (): unknown[] => fields().utilityLibrary as unknown[]
const snapshotOf = (value: unknown): unknown => $state.snapshot(value)

function workspace(id: string, name: string, userIds: string[]): Slot {
    return { id, name, files: [], config: { v: 1, enabledSkills: userIds.map(skillId => ({ src: 'user', id: skillId, hash: 'a'.repeat(64), at: 1 })) } }
}

function installDb(extra: Slot = {}): void {
    DBState.db = { formatversion: 5, characters: [], ...extra } as unknown as Database
}

beforeEach(() => {
    requestSaveNow.mockReset()
    storeAccesses.count = 0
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

describe('T37: delete', () => {
    test('the confirm lists the referencing workspaces; the references stay and resolve as missing; no file is touched', async () => {
        installDb({
            utilityLibrary: [record('one'), record('two')],
            utilityWorkspaces: [workspace('w1', 'First', ['id-one']), workspace('w2', 'Second', ['id-two']), workspace('w3', 'Third', [])],
        })
        const target = liveList()[0]
        const confirm = vi.fn(async (_info: { entry: unknown, referencing: ReferencingWorkspace[] }) => true)
        expect(await deleteLibraryEntry(target, confirm)).toEqual({ ok: true })
        expect(confirm).toHaveBeenCalledTimes(1)
        expect(confirm.mock.calls[0][0]).toMatchObject({ referencing: [{ id: 'w1', name: 'First' }] })
        expect(snapshotOf(fields().utilityLibrary)).toEqual([record('two')])
        const workspaces = fields().utilityWorkspaces as Slot[]
        const resolved = resolveSkillRefs(workspaces[0].config, snapshotOf(fields().utilityLibrary))
        expect(resolved.map(item => item.state)).toEqual(['missing'])
        expect((workspaces[0].config as Slot).enabledSkills).toHaveLength(1)
        expect(storeAccesses.count).toBe(0)
        expect(requestSaveNow).toHaveBeenCalledTimes(1)
    })

    test('declined deletes nothing and saves nothing', async () => {
        installDb({ utilityLibrary: [record('one')] })
        expect(await deleteLibraryEntry(liveList()[0], async () => false)).toEqual({ ok: false, kind: 'declined' })
        expect(liveList()).toHaveLength(1)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('an unreadable record, even one without an id, can be deleted', async () => {
        installDb({ utilityLibrary: [{ v: 7, mystery: true }, 'junk', record('one')] })
        expect(await deleteLibraryEntry(liveList()[0], async () => true)).toEqual({ ok: true })
        expect(snapshotOf(fields().utilityLibrary)).toEqual(['junk', record('one')])
        expect(await deleteLibraryEntry(liveList()[0], async () => true)).toEqual({ ok: true })
        expect(snapshotOf(fields().utilityLibrary)).toEqual([record('one')])
    })

    test('workspacesReferencing ignores bundled references, unreadable configs and non-workspaces', () => {
        installDb({
            utilityWorkspaces: [
                { id: 'a', name: 'A', files: [], config: { v: 1, enabledSkills: [{ src: 'bundled', id: 'id-one', hash: 'a'.repeat(64), at: 1 }] } },
                { id: 'b', name: 'B', files: [], config: { v: 2, enabledSkills: [{ src: 'user', id: 'id-one', hash: 'a'.repeat(64), at: 1 }] } },
                'junk',
                workspace('c', 'C', ['id-one']),
            ],
        })
        expect(workspacesReferencing('id-one')).toEqual([{ id: 'c', name: 'C' }])
    })
})

describe('T37+: the element is found again after the question', () => {
    test('a record inserted before the target during the confirm does not move the delete onto another record', async () => {
        installDb({ utilityLibrary: [record('one'), record('two'), record('three')] })
        const target = liveList()[1]
        const outcome = await deleteLibraryEntry(target, async () => {
            liveList().unshift(record('inserted'))
            return true
        })
        expect(outcome).toEqual({ ok: true })
        expect((snapshotOf(fields().utilityLibrary) as LibraryRecord[]).map(item => item.id)).toEqual(['id-inserted', 'id-one', 'id-three'])
    })

    test('a target removed during the confirm answers changed and deletes nothing else', async () => {
        installDb({ utilityLibrary: [record('one'), record('two')] })
        const target = liveList()[0]
        const outcome = await deleteLibraryEntry(target, async () => {
            liveList().splice(0, 1)
            return true
        })
        expect(outcome).toEqual({ ok: false, kind: 'changed' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual([record('two')])
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a copy of an element is not the element', async () => {
        installDb({ utilityLibrary: [record('one')] })
        expect(await deleteLibraryEntry(snapshotOf(liveList()[0]), async () => true)).toEqual({ ok: false, kind: 'changed' })
        expect(liveList()).toHaveLength(1)
    })

    test('busy work, a restore and a read-only page refuse before the question', async () => {
        installDb({ utilityLibrary: [record('one')] })
        const confirm = vi.fn(async () => true)
        const busy = beginBusy('import')
        expect(await deleteLibraryEntry(liveList()[0], confirm)).toEqual({ ok: false, kind: 'busy' })
        busy.end()
        beginRestoreRun()
        expect(await deleteLibraryEntry(liveList()[0], confirm)).toEqual({ ok: false, kind: 'restoring' })
        resetRestoreInProgressForTests()
        setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
        expect(await deleteLibraryEntry(liveList()[0], confirm)).toEqual({ ok: false, kind: 'readOnly' })
        expect(confirm).not.toHaveBeenCalled()
        expect(liveList()).toHaveLength(1)
    })

    test('a page that turns read-only during the confirm refuses at the second check and deletes nothing', async () => {
        installDb({ utilityLibrary: [record('one')] })
        const outcome = await deleteLibraryEntry(liveList()[0], async () => {
            setPageStorageMode({ kind: 'read-only', reason: 'server-capability' })
            return true
        })
        expect(outcome).toEqual({ ok: false, kind: 'readOnly' })
        expect(liveList()).toHaveLength(1)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })

    test('a restore begun during the confirm refuses at the second check and deletes nothing', async () => {
        installDb({ utilityLibrary: [record('one')] })
        const outcome = await deleteLibraryEntry(liveList()[0], async () => {
            beginRestoreRun()
            return true
        })
        expect(outcome).toEqual({ ok: false, kind: 'restoring' })
        expect(liveList()).toHaveLength(1)
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})

describe('T40: a list this build cannot read', () => {
    test('a container that is not an array is never written and nothing is saved', async () => {
        const container = { v: 9, items: [] }
        installDb({ utilityLibrary: container })
        const confirm = vi.fn(async () => true)
        expect(await deleteLibraryEntry(container, confirm)).toEqual({ ok: false, kind: 'listUnreadable' })
        expect(snapshotOf(fields().utilityLibrary)).toEqual(container)
        expect(confirm).not.toHaveBeenCalled()
        expect(requestSaveNow).not.toHaveBeenCalled()
    })
})
