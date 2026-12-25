// @vitest-environment node
/**
 * The restore point a sync pull leaves, restored as the app restores one. A pull keys its units by content, so its manifest
 * names one unit from several positions; the restore must still take it (compatibility of the store with the sync folder).
 *
 * The pull, the run and the restore are the real ones, over a memory store and the fake folder.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { restorePoint } from 'src/ts/storage/store2/restorePoints'
import type { Committer } from 'src/ts/storage/store2/commit'
import { clearLandedPageForTests } from '../pullCommit'
import {
    askOfResult, currentManifestKey, didOf, manifestBodyOf, resave, syncedWorld, type RunWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    vi.restoreAllMocks()
    clearLandedPageForTests()
})

async function restoreAt(world: RunWorld, key: string): Promise<string> {
    return (await restorePoint(world.deps.committer as Committer, world.a.backend, key)).status
}

/** Pins the manifest, so that later saves keep it restorable. */
async function keep(world: RunWorld, key: string): Promise<void> {
    const committer = world.deps.committer as Committer
    expect((await committer.pin(await committer.readCommit(), key, 'restore point')).status).toBe('committed')
}

/** The keys a manifest names from more than one shard or plugin-storage bucket position. */
async function repeatedKeys(world: RunWorld): Promise<string[]> {
    const manifest = await manifestBodyOf(world)
    const tails = [...manifest.shards, ...manifest.fixed.pluginStorage.refs].map(ref => ref[0])
    return tails.filter((tail, index) => tails.indexOf(tail) !== index)
}

describe('a restore point made by a sync pull', () => {
    test('restores through `restorePoint`, again after a later save, and reads back as the pull committed it', async () => {
        const world = await syncedWorld()
        expect((await repeatedKeys(world)).length).toBeGreaterThan(0)
        const pulled = await currentManifestKey(world)
        const body = await manifestBodyOf(world)
        await keep(world, pulled)
        await resave(world)

        for (const round of [1, 2]) {
            expect(await restoreAt(world, pulled), `restore ${round}`).toBe('restored')
            expect(await currentManifestKey(world)).toBe(pulled)
            expect(await manifestBodyOf(world)).toEqual(body)
            await resave(world)
        }
    })

    test('the next Sync names the restore of an earlier pull\'s point', async () => {
        const world = await syncedWorld()
        const earlier = await currentManifestKey(world)
        await world.advanceB('two')
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()

        expect(await restoreAt(world, earlier)).toBe('restored')

        const ask = askOfResult(await world.sync())
        expect(ask.case).toBe('publish')
        expect(ask.warnings.restored).toBe('yes')
    })
})
