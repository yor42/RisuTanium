// @vitest-environment node
/**
 * The store mark and the recorded choice of a Sync (#410 S5): a restore is named before anything of this PC's is published,
 * and an answer that was killed is finished, kept for its warning or dropped. `syncRun` runs over the real modules and the
 * recording fake, with a real store2 profile; restores are real commits, the `.bin` importers over the golden files, or a
 * restore point. Synthetic data only. "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ForageLike } from 'src/ts/storage/tests/forageBackedStore'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), keys: vi.fn(async () => []), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) }) },
}))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    forageStorage: { keys: vi.fn(async () => []), getItem: vi.fn(async () => null), setItem: vi.fn(async () => { }), removeItem: vi.fn(async () => { }) },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/storage/store/appStore'), async () => {
    const { appStoreModuleOver } = await import('src/ts/storage/tests/appStoreMock')
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    return appStoreModuleOver(() => forageStorage as unknown as ForageLike) as unknown as typeof import('src/ts/storage/store/appStore')
})
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 },
}))

import { sha256 } from '@noble/hashes/sha2.js'
import { indexBackupEntries } from 'src/ts/drive/backupContainer'
import type { Store2Backend } from 'src/ts/storage/store2/backend/types'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { indexOfCommitKey, importLegacyTree, type ImportRequest } from 'src/ts/storage/store2/legacy/importTree'
import { commitImportStreamed, prepareImportStream } from 'src/ts/storage/store2/legacy/importStream'
import { restorePoint } from 'src/ts/storage/store2/restorePoints'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import type { BaseContentIndex } from 'src/ts/storage/store2/baseContent'
import type { Database } from 'src/ts/storage/database.svelte'
import { buildSmall, fakeLists } from 'src/ts/storage/tests/store2/codecFixtures'
import { createClock, testEnv } from 'src/ts/storage/tests/store2/commitFixtures'
import { loadGolden, readerOver, type Golden } from 'src/ts/storage/tests/store2/legacyFixtures'
import type { Kdf } from '../../rtb/sealed/kdf'
import { readBase } from '../baseRecord'
import { id32ToText } from '../objectIds'
import { clearLandedPageForTests } from '../pullCommit'
import type { SyncAsk } from '../syncAsk'
import { buildLocal, runOf } from '../syncPush'
import { NO_HELD } from '../heldSides'
import { withSyncSession } from '../syncSession'
import { decodeSyncTable } from '../syncTable'
import {
    askOfResult, cutSync, CUT_AT, didOf, editPreset, folderSnapshot, forgeRoot, killedSync, manifestBodyOf, mineAnswer, ownInlayRoot,
    PUSH_PASSWORD, restoreManifest, rootOf, runWorld, snapIdOf, stopOfResult, syncedWorld, targetWorld, tipsInFolder, useAnswer,
    type RunWorld, type TargetWorld,
} from './syncNativeFake'

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const mineId = (n: number): string => snapIdOf(100 + n)
const forgedId = (letter: string): string => letter.repeat(25) + 's'
const restore = (world: RunWorld, note = 'restored'): Promise<void> => editPreset(world.a.backend, note, 'restore')
const edit = (world: RunWorld, note = 'mine'): Promise<void> => editPreset(world.a.backend, note)

// ---------------------------------------------------------------- the real importers

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))
const OPTIONS = { newId: () => 'placeholder-chat-id', now: () => 1_700_000_000_001 }
const accept = { async confirmIncomplete() { return true } }
const PRESETS = [{ name: 'tp1', x: 1 }, { name: 'tp2', y: 2 }]
const GOLDEN = 'fork-full.bin'
let importSeed = 5000

function importRequest(world: RunWorld, golden: Pick<Golden, 'tree' | 'units'>, extra: Partial<ImportRequest> = {}): ImportRequest {
    return {
        source: { tree: golden.tree },
        reader: readerOver(golden.units),
        committer: world.deps.committer as ImportRequest['committer'],
        backend: world.a.backend,
        lists: fakeLists,
        env: testEnv(createClock(), ++importSeed),
        resolve: OPTIONS,
        taskPresets: structuredClone(PRESETS) as unknown as ImportRequest['taskPresets'],
        ...extra,
    }
}

async function importTree(world: RunWorld, golden: Pick<Golden, 'tree' | 'units'>, extra: Partial<ImportRequest> = {}): Promise<void> {
    expect((await importLegacyTree(importRequest(world, golden, extra), accept)).status).toBe('committed')
}

/** The golden library after some use: its first character renamed here and one character more. */
async function newerLibrary(): Promise<Golden> {
    const golden = await loadGolden(GOLDEN)
    const characters = (golden.tree as unknown as { characters: Record<string, unknown>[] }).characters
    characters[0].name = 'Renamed since the backup'
    characters.push(structuredClone((buildSmall(1) as unknown as { characters: Record<string, unknown>[] }).characters[0]))
    return golden
}

