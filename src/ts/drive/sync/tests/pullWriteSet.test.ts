// @vitest-environment node
/**
 * S4b-WSET (#410 S4b-D): the durability rule's write set. `pullWriteSet` derives, from the plan and the durable record, every
 * file key the pull's writers touch before N16 (`pre`) and before N21 (`post`); the rows pin its content against items and
 * records of the real S4a plan and the real record reader, and run the real S4a writers over a recording store to prove no
 * key is written outside the set. The recording store logs every key written, finished (renamed onto) or removed. Synthetic
 * data only.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { describe, expect, test, vi } from 'vitest'
import { inlayBodyKey, inlayMetaKey } from 'src/ts/process/files/inlayKeys'
import { readAppInlayRecord } from 'src/ts/process/files/inlayStore'
import { VECTORS_KEY_PREFIX } from '../../rtb/sideStoreConfig'
import type { Kdf } from '../../rtb/sealed/kdf'
import { readBase } from '../baseRecord'
import type { PullRefKind } from '../syncNative'
import { pullPrepareRun, type PullPrepareDeps, type PullPrepared, type PullStore } from '../syncPull'
import { pullWriteSet, type WriteSetItem } from '../pullWriteSet'
import {
    addInlay, bytesOfText, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, plainWorld, profileWith, publishedOf, pushWorld, PUSH_PASSWORD,
    type FakeSyncNative, type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

const TREE = VECTORS_KEY_PREFIX
const META = (id: string): string => inlayMetaKey(id) as string
const BODY = (id: string): string => inlayBodyKey(id, '0123456789abcdef') as string
const item = (kind: PullRefKind | 'omitted', ref: string, cls: WriteSetItem['cls']): WriteSetItem => ({ kind, ref, cls })
/** Every inlay's current body key is the one `BODY` names; an id in `gone` has no readable record. */
const bodies = (gone: readonly string[] = []) => async (id: string): Promise<string | null> => (gone.includes(id) ? null : BODY(id))

describe('S4b-WSET: pre holds the additive keys and, while a dropped run owes a flush, the equal ones (MB79, MB80)', () => {
    const items: WriteSetItem[] = [
        item('asset', 'assets/add.png', 'additive'), item('asset', 'assets/eq.png', 'equal'), item('asset', 'assets/rep.png', 'replacing'),
        item('inlay', 'in-add', 'additive'), item('inlay', 'in-eq', 'equal'), item('inlay', 'in-rep', 'replacing'),
        item('side', 'side.chromemory-vectors', 'equal'), item('omitted', 'assets/omit.png', 'omitted'),
    ]

    test('every additive asset key, and every additive inlay meta key and current body key; nothing of the other classes, sides or omitted refs', async () => {
        const set = await pullWriteSet({ items, replacing: [], flushOwed: false, readInlayBody: bodies() })
        expect([...set.pre].sort()).toEqual(['assets/add.png', META('in-add'), BODY('in-add')].sort())
        expect(set.post).toEqual([])
    })

    test('with flushOwed the equal assets and inlays join, the same way; replacing items, sides and omitted refs still do not', async () => {
        const set = await pullWriteSet({ items, replacing: [], flushOwed: true, readInlayBody: bodies() })
        expect([...set.pre].sort()).toEqual(['assets/add.png', 'assets/eq.png', META('in-add'), BODY('in-add'), META('in-eq'), BODY('in-eq')].sort())
    })

    test('an inlay with no readable record keeps its meta key and has no body key; a key is listed once', async () => {
        const set = await pullWriteSet({
            items: [item('inlay', 'in-add', 'additive'), item('asset', 'assets/add.png', 'additive'), item('asset', 'assets/add.png', 'equal')],
            replacing: [], flushOwed: true, readInlayBody: bodies(['in-add']),
        })
        expect([...set.pre].sort()).toEqual(['assets/add.png', META('in-add')].sort())
    })
})

describe('S4b-WSET: post holds what the record names as replacing (MB76, MB84)', () => {
    test('an asset key; an inlay meta key and current body key; the vector tree for the vector side; nothing for the browser-side sides', async () => {
        const set = await pullWriteSet({
            items: [],
            replacing: [
                { kind: 'asset', ref: 'assets/r.png', preOid: 'p', targetOid: 't' },
                { kind: 'inlay', ref: 'in-rep', preOid: 'p', targetOid: 't' },
                { kind: 'side', ref: 'side.chromemory-vectors', preOid: 'p', targetOid: 't' },
                { kind: 'side', ref: 'side.iris', preOid: 'p', targetOid: 't' },
                { kind: 'side', ref: 'side.hypa-vector', preOid: 'p', targetOid: 't' },
            ],
            flushOwed: false,
            readInlayBody: bodies(),
        })
        expect(set.pre).toEqual([])
        expect([...set.post].sort()).toEqual(['assets/r.png', META('in-rep'), BODY('in-rep'), TREE].sort())
    })

    test('a synced side other than the vector tree adds nothing, alone or with the others', async () => {
        const set = await pullWriteSet({
            items: [], flushOwed: false, readInlayBody: bodies(),
            replacing: [{ kind: 'side', ref: 'side.iris', preOid: 'p', targetOid: 't' }, { kind: 'side', ref: 'side.google-search', preOid: 'p', targetOid: 't' }],
        })
        expect(set.post).toEqual([])
    })

    test('the vector tree is the exact tree key N24 takes, once, however many vector entries are named', async () => {
        const set = await pullWriteSet({
            items: [], flushOwed: false, readInlayBody: bodies(),
            replacing: [{ kind: 'side', ref: 'side.chromemory-vectors', preOid: null, targetOid: 't' }, { kind: 'side', ref: 'side.chromemory-vectors', preOid: 'x', targetOid: 'u' }],
        })
        expect(set.post).toEqual(['derived/chromemory-vectors/'])
    })
})

