// @vitest-environment node
/**
 * Restoring a manifest that names one unit from several positions. A commit that keys its units by content (a sync pull)
 * gives every empty shard, and every empty plugin-storage bucket, the same key; the tree check reads each distinct key
 * once and still holds every entry to its own length and checksum.
 *
 * The tree is the real encoder's and the commit the real committer's; only the choice of one key per distinct unit is made
 * here.
 */
import { describe, expect, test } from 'vitest'
import { createMemoryBackend, type UnitWrite } from 'src/ts/storage/store2/backend'
import { ADMISSION_INTERVAL_MS, IMPORT_REPLACES_BASE, type BuildContext, type BuiltCommit } from 'src/ts/storage/store2/commit'
import { assembleDatabase, unitMapSource } from 'src/ts/storage/store2/codec/assemble'
import { isWrittenUnit } from 'src/ts/storage/store2/codec/types'
import {
    encodeUnit, newManifestKey, newShardKey, newUnitKey, PARENT_UNIT_TYPES, readUnit, refOfFrame, refsOf, UNIT_TYPE,
    type Manifest, type Ref, type UnitBody, type UnitType,
} from 'src/ts/storage/store2/format'
import { PATH_TYPES, withReplacedRefs } from 'src/ts/storage/store2/recoveryPick'
import {
    committerOf, createClock, parsedCommit, seedStore, testEnv, treeRequest,
} from 'src/ts/storage/tests/store2/commitFixtures'
import { buildSmall, encodeWith } from 'src/ts/storage/tests/store2/codecFixtures'

/** A change to the manifest the build is about to write. */
type Tamper = (manifest: Manifest) => void

function sourceDatabase() {
    const db = buildSmall(1)
    db.pluginCustomStorage = {}
    return db
}

/** The encoder's tree of `sourceDatabase`, to be written under one key for each distinct unit. */
function sharedTree() {
    const tree = encodeWith(sourceDatabase())
    const bytesByTail = new Map(tree.units.filter(isWrittenUnit).map(unit => [unit.key.slice('store2/'.length), unit.bytes]))

    function build(context: BuildContext, tamper: Tamper = () => {}): BuiltCommit {
        const refs = new Map<string, Ref>()
        const keyOfContent = new Map<string, Ref>()
        const units: UnitWrite[] = []
        const visit = (type: UnitType, body: UnitBody): void => {
            for (const target of refsOf(type, body)) {
                if (refs.has(target.tail)) {
                    continue
                }
                const childType = PATH_TYPES[target.path]
                let bytes = bytesByTail.get(target.tail) as Uint8Array
                if (PARENT_UNIT_TYPES.has(childType)) {
                    const read = readUnit(bytes, childType)
                    if (read.status !== 'ok') {
                        throw new Error(`The unit ${target.tail} is ${read.status}.`)
                    }
                    const child = read.value.body
                    if (refsOf(childType, child).length > 0) {
                        visit(childType, child)
                        bytes = encodeUnit(childType, withReplacedRefs(childType, child, refs))
                    }
                }
                const content = Buffer.from(bytes).toString('base64')
                let ref = keyOfContent.get(content)
                if (ref === undefined) {
                    const key = childType === UNIT_TYPE.shard ? context.mint.shard() : context.mint.unit()
                    ref = refOfFrame(key, bytes)
                    keyOfContent.set(content, ref)
                    units.push({ key, bytes })
                }
                refs.set(target.tail, ref)
            }
        }
        visit(UNIT_TYPE.manifest, tree.manifest)
        const body: Manifest = { ...withReplacedRefs(UNIT_TYPE.manifest, tree.manifest, refs), seq: context.seq, createdAt: context.now }
        tamper(body)
        return { units, manifest: { key: context.mint.manifest(), body } }
    }

    return { tree, build }
}

/** The tail that more than one entry of `refs` names. */
function sharedTail(refs: readonly Ref[]): { tail: string, entries: number[] } {
    for (const [tail] of refs) {
        const entries = refs.flatMap((ref, index) => (ref[0] === tail ? [index] : []))
        if (entries.length > 1) {
            return { tail, entries }
        }
    }
    throw new Error('No two entries share a key.')
}