/** The golden `.bin` file itself through the streamed importer, as the page runs it. */
async function importGoldenStreamed(world: RunWorld): Promise<void> {
    const bytes = new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'src/ts/drive/tests/binGoldens', GOLDEN)))
    const file = new Blob([bytes as unknown as Uint8Array<ArrayBuffer>])
    const walk = await indexBackupEntries(file)
    const entry = walk.entries.find(held => walk.names.get(held.headerOffset) === 'database.risudat')
    if (entry === undefined) {
        throw new Error('The golden file has no database entry.')
    }
    const golden = await loadGolden(GOLDEN)
    const { source: _source, ...plain } = importRequest(world, golden)
    let verdict = ''
    const request = {
        ...plain,
        stream: { file, entry, omitted: new Map(), minUnits: 0, onPrepared: (got: string) => { verdict = got } },
        yieldToMain: async () => { },
        baseContent: () => indexOfCommitKey({ committer: plain.committer, backend: plain.backend }),
    }
    const prepared = await prepareImportStream(request, accept)
    expect(verdict).toBe('stream')
    if (prepared === 'whole' || 'status' in prepared) {
        throw new Error('The golden file did not stream.')
    }
    expect((await commitImportStreamed(request, prepared, accept)).status).toBe('committed')
}

async function currentKey(world: RunWorld): Promise<string> {
    const classified = classifyCommitRead(await world.a.backend.readCommit())
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    return classified.value.current.key
}

/** A `.bin` of this PC's own library with one character renamed, imported: its JSON, the task presets being the page's own. */
async function restoreFromBin(world: RunWorld): Promise<void> {
    const read = await readTreeBytes(world.a.backend, await currentKey(world))
    if (read.status !== 'ok') {
        throw new Error(`The store reads ${read.status}.`)
    }
    const json: { characters: Record<string, unknown>[], taskPresets?: ImportRequest['taskPresets'] } =
        JSON.parse(JSON.stringify(assembleDatabase(read.tree.manifest, read.tree.source)))
    json.characters[0].name = 'Named as in the backup'
    await importTree(world, { tree: json as unknown as Database, units: new Map() }, { taskPresets: json.taskPresets })
}

/** How many leaves of this PC's store the record's table still knows. */
async function tableHits(world: RunWorld): Promise<number> {
    const outcome = await withSyncSession(world.native, world.native, PUSH_PASSWORD, async session => {
        const read = await readBase(session.native, session.token)
        if (read.kind !== 'ok') {
            throw new Error('The record does not read.')
        }
        const decoded = decodeSyncTable(read.tableBytes)
        if (decoded.status !== 'ok') {
            throw new Error('The base table does not decode.')
        }
        return (await buildLocal(runOf(session, world.deps), decoded.table, new Set(), NO_HELD)).hits
    }, { kdf: cheapKdf })
    if (outcome.kind !== 'ok') {
        throw new Error('The session did not open.')
    }
    return outcome.value
}

/** A backend that runs `before` once, ahead of the first call of `method` for which `due` answers true. */
function hookedBackend(world: RunWorld, method: 'readCommit' | 'readUnits', due: () => boolean, before: () => Promise<void>): Store2Backend {
    let ran = false
    return new Proxy(world.a.deps.backend, {
        get(target, key) {
            const value: unknown = Reflect.get(target, key, target)
            if (typeof value !== 'function') {
                return value
            }
            if (key !== method) {
                return value.bind(target)
            }
            return async (...args: unknown[]) => {
                if (!ran && due()) {
                    ran = true
                    await before()
                }
                return await value.apply(target, args)
            }
        },
    })
}