// ---------------------------------------------------------------- the real writers over a recording store

interface Events {
    readonly keys: Set<string>
}

/** The store the pull writes through: asset keys over the native file system model, every other key in the app inlay store; every key written, renamed onto or deleted is logged. */
function recordingStore(world: PushWorld, events: Events): PullStore {
    const { native, inlayStore } = world
    const isAsset = (key: string): boolean => key.startsWith('assets/')
    return {
        ...inlayStore,
        has: async key => (isAsset(key) ? native.assets.has(key) : await inlayStore.has(key)),
        write: async (key, bytes, condition) => {
            events.keys.add(key)
            return await inlayStore.write(key, bytes, condition)
        },
        delete: async (key, condition) => {
            events.keys.add(key)
            return await inlayStore.delete(key, condition)
        },
        deleteMany: async entries => {
            for (const entry of entries) {
                events.keys.add(entry.key)
            }
            return await inlayStore.deleteMany(entries)
        },
        openWriter: key => {
            const opened = native.folders.open(key)
            const pieces: Uint8Array[] = []
            return {
                write: async data => {
                    if (!opened) {
                        throw new Error('a file stands where the folder must be')
                    }
                    pieces.push(data.slice())
                },
                finish: async finalKey => {
                    if (finalKey === undefined || !native.folders.finish(key, finalKey)) {
                        throw new Error('the writer cannot finish onto that key')
                    }
                    events.keys.add(finalKey)
                    native.assets.set(finalKey, Uint8Array.from(pieces.flatMap(piece => [...piece])))
                },
                abort: async () => {
                    native.folders.abort(key)
                },
            }
        },
    }
}

const INLAY_ID = 'inlay-one.png'

async function pulled(events: Events): Promise<{ prepared: PullPrepared, native: FakeSyncNative, local: PushWorld }> {
    const { push: b } = await plainWorld([NAMED_KEY, LITERAL_KEY])
    const native = b.native
    native.assets.clear()
    native.assets.set(NAMED_KEY, NAMED_BYTES)
    native.assets.set(LITERAL_KEY, LITERAL_BYTES)
    await addInlay(b, INLAY_ID, 'inlay body')
    const pushed = publishedOf(await b.run())
    const profile = await profileWith(['assets/local-only.png'], 11)
    const a = await pushWorld(await profile.open(), {}, native)
    native.record = null
    native.assets.clear()
    // This PC holds the literal key with other bytes: that item is replacing, the hash-named asset and the inlay are additive.
    native.assets.set(LITERAL_KEY, bytesOfText('another literal'))
    native.folders.write(LITERAL_KEY)
    const deps: PullPrepareDeps = {
        ...a.deps,
        store: recordingStore(a, events),
        legacyInlayIds: async () => new Set<string>(),
        platform: 'posix',
        noteAndSettle: async () => undefined,
        onLowSpace: async () => 'continue',
    }
    const result = await pullPrepareRun({ slots: native, session: native, password: PUSH_PASSWORD, deps, snapId: pushed.snapId, slotOptions: { kdf: cheapKdf } })
    if (result.kind !== 'prepared') {
        throw new Error(`Expected a prepared pull, got ${result.kind}`)
    }
    return { prepared: result.prepared, native, local: a }
}

describe('S4b-WSET: no real writer touches a key outside the set (guard: a writer added outside the set fails here; MB79, MB90)', () => {
    test('the S4a writers write exactly the additive keys pre lists, and the replacing keys the record holds are post, never written by step 3', async () => {
        const events: Events = { keys: new Set() }
        const { prepared, native, local } = await pulled(events)
        const classes = Object.fromEntries(prepared.items.map(entry => [entry.ref, entry.cls]))
        expect(classes[NAMED_KEY]).toBe('additive')
        expect(classes[INLAY_ID]).toBe('additive')
        expect(classes[LITERAL_KEY]).toBe('replacing')
        const token = (await native.sessionOpen(local.kId, new Uint8Array(32), native.folderId)).token
        const read = await readBase(native, token)
        if (read.kind !== 'ok' || read.record.pending === null) {
            throw new Error('Expected a pending pull in the record.')
        }
        const set = await pullWriteSet({
            items: prepared.items, replacing: read.record.pending.replacing, flushOwed: read.record.flushOwed,
            readInlayBody: async id => (await readAppInlayRecord(local.inlayStore, id))?.body ?? null,
        })
        await native.sessionClose(token)
        expect(events.keys.size).toBeGreaterThan(0)
        expect([...events.keys].filter(key => !set.pre.includes(key)), 'a key written outside pre').toEqual([])
        expect(set.pre.filter(key => !events.keys.has(key)), 'a key in pre no writer wrote').toEqual([])
        expect([...set.pre].sort()).toEqual([NAMED_KEY, META(INLAY_ID), (await readAppInlayRecord(local.inlayStore, INLAY_ID))?.body as string].sort())
        expect(set.post).toEqual([LITERAL_KEY])
        expect(read.record.flushOwed).toBe(false)
    })
})
