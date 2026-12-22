// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { advancePrevious } from 'src/ts/storage/store2/fastForward/advancePrevious'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { mulberry32 } from './codecFixtures'
import {
    advanceDifferences, commit, conv, ffSetup, ffTeardown, heldWorld, leanTarget, oldAt, OPS, peerEditsY, seedChain, sourceOf,
} from './ffFixtures'

/**
 * The advanced acknowledged encoding of a peer's changed conversation pages against the `previousOfTree` of the whole
 * tree (#2571 S2, D1): every conversation identity has the key, type, Ref and digest the whole read gives, except the
 * three named sets (see `advanceDifferences`). The peer trees come from the real encoder; the advance sees only what the
 * read leaves in the source (`leanTarget`).
 */

beforeEach(() => {
    ffSetup()
})

afterEach(() => {
    ffTeardown()
})

describe('D1 the advanced encoding equals the previousOfTree of the whole tree, except the named sets', () => {
    test('D1 a chain of seeded peer commits, each advanced from the one before', async () => {
        for (let trial = 0; trial < 25; trial++) {
            const rng = mulberry32(4000 + trial)
            const count = 1 + Math.floor(rng() * 6)
            const chain = seedChain(Array.from({ length: count }, (_, index) => conv(`c${index}`, 1 + Math.floor(rng() * 3))))
            let ack = oldAt(chain)
            for (let step = 0; step < 3; step++) {
                await commit(chain, (list) => {
                    for (let edit = 0; edit < 1 + Math.floor(rng() * 3); edit++) {
                        OPS.apply(list, rng, `${trial}-${step}-${edit}`)
                    }
                })
                const advanced = advancePrevious(ack, leanTarget(chain, ack))
                const head = chain.trees[chain.trees.length - 1]
                const full = previousOfTree({ manifestKey: head.manifestKey, manifest: head.manifest, source: sourceOf(chain) })
                expect(advanceDifferences(advanced, ack, full), `trial ${trial} step ${step}`).toEqual([])
                ack = advanced
            }
        }
    })

    test('D1 a peer tree that holds a placeholder: its units are carried by the kept key, never read', async () => {
        const world = await heldWorld()
        await peerEditsY(world, 'peer edit of Y')
        const advanced = advancePrevious(world.ack, leanTarget(world.chain, world.ack))
        const head = world.chain.trees[world.chain.trees.length - 1]
        const full = previousOfTree({ manifestKey: head.manifestKey, manifest: head.manifest, source: sourceOf(world.chain) })
        expect(advanceDifferences(advanced, world.ack, full)).toEqual([])
        expect(advanced.units.has(`uck:${world.xKeys[1]}`)).toBe(true)
        expect(advanced.units.has('uc:X')).toBe(false)
        expect(advanced.units.get('uct:X:0')?.digest).toBeUndefined()
        // The old encoding before this page's own commit holds X under its own identities: they stay as they were.
        const first = world.chain.trees[0]
        const before = previousOfTree({ manifestKey: first.manifestKey, manifest: first.manifest, source: sourceOf(world.chain, 1) })
        const direct = advancePrevious(before, leanTarget(world.chain, before))
        const wholeTree = previousOfTree({ manifestKey: head.manifestKey, manifest: head.manifest, source: sourceOf(world.chain) })
        expect(advanceDifferences(direct, before, wholeTree)).toEqual([])
    })
})