/** The answer of a question that names a restore, and the proof that the question wrote nothing and is asked again. */
async function expectNamesRestore(world: RunWorld, kind: SyncAsk['case'] = 'publish'): Promise<SyncAsk> {
    const asked = askOfResult(await world.sync())
    expect(asked.case).toBe(kind)
    expect(asked.warnings.restored).toBe('yes')
    const after = folderSnapshot(world)
    expect(askOfResult(await world.sync()).fingerprint).toEqual(asked.fingerprint)
    expect(folderSnapshot(world)).toEqual(after)
    return asked
}

/** Publish was chosen: it is not asked again, and a later edit goes up without a question. */
async function publishThenQuiet(world: RunWorld, asked: SyncAsk): Promise<void> {
    expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
    expect(didOf(await world.sync()).action).toBe('unchanged')
    await edit(world, 'later')
    expect(didOf(await world.sync()).action).toBe('pushed')
}

// ---------------------------------------------------------------- S5-BIN

describe('S5-BIN: a real import or restore point is named before this PC\'s data goes up (guard; mutant MS54)', () => {
    /** A PC whose newer library is its base, over a folder it published first; `point` is the older library's manifest. */
    async function boundWorld(): Promise<{ world: RunWorld, point: string }> {
        const world = await runWorld()
        world.native.roots.clear()
        await importTree(world, await loadGolden(GOLDEN))
        const point = await currentKey(world)
        await importTree(world, await newerLibrary())
        expect(didOf(await world.sync()).action).toBe('pushed')
        return { world, point }
    }

    const RESTORES: readonly (readonly [string, (world: RunWorld, point: string) => Promise<void>])[] = [
        ['(a) an older .bin through importLegacyTree', async world => { await importTree(world, await loadGolden(GOLDEN)) }],
        ['(b) an older .bin through the stream importer', async world => { await importGoldenStreamed(world) }],
        ['(c) an in-app restore point', async (world, point) => {
            expect((await restorePoint(world.deps.committer as ImportRequest['committer'], world.a.backend, point)).status).toBe('restored')
        }],
    ]

    test.each(RESTORES)('%s: publish, then quiet', async (_name, restoreOlder) => {
        const { world, point } = await boundWorld()
        await restoreOlder(world, point)
        expect(await tableHits(world)).toBeGreaterThan(0)
        await publishThenQuiet(world, await expectNamesRestore(world))
    })

    test.each(RESTORES)('%s with a tip above: diverged names it', async (_name, restoreOlder) => {
        const { world, point } = await boundWorld()
        forgeRoot(world, rootOf(world.a, mineId(1)), forgedId('e'), { lineage: [mineId(1)] })
        await restoreOlder(world, point)
        expect(await tableHits(world)).toBeGreaterThan(0)
        await expectNamesRestore(world, 'diverged')
    })
})

// ---------------------------------------------------------------- S5-MARK

