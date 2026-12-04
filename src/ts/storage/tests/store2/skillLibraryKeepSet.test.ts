// @vitest-environment node
/**
 * The asset keep-set over a stored tree that holds a skill library (#1267 S3a): the real encoder with the real list
 * derivation writes the tree, and the real `buildClosureAssetKeepSet` over the real backend reader holds the archive of a
 * readable record and the one an entry this build cannot read names, and no other `sk-` name. Once the records are removed
 * by a commit and the replaced tree is no longer retained, the archive is an ordinary sweep candidate.
 *
 * Titles: `reproducer` fails when the config asset list does not name the library files or keeps them after the last tree that
 * names them is gone; `guard` passes before and after.
 * A mocked backend says nothing about a native one.
 */
import { describe, expect, test } from 'vitest'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { ADMISSION_INTERVAL_MS, IMPORT_REPLACES_BASE } from 'src/ts/storage/store2/commit'
import { RETAINED_MAX } from 'src/ts/storage/store2/commitKey'
import { createListDerivation } from 'src/ts/storage/store2/lists'
import { Store2Session } from 'src/ts/storage/store2/session'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { buildClosureAssetKeepSet, runAssetSweep, type AssetSweepEnv, type AssetSweepResult } from 'src/ts/storage/store2/sweep'
import { createBackendClosureReader } from 'src/ts/storage/store2/sweep/backendReader'
import type { Database } from 'src/ts/storage/database.svelte'
import { createClock, seedTree, startStore2, testEnv, type Store2Kit } from 'src/ts/storage/tests/store2SaveKit'
import { parsedCommit } from './commitFixtures'
import { flushConfirming } from './flushConfirmBackend'
import { asDatabase, buildSmall, type Obj } from './codecFixtures'

const DAY = 24 * 60 * 60 * 1000
const T0 = 1_900_000_000_000

const HEX_ONE = 'e1'.repeat(32)
const HEX_HIDDEN = 'e2'.repeat(32)
const HEX_OTHER = 'e3'.repeat(32)
const ONE = `assets/sk-${HEX_ONE}.risuskill`
const HIDDEN = `assets/sk-${HEX_HIDDEN}.risuskill`
const OTHER = `assets/sk-${HEX_OTHER}.risuskill`

function libraryDatabase(library: unknown): Database {
    return asDatabase({ ...buildSmall(2) as unknown as Obj, utilityLibrary: library })
}

const LIBRARY = (): Obj[] => [
    { v: 1, id: 'skill-one', kind: 'skill', name: 'Skill one', asset: ONE },
    { v: 99, future: { deep: [{ archive: HIDDEN }] } },
]

async function keepOf(backend: ReturnType<typeof createMemoryBackend>) {
    const result = await buildClosureAssetKeepSet({ commitKey: await parsedCommit(backend), reader: createBackendClosureReader(backend), residentRefs: [], writtenThisPage: [] })
    if (result.status !== 'complete') {
        throw new Error(`The keep-set is ${result.status}.`)
    }
    return result.keep
}

describe('the asset keep-set of a tree that holds a skill library', () => {
    test('T11 reproducer: the archives of a readable record and of an entry this build cannot read are held, an unnamed sk- file is not', async () => {
        const memory = createMemoryBackend()
        await seedTree(memory, libraryDatabase(LIBRARY()), testEnv(createClock(), 11), createListDerivation())

        const keep = await keepOf(memory)

        expect(keep.holds(ONE)).toBe(true)
        expect(keep.holds(HIDDEN)).toBe(true)
        expect(keep.holds(OTHER)).toBe(false)
    })

    test('T11 reproducer: a container that is not an array keeps the files it names', async () => {
        const memory = createMemoryBackend()
        await seedTree(memory, libraryDatabase({ v: 2, future: [{ archive: ONE }] }), testEnv(createClock(), 12), createListDerivation())

        expect((await keepOf(memory)).holds(ONE)).toBe(true)
    })
})

describe('an archive whose records were removed', () => {
    async function commitEdit(kit: Store2Kit, edit: (db: Database) => void, seed: number): Promise<void> {
        const db = JSON.parse(JSON.stringify(kit.seedDb)) as Database
        edit(db)
        const encoder = createSaveEncoder({ previous: kit.context.previous, lists: createListDerivation(), env: testEnv(kit.clock, seed) })
        const plan = await encoder.plan(db, { marked: new Set(), modules: true, whole: true })
        const result = await kit.committer.commit(await kit.committer.readCommit(), { ...plan.commitRequest(), carry: IMPORT_REPLACES_BASE })
        expect(result.status).toBe('committed')
    }

    async function passAt(session: Store2Session, store: ReturnType<typeof createMemoryByteStore>, now: number): Promise<AssetSweepResult> {
        const env: AssetSweepEnv = {
            session, store, now: () => now, residentRefs: () => [], writtenCount: () => 0, writtenThisPage: () => [],
            peers: async () => 'alone', shouldStop: () => false, release: () => { }, hold: remove => remove(),
        }
        return runAssetSweep(env)
    }

    async function sessionOver(memory: ReturnType<typeof createMemoryBackend>): Promise<Store2Session> {
        return Store2Session.open(createMemoryByteStore(), { kind: 'tauri', backend: flushConfirming(memory).backend, upstreamMainFile: async () => false })
    }

    test('T11 reproducer: kept while the replaced tree is retained, a candidate once it is not', async () => {
        const kit = await startStore2({ db: libraryDatabase(LIBRARY()), kind: 'tauri', lists: createListDerivation() })
        const treeA = kit.seeded.manifestKey
        kit.clock.advance(ADMISSION_INTERVAL_MS + 1)
        await commitEdit(kit, db => { delete (db as unknown as Obj).utilityLibrary }, 50)
        expect((await kit.commitKey()).retained.map(entry => entry.key), 'precondition: tree A is retained').toContain(treeA)

        const store = createMemoryByteStore()
        store.files.set(ONE, new Uint8Array([1]))
        store.files.set(HIDDEN, new Uint8Array([1]))
        const session = await sessionOver(kit.memory)
        expect(await passAt(session, store, T0)).toMatchObject({ phase: 'recorded', candidates: 0 })
        expect(await passAt(session, store, T0 + DAY + 1)).toMatchObject({ phase: 'swept', deleted: 0 })
        expect(store.files.has(ONE) && store.files.has(HIDDEN), 'a retained tree still names both archives').toBe(true)

        for (let i = 0; i < RETAINED_MAX + 2; i++) {
            kit.clock.advance(ADMISSION_INTERVAL_MS + 1)
            await commitEdit(kit, db => { delete (db as unknown as Obj).utilityLibrary; db.mainPrompt = `later-${i}` }, 100 + i)
        }
        const key = await kit.commitKey()
        expect(key.retained.map(entry => entry.key), 'precondition: tree A is no longer retained').not.toContain(treeA)
        expect(key.pins, 'precondition: no pin holds tree A').toEqual([])

        const later = await sessionOver(kit.memory)
        expect(await passAt(later, store, T0 + 3 * DAY)).toMatchObject({ phase: 'swept', candidates: 2, deleted: 0 })
        expect(await passAt(later, store, T0 + 4 * DAY + 1)).toMatchObject({ phase: 'swept', deleted: 2 })
        expect(store.files.has(ONE) || store.files.has(HIDDEN)).toBe(false)
    })
})
