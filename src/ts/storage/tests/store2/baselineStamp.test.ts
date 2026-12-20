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

import { activateStore2Save, resetStore2SaveForTest, type Store2SaveContext } from 'src/ts/storage/store2/saveActive'
import { bootBaselineStamp, currentBaselineStamp, recordBootBaseline, resetBootBaselineForTests } from 'src/ts/storage/store2/baselineStamp'
import { isSaveLoopParked, isSaveLoopTreeReplaced } from 'src/ts/storage/store2/saveLoop'
import { chars, parsedKey, until } from './lineFixtures'
import { ffSetup, ffTeardown, mergeWorld, peerCommits, resolver } from './ffFixtures'

/**
 * R-T11e: the accessors the Node reminder arm store and `canNotify()` read. The stamp answers only what the page's boot named,
 * and `isSaveLoopTreeReplaced` is true for the one park a peer's tree replacement causes, over the real save loop.
 */

let hostHandle: ReturnType<typeof ffSetup>

beforeEach(() => {
    hostHandle = ffSetup()
})

afterEach(() => {
    ffTeardown()
    resetStore2SaveForTest()
})

function contextWith(lineage: Store2SaveContext['lineage']): Store2SaveContext {
    return { session: { kind: 'node', committer: {} }, lineage } as unknown as Store2SaveContext
}

describe('currentBaselineStamp', () => {
    test('no save context answers unknown', () => {
        expect(currentBaselineStamp()).toEqual({ known: false })
    })

    test('a context with no lineage (Tauri) answers unknown', () => {
        activateStore2Save(contextWith(undefined))
        expect(currentBaselineStamp()).toEqual({ known: false })
    })

    test('an unknown baseline answers unknown, never an unstamped known baseline', () => {
        activateStore2Save(contextWith({ base: 'unknown' }))
        expect(currentBaselineStamp()).toEqual({ known: false })
    })

    test('a known baseline with no replacing write answers known with a null stamp', () => {
        activateStore2Save(contextWith({ base: { line: 'l', stamp: null, seq: 3 } }))
        expect(currentBaselineStamp()).toEqual({ known: true, stamp: null })
    })

    test('a known baseline answers its stamp, and follows the lineage when it is replaced whole', () => {
        const lineage: NonNullable<Store2SaveContext['lineage']> = { base: { line: 'l', stamp: '{"kind":"import"}', seq: 3 } }
        activateStore2Save(contextWith(lineage))
        expect(currentBaselineStamp()).toEqual({ known: true, stamp: '{"kind":"import"}' })
        lineage.base = { line: 'l', stamp: '{"kind":"restore"}', seq: 4 }
        expect(currentBaselineStamp()).toEqual({ known: true, stamp: '{"kind":"restore"}' })
    })
})

describe('bootBaselineStamp', () => {
    afterEach(() => {
        resetBootBaselineForTests()
    })

    test('starts unknown, and an unknown record stays unknown rather than a null stamp', () => {
        expect(bootBaselineStamp()).toEqual({ known: false })
        recordBootBaseline({ stamp: 'x' })
        recordBootBaseline('unknown')
        expect(bootBaselineStamp()).toEqual({ known: false })
    })

    test('a known baseline keeps its stamp, an unstamped one is known-null, and the live lineage does not move it', () => {
        recordBootBaseline({ stamp: null })
        expect(bootBaselineStamp()).toEqual({ known: true, stamp: null })
        recordBootBaseline({ stamp: 's1' })
        activateStore2Save(contextWith({ base: { line: 'l', stamp: 's2', seq: 1 } }))
        expect(bootBaselineStamp()).toEqual({ known: true, stamp: 's1' })
    })
})

describe('isSaveLoopTreeReplaced', () => {
    test('is false while no loop runs', () => {
        expect(isSaveLoopTreeReplaced()).toBe(false)
    })

    test('is true after a peer replaced the tree, and the park shows in isSaveLoopParked too', async () => {
        const w = await mergeWorld()
        const { b } = w
        const held = resolver(w, () => 'theirs', { held: true })
        chars(b.db)[3].personality = 'mine card'
        await peerCommits(w, (db) => { chars(db)[3].personality = 'peer card' })
        await until(() => held.calls.length === 1, 'the dialog', 8000)
        const key = await parsedKey(w.memory)
        await w.page.restore(key.retained[key.retained.length - 1].key)
        w.world.state.peerHeard = true
        await until(() => b.peer.asked.length + b.peer.clean.length >= 1, 'the tree-replaced question', 8000)
        expect([...b.peer.asked, ...b.peer.clean][0]).toMatchObject({ reason: 'tree-replaced' })
        expect(isSaveLoopTreeReplaced()).toBe(true)
        expect(isSaveLoopParked()).toBe(true)
        held.release()
    })

    test('is false for a park caused by a peer commit', async () => {
        const w = await mergeWorld()
        const { b } = w
        const held = resolver(w, () => undefined)
        b.db.characterOrder = [...b.db.characterOrder].reverse()
        w.world.state.dirty = true
        const outcome = await peerCommits(w, (db) => {
            db.characterOrder = [...db.characterOrder.slice(1), db.characterOrder[0]]
        })
        expect(outcome).toEqual({ kind: 'park', reason: 'character-order' })
        await until(() => b.peer.asked.length === 1, 'the park question', 8000)
        expect(b.peer.asked[0]).toMatchObject({ reason: 'peer-commit' })
        expect(isSaveLoopParked()).toBe(true)
        expect(isSaveLoopTreeReplaced()).toBe(false)
        expect(held.calls).toEqual([])
    })
})