describe('S5-MARK: the record\'s mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70)', () => {
    test.each(['before:pushPublishRoot', 'after:pushPublishRoot', 'before:pushAdvance'])('(a) a push killed at %s, then a restore: asked', async point => {
        const world = await syncedWorld()
        await edit(world)
        await killedSync(world, point)
        await restore(world)
        await expectNamesRestore(world)
    })

    test('(b) a damaged record replaced by Publish, then a restore: asked', async () => {
        const world = await syncedWorld()
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.recordDamaged).toBe(true)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        await restore(world)
        await expectNamesRestore(world)
    })

    async function pulledWorld(): Promise<RunWorld> {
        const world = await syncedWorld()
        await world.advanceB('one')
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()
        return world
    }

    test('(c) a pull without a question lands, then an edit: pushed without a question', async () => {
        const world = await pulledWorld()
        await edit(world)
        expect(didOf(await world.sync()).action).toBe('pushed')
    })

    test('(c) a pull without a question lands, then a .bin restore of the same library: asked', async () => {
        const world = await pulledWorld()
        await restoreFromBin(world)
        expect(await tableHits(world)).toBeGreaterThan(0)
        await expectNamesRestore(world)
    })

    test('(d) a restore equal to the base: unchanged, then asked once after an edit', async () => {
        const world = await syncedWorld()
        await restoreManifest(world, await manifestBodyOf(world))
        expect(didOf(await world.sync()).action).toBe('unchanged')
        await edit(world)
        await publishThenQuiet(world, await expectNamesRestore(world))
    })

    test.each([
        // The first read of the commit key is the mark the run is judged on; the restore lands before the second.
        ['between the classification and the build', 'readCommit', 2],
        ['while the build reads', 'readUnits', 1],
    ] as const)('(e) the store replaced %s: moved, nothing written', async (_name, method, at) => {
        const world = await syncedWorld()
        await edit(world)
        const begin = vi.spyOn(world.native, 'pushBegin')
        const before = folderSnapshot(world)
        let calls = 0
        const backend = hookedBackend(world, method, () => ++calls === at, () => restore(world))
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('moved')
        expect(begin).not.toHaveBeenCalled()
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('(e) the store replaced before a rebuild: moved, no root, and the next Sync names it', async () => {
        const world = await syncedWorld()
        await edit(world)
        const roots = world.native.roots.size
        const real = world.native.putObjects.bind(world.native)
        let armed = true
        vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
            const leaf = frames.find(frame => frame.kind === 1)
            if (!armed || leaf === undefined) {
                return await real(token, frames)
            }
            armed = false
            await restore(world)
            world.native.mismatch.add(id32ToText(leaf.oid))
            try {
                return await real(token, frames)
            } finally {
                world.native.mismatch.clear()
            }
        })
        const begin = vi.spyOn(world.native, 'pushBegin')
        expect(stopOfResult(await world.sync()).code).toBe('moved')
        expect(begin).toHaveBeenCalledTimes(1)
        expect(world.native.roots.size).toBe(roots)
        await expectNamesRestore(world)
    })

    test('(f) a record without a mark, and a restore that mints every unit key anew: asked', async () => {
        const world = await runWorld()
        world.native.roots.clear()
        expect((await world.a.run()).kind).toBe('published')
        expect(world.native.record?.mark).toBeUndefined()
        const empty: BaseContentIndex = { from: null, units: new Map(), stats: { units: 0, bytes: 0, skipped: 0, backendError: false } }
        await importTree(world, await loadGolden(GOLDEN), { baseContent: async () => empty })
        expect(await tableHits(world)).toBe(0)
        await expectNamesRestore(world)
    })

    test('(g) the store replaced inside the begin: the old data goes up, and the next Sync names the restore (mutant MS55)', async () => {
        const world = await syncedWorld()
        await edit(world)
        const real = world.native.pushBegin.bind(world.native)
        const begin = vi.spyOn(world.native, 'pushBegin').mockImplementationOnce(async (...args) => {
            await restore(world)
            return await real(...args)
        })
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(begin).toHaveBeenCalledTimes(1)
        await expectNamesRestore(world)
    })

    test('(g) the store replaced between the last comparison and the begin: the mark of the comparison is recorded (mutant MS55)', async () => {
        const world = await syncedWorld()
        await edit(world)
        // The presence check is the last native call before the mark comparison, so the next read of the commit key is that comparison.
        let asked = false
        world.native.onCall = name => { asked ||= name === 'need' }
        let ran = false
        const backend = new Proxy(world.a.deps.backend, {
            get(target, key) {
                const value: unknown = Reflect.get(target, key, target)
                if (key !== 'readCommit') {
                    return typeof value === 'function' ? value.bind(target) : value
                }
                return async () => {
                    const read = await target.readCommit()
                    if (asked && !ran) {
                        ran = true
                        await restore(world)
                    }
                    return read
                }
            },
        })
        expect(didOf(await world.sync(undefined, { backend })).action).toBe('pushed')
        expect(ran).toBe(true)
        await expectNamesRestore(world)
    })

    test('(h) a push killed before its root, then a restore equal to the base: asked, and after Publish no more (mutant MS70)', async () => {
        const world = await syncedWorld()
        const before = await manifestBodyOf(world)
        await edit(world)
        await killedSync(world, 'before:pushPublishRoot')
        await restoreManifest(world, before)
        const asked = await expectNamesRestore(world)
        expect(asked.dirty).toBe(false)
        await publishThenQuiet(world, asked)
    })
})