async function committed(tamper?: Tamper) {
    const backend = createMemoryBackend()
    const clock = createClock()
    await seedStore(backend, testEnv(clock, 1))
    const committer = committerOf(backend, clock, 100)
    const { tree, build } = sharedTree()
    // The commit declares its unit count before the build, so a dry run counts them.
    const env = testEnv(clock, 200)
    const dryMint = { shard: () => newShardKey(env), unit: () => newUnitKey(env), manifest: () => newManifestKey(env) }
    const newUnits = build({ mint: dryMint, seq: 1, now: env.now() }).units.length + 1
    const shared = await committer.commit(await committer.readCommit(), {
        newUnits, label: 'import', force: true, carry: IMPORT_REPLACES_BASE,
        build: context => build(context, tamper),
    })
    if (shared.status !== 'committed') {
        throw new Error(`Expected committed, got ${JSON.stringify(shared)}.`)
    }
    clock.advance(ADMISSION_INTERVAL_MS + 1)
    expect((await committer.commit(await committer.readCommit(), treeRequest(0, { tag: 'later' }))).status).toBe('committed')

    const readManifest = async (key: string): Promise<Manifest> => {
        const bytes = (await backend.readUnits([key])).get(key) as Uint8Array
        const read = readUnit(bytes, UNIT_TYPE.manifest)
        if (read.status !== 'ok') {
            throw new Error(`The manifest is ${read.status}.`)
        }
        return read.value.body as Manifest
    }
    const manifest = await readManifest(shared.manifestKey)
    const remove = async (key: string) => {
        await backend.removeBatch([key], (await backend.readCommit()).token, (await backend.readFence()).token)
    }
    const restore = async () => committer.restore(await committer.readCommit(), shared.manifestKey)
    return { backend, tree, manifestKey: shared.manifestKey, manifest, readManifest, remove, restore }
}

const PARTS = {
    'shard': (manifest: Manifest) => manifest.shards,
    'plugin-storage bucket': (manifest: Manifest) => manifest.fixed.pluginStorage.refs,
} as const

describe('restore over a manifest that names a unit more than once', () => {
    test('one shard key and one bucket key are each named from several positions', async () => {
        const { manifest } = await committed()
        expect(sharedTail(PARTS.shard(manifest)).entries.length).toBeGreaterThan(1)
        expect(sharedTail(PARTS['plugin-storage bucket'](manifest)).entries.length).toBeGreaterThan(1)
    })

    test('restores, and the current manifest reads back as the database that was committed', async () => {
        const world = await committed()
        expect((await world.restore()).status).toBe('committed')

        const current = (await parsedCommit(world.backend)).current!.key
        expect(current).toBe(world.manifestKey)
        const units = await world.backend.readUnits((await world.backend.listStore2()))
        const restored = assembleDatabase(await world.readManifest(current), { get: key => units.get(key) ?? undefined })
        expect(restored).toEqual(assembleDatabase(world.tree.manifest, unitMapSource(world.tree.units)))
    })

    test.each(Object.keys(PARTS) as (keyof typeof PARTS)[])('a shared %s unit that is missing refuses, counted once', async part => {
        const world = await committed()
        const key = `store2/${sharedTail(PARTS[part](world.manifest)).tail}`
        await world.remove(key)

        expect(await world.restore()).toMatchObject({ status: 'refused', reason: 'tree-incomplete', missing: [key] })
    })

    test.each(Object.keys(PARTS) as (keyof typeof PARTS)[])('a shared %s unit that is damaged refuses, counted once', async part => {
        const world = await committed()
        const key = `store2/${sharedTail(PARTS[part](world.manifest)).tail}`
        const bytes = (await world.backend.readUnits([key])).get(key) as Uint8Array
        const damaged = Uint8Array.from(bytes)
        damaged[damaged.length - 1] ^= 1
        await world.remove(key)
        await world.backend.putUnit(key, damaged)

        expect(await world.restore()).toMatchObject({ status: 'refused', reason: 'tree-incomplete', missing: [key] })
    })

    test.each([
        ['shard', 'length', 1], ['shard', 'checksum', 2],
        ['plugin-storage bucket', 'length', 1], ['plugin-storage bucket', 'checksum', 2],
    ] as const)('one %s entry of the shared unit with a wrong %s refuses', async (part, _what, field) => {
        let key = ''
        const world = await committed(manifest => {
            const refs = PARTS[part](manifest)
            const { tail, entries } = sharedTail(refs)
            key = `store2/${tail}`
            const wrong = [...refs[entries[entries.length - 1]]] as Ref
            wrong[field] += 1
            refs[entries[entries.length - 1]] = wrong
        })

        expect(await world.restore()).toMatchObject({ status: 'refused', reason: 'tree-incomplete', missing: [key] })
    })
})