// ---------------------------------------------------------------- S5-WARN, S5-MAYBE

describe('S5-WARN: a warning joins the question the tables give (guard; mutant MS15)', () => {
    test('diverged', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await restore(world)
        await expectNamesRestore(world, 'diverged')
    })

    test('competing', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        await world.advanceB('one')
        forgeRoot(world, like, forgedId('h'), { lineage: [world.snapId] })
        await restore(world)
        await expectNamesRestore(world, 'competing')
    })

    async function rolledBack(): Promise<RunWorld> {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()
        world.native.roots.delete(t)
        return world
    }

    test('rollback', async () => {
        const world = await rolledBack()
        await restore(world)
        await expectNamesRestore(world, 'rollback')
    })

    test('nothing to publish: the restore is no warning', async () => {
        const world = await rolledBack()
        await restoreManifest(world, await manifestBodyOf(world))
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('rollback')
        expect(asked.warnings.restored).toBeNull()
    })

    test('`interrupted` alone turns no push into a question', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        await killedSync(world, 'after:pullBegin')
        world.native.roots.delete(t)
        await edit(world)
        const did = didOf(await world.sync())
        expect(did.action).toBe('pushed')
        expect(did.notice?.kind).toBe('interrupted')
    })
})

describe('S5-MAYBE: a missing base table may hide a restore (guard)', () => {
    async function withoutTable(): Promise<RunWorld> {
        const world = await syncedWorld()
        world.native.tables.delete(world.native.record?.base?.tableGen as number)
        return world
    }

    test('with a change: publish, and Cancel writes nothing', async () => {
        const world = await withoutTable()
        await edit(world)
        const before = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('publish')
        expect(asked.warnings.table).toBe(true)
        expect(askOfResult(await world.sync()).fingerprint).toEqual(asked.fingerprint)
        expect(folderSnapshot(world)).toEqual(before)
    })

    test('without a change: unchanged', async () => {
        const world = await withoutTable()
        const before = folderSnapshot(world)
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(folderSnapshot(world)).toEqual(before)
    })
})

// ---------------------------------------------------------------- S5-CHOICE

const KILL_POINTS = [
    'after:pushBegin', 'after:putObjects', 'after:pushPrepare', 'before:pushPublishRoot', 'after:pushPublishRoot', 'before:pushAdvance',
]

/** A PC that answered `diverged` or `join` with Mine and was killed at `point`. */
async function killedMine(from: 'diverged' | 'join', point: string): Promise<{ world: RunWorld, t: string }> {
    let world: RunWorld
    let t: string
    if (from === 'diverged') {
        world = await syncedWorld()
        t = await world.advanceB('one')
        await edit(world)
    } else {
        world = await runWorld()
        t = world.snapId
    }
    const asked = askOfResult(await world.sync())
    expect(asked.case).toBe(from)
    await killedSync(world, point, mineAnswer(asked))
    expect(world.native.record?.pending).toMatchObject({ kind: 'push' })
    expect(world.native.record?.pending?.choice).not.toBeNull()
    return { world, t }
}

const KILLED = (['diverged', 'join'] as const).flatMap(from => KILL_POINTS.map(point => [from, point] as const))

describe('S5-CHOICE: a killed Mine is finished without a question (guard; mutant MS17)', () => {
    test.each(KILLED)('%s, killed at %s: finished, with an edit made between', async (from, point) => {
        const { world } = await killedMine(from, point)
        await edit(world, 'made between')
        const did = didOf(await world.sync())
        expect(['resolved', 'pushed']).toContain(did.action)
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(world.native.record?.pending).toBeNull()
        // The root the run ended on holds the edit: nothing is left to push.
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('a sync outside the choice drops it for good: after Cancel and the removal of that sync it does not resume', async () => {
        const { world } = await killedMine('join', 'before:pushPublishRoot')
        const outside = await world.advanceB('one')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(asked.interrupted).toBe(true)
        // The drop leaves the push pending without its choice.
        expect(world.native.record?.pending).toMatchObject({ kind: 'push', choice: null })
        world.native.roots.delete(outside)
        expect(askOfResult(await world.sync()).case).toBe('join')
        expect(world.native.record?.pending).toMatchObject({ kind: 'push', choice: null })
    })
})

describe('S5-CHOICE: a resumed Mine publishes under a new id (guard)', () => {
    test('the root had arrived and its verify fails at the next run: finished under another id', async () => {
        const { world } = await killedMine('diverged', 'after:pushPublishRoot')
        const first = world.native.record?.pending?.snapId as string
        world.native.failVerify.add(first)
        const did = didOf(await world.sync())
        expect(did.action).toBe('resolved')
        expect(world.native.record?.base?.snapId).not.toBe(first)
        expect(rootOf(world.a, world.native.record?.base?.snapId as string).supersedes).toContain(first)
    })
})

describe('S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66)', () => {
    test.each(KILLED)('%s, killed at %s: asked, naming it, until Publish finishes', async (from, point) => {
        const { world } = await killedMine(from, point)
        const choice = world.native.record?.pending?.choice
        await restore(world)
        const first = askOfResult(await world.sync())
        expect(first.warnings.restored).toBe('yes')
        // A root that had not arrived leaves the choice in the record, unchanged by the question; one that had is adopted.
        if (world.native.record?.pending !== null) {
            expect(world.native.record?.pending?.choice).toEqual(choice)
        } else {
            expect(['after:pushPublishRoot', 'before:pushAdvance']).toContain(point)
        }
        const after = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.fingerprint).toEqual(first.fingerprint)
        expect(folderSnapshot(world)).toEqual(after)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(tipsInFolder(world)).toHaveLength(1)
        expect(world.native.record?.pending).toBeNull()
    })

    /** A join's Publish killed, a restore, and every root gone: T1 over a kept choice. */
    async function emptiedFolder(): Promise<RunWorld> {
        const { world } = await killedMine('join', 'before:pushPublishRoot')
        await restore(world)
        world.native.roots.clear()
        return world
    }

    test('every root gone: publish names the restore; Mine is one begin with a choice and one tip', async () => {
        const world = await emptiedFolder()
        const asked = await expectNamesRestore(world)
        const begin = vi.spyOn(world.native, 'pushBegin')
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(begin).toHaveBeenCalledTimes(1)
        expect(begin.mock.calls[0][2]).toMatchObject({ kind: 'mine' })
        expect(tipsInFolder(world)).toHaveLength(1)
    })

    test('a crash before that begin: asked again, the restore named', async () => {
        const world = await emptiedFolder()
        const asked = askOfResult(await world.sync())
        await killedSync(world, 'before:pushBegin', mineAnswer(asked))
        await expectNamesRestore(world)
    })

    test('a crash after that begin: resumed without a question', async () => {
        const world = await emptiedFolder()
        const asked = askOfResult(await world.sync())
        await killedSync(world, 'after:pushBegin', mineAnswer(asked))
        expect(didOf(await world.sync()).action).toBe('resolved')
        expect(tipsInFolder(world)).toHaveLength(1)
    })

    test('a dropped choice leaves its mark: T1 over a restore still asks (mutant MS59)', async () => {
        const { world } = await killedMine('join', 'before:pushPublishRoot')
        await world.advanceB('one')
        expect(askOfResult(await world.sync()).interrupted).toBe(true)
        expect(world.native.record?.pending).toMatchObject({ kind: 'push', choice: null })
        expect(world.native.record?.mark).toBeDefined()
        await restore(world)
        world.native.roots.clear()
        await expectNamesRestore(world)
    })

    test('Use on diverged instead: one write replaces the push, the sync becomes the base', async () => {
        const { world, t } = await killedMine('diverged', 'before:pushPublishRoot')
        await restore(world)
        const asked = askOfResult(await world.sync())
        const begin = vi.spyOn(world.native, 'pullBegin')
        const drop = vi.spyOn(world.native, 'choiceDrop')
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(begin.mock.calls[0][1].over).toMatchObject({ kind: 'push' })
        expect(drop).not.toHaveBeenCalled()
        expect(world.native.record?.base?.snapId).toBe(t)
        expect(world.native.record?.pending).toBeNull()
    })

    /** A Publish over the base killed with its choice, then a restore that leaves this PC equal to its base. */
    async function equalToBase(): Promise<RunWorld> {
        const world = await syncedWorld()
        const base = await manifestBodyOf(world)
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('publish')
        await killedSync(world, 'before:pushPublishRoot', mineAnswer(asked))
        await restoreManifest(world, base)
        return world
    }

    test('equal to the base with a tip above: pulled without a question', async () => {
        const world = await equalToBase()
        const above = await world.advanceB('one')
        expect(didOf(await world.sync()).action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(above)
        expect(world.native.record?.pending).toBeNull()
    })

    test('equal to the base with the base the only tip: unchanged twice, the record kept, and asked after an edit', async () => {
        const world = await equalToBase()
        const before = JSON.stringify(world.native.record)
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(JSON.stringify(world.native.record)).toBe(before)
        expect(didOf(await world.sync()).action).toBe('unchanged')
        expect(JSON.stringify(world.native.record)).toBe(before)
        await edit(world)
        await expectNamesRestore(world)
    })
})

describe('S5-CHOICE-TABLE: a base table lost before the resume (guard)', () => {
    const dropTable = (world: RunWorld): void => {
        world.native.tables.delete(world.native.record?.base?.tableGen as number)
    }

    test('not noted in the choice: asked once, and Publish finishes', async () => {
        const { world } = await killedMine('diverged', 'before:pushPublishRoot')
        dropTable(world)
        const before = folderSnapshot(world)
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.table).toBe(true)
        expect(folderSnapshot(world)).toEqual(before)
        expect(didOf(await world.sync(mineAnswer(asked))).action).toBe('pushed')
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('noted in the choice: resumed', async () => {
        const world = await syncedWorld()
        dropTable(world)
        await edit(world)
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.table).toBe(true)
        await killedSync(world, 'before:pushPublishRoot', mineAnswer(asked))
        expect(didOf(await world.sync()).action).toBe('resolved')
        expect(tipsInFolder(world)).toHaveLength(1)
    })
})

// ---------------------------------------------------------------- S5-MARK2

describe('S5-MARK2: the mark of a pull survives what finishes or replaces it (guard)', () => {
    test('(a) a "theirs" over two tips killed after the landing, then a .bin restore: S goes up, then the restore is asked', async () => {
        const { world, like, target } = await targetWorld()
        const v = forgeRoot(world, like, forgedId('v'), { lineage: [world.snapId] })
        const first = askOfResult(await world.sync())
        expect(first.case).toBe('competing')
        await cutSync(world, 'after:pullAdvance', useAnswer(first, target))
        expect(world.native.record?.pending).toMatchObject({ kind: 'push' })
        await restoreFromBin(world)
        world.native.log.length = 0

        const asked = askOfResult(await world.sync())

        expect(world.native.log).toContain('pushPublishRoot')
        const s = tipsInFolder(world)
        expect(s).toHaveLength(1)
        expect(rootOf(world.b, s[0]).supersedes).toContain(v)
        expect(asked.case).toBe('publish')
        expect(asked.warnings.restored).toBe('yes')
        expect(await tableHits(world)).toBeGreaterThan(0)
    })

    /** A pull whose commit landed with the record still `committing`, then recorded and finished by a later run. */
    async function finishedLater(): Promise<RunWorld> {
        const { world, target } = await targetWorld()
        await cutSync(world, CUT_AT.committing)
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', committing: true, landed: false })
        world.native.log.length = 0
        didOf(await world.sync())
        expect(world.native.log).toContain('pullLanded')
        expect(world.native.record?.base?.snapId).toBe(target)
        expect(world.native.record?.pending).toBeNull()
        clearLandedPageForTests()
        return world
    }

    test('(b) a landed pull recorded by a later run, then an edit: pushed without a question', async () => {
        const world = await finishedLater()
        await edit(world)
        expect(didOf(await world.sync()).action).toBe('pushed')
    })

    test('(b) a landed pull recorded by a later run, then a .bin restore: asked', async () => {
        const world = await finishedLater()
        await restoreFromBin(world)
        expect(await tableHits(world)).toBeGreaterThan(0)
        await expectNamesRestore(world)
    })

    /** A "use" of a sync with an inlay of its own, damaged so that it breaks behind its begin: the ask that follows. */
    async function brokenUse(held: TargetWorld, v: string, oid: Uint8Array): Promise<SyncAsk> {
        const { world } = held
        const first = askOfResult(await world.sync())
        world.native.damaged.add(id32ToText(oid))
        const begin = vi.spyOn(world.native, 'pullBegin')
        const broke = askOfResult(await world.sync(useAnswer(first, v)))
        expect(begin).toHaveBeenCalledTimes(1)
        expect(broke.broken?.snapId).toBe(v)
        return broke
    }

    test('(c) a "use" that breaks behind its begin after a landed pull with no restore: not said to be restored', async () => {
        const held = await targetWorld()
        const { world } = held
        await cutSync(world, CUT_AT.landed)
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', landed: true })
        // With no restore a landed pull is finished without a question, so the "use" begins after that.
        didOf(await world.sync())
        clearLandedPageForTests()
        const oid = ownInlayRoot(held, forgedId('v'))
        expect((await brokenUse(held, forgedId('v'), oid)).warnings.restored).toBeNull()
    })

    test('(c) a restore after the landing, and the "use" that replaces the pull breaks behind its begin: restored', async () => {
        const held = await targetWorld()
        const { world, target } = held
        await cutSync(world, CUT_AT.landed)
        await restore(world)
        world.native.roots.delete(target)
        const oid = ownInlayRoot(held, forgedId('v'))
        expect((await brokenUse(held, forgedId('v'), oid)).warnings.restored).toBe('yes')
        expect(askOfResult(await world.sync()).warnings.restored).toBe('yes')
    })
})

// ---------------------------------------------------------------- S5-CHOICE-RESTORE, a "use" on join

describe('S5-CHOICE-RESTORE: a "use" on join over a killed Mine and a restore (guard; mutants MS58, MS59)', () => {
    test('one write replaces the push, the sync becomes the base', async () => {
        const { world, t } = await killedMine('join', 'before:pushPublishRoot')
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.restored).toBe('yes')
        const begin = vi.spyOn(world.native, 'pullBegin')
        const drop = vi.spyOn(world.native, 'choiceDrop')
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(begin.mock.calls[0][1].over).toMatchObject({ kind: 'push' })
        expect(drop).not.toHaveBeenCalled()
        expect(world.native.record?.base?.snapId).toBe(t)
        expect(world.native.record?.pending).toBeNull()
    })

    test('a "use" that breaks behind its begin: that run, the next, and an emptied folder still name the restore', async () => {
        const world = await runWorld()
        const v = forgedId('v')
        const oid = ownInlayRoot({ world, like: rootOf(world.b, world.snapId), target: v }, v)
        const first = askOfResult(await world.sync())
        expect(first.case).toBe('join')
        await killedSync(world, 'before:pushPublishRoot', mineAnswer(first))
        await restore(world)
        const asked = askOfResult(await world.sync())
        expect(asked.warnings.restored).toBe('yes')
        world.native.damaged.add(id32ToText(oid))
        const begin = vi.spyOn(world.native, 'pullBegin')

        const broke = askOfResult(await world.sync(useAnswer(asked, v)))

        expect(begin).toHaveBeenCalledTimes(1)
        expect(broke.broken?.snapId).toBe(v)
        expect(broke.warnings.restored).toBe('yes')
        expect(askOfResult(await world.sync()).warnings.restored).toBe('yes')
        world.native.roots.clear()
        await expectNamesRestore(world)
    })
})
