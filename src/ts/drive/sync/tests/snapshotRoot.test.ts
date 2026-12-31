// @vitest-environment node
/**
 * The snapshot root of the sync folder (#410 S3a): the body, its canonical bytes, the omittedList and the ok, newer and
 * damaged classification. S3-MAXV, root half: `max` carries the types and format of a leaf the table vouched for (M-s3x).
 * Labels: "guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { FRAME_CODEC, FRAME_FMT, KNOWN_REQ } from 'src/ts/storage/store2/format/versions'
import { UNIT_TYPE } from 'src/ts/storage/store2/format'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT, bucketOids, buildBuckets } from '../buckets'
import { id32ToText } from '../objectIds'
import { buildPortable } from '../portable'
import {
    DELETE_RULES, KIND_OMITTED_LIST, buildMax, buildOmitted, classifyRoot, encodeRoot, parseOmittedList, type OmittedItem, type RootBody,
} from '../snapshotRoot'
import { stateDigest, stateText } from '../stateDigest'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const K_ID = new Uint8Array(32).map((_, i) => 7 * i + 3)
const SNAP = 'a'.repeat(26)
const PARENT = 'b'.repeat(26)
const FOLDER = 'c'.repeat(26)
const EXPECTED = { snapId: SNAP, folderId: FOLDER }
const oidText = (seed: number): string => id32ToText(new Uint8Array(32).fill(seed))
const hexOf = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

function body(extra: Partial<RootBody> = {}): RootBody {
    const assets = bucketOids(buildBuckets(K_ID, 'assets', [])).map(id32ToText)
    const inlays = bucketOids(buildBuckets(K_ID, 'inlays', [])).map(id32ToText)
    return {
        rts: 1,
        snapId: SNAP,
        folderId: FOLDER,
        parent: PARENT,
        lineage: [PARENT, 'd'.repeat(26)],
        supersedes: ['e'.repeat(26)],
        device: { label: 'Desk', platform: 'windows', tag: 'abcd1234' },
        writer: 'risutanium-1',
        createdAt: 1_700_000_000_000,
        committedAt: 1_700_000_000_500,
        state: stateText(stateDigest(K_ID, { manifestOid: new Uint8Array(32).fill(1), assetBuckets: bucketOids(buildBuckets(K_ID, 'assets', [])), inlayBuckets: bucketOids(buildBuckets(K_ID, 'inlays', [])), sides: new Map() })),
        manifest: { oid: oidText(1), req: ['chat-alt'] },
        max: { frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [UNIT_TYPE.manifest], sideV: { 'side.iris': 1 } },
        assets,
        inlays,
        side: { 'side.iris': oidText(2) },
        omitted: { counts: [], list: null },
        counts: { objects: 4, bytes: 1234 },
        ...extra,
    }
}

const plain = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

describe('the root body and its bytes (guard; mutant: keys written unsorted)', () => {
    test('the canonical bytes are sorted JSON that classifies back to the same body', () => {
        const made = body()
        const bytes = encodeRoot(made)
        const text = new TextDecoder().decode(bytes)
        expect(text.startsWith('{"assets":[')).toBe(true)
        expect(text).not.toContain(' ')
        const read = classifyRoot(bytes, EXPECTED)
        expect(read.status).toBe('ok')
        if (read.status === 'ok') {
            expect(read.root).toEqual(made)
        }
        expect(hexOf(encodeRoot(body({ lineage: [PARENT, 'd'.repeat(26)] })))).toBe(hexOf(bytes))
    })

    test('a first root has no parent and no lineage', () => {
        const first = body({ parent: null, lineage: [], supersedes: [] })
        expect(classifyRoot(encodeRoot(first), EXPECTED).status).toBe('ok')
    })
})

describe('the classification (guard; mutant: newer treated as ok, or a mismatching name accepted)', () => {
    test('a damaged root: not JSON, not an object, wrong version, another name or folder', () => {
        expect(classifyRoot(new Uint8Array([0xff, 0xfe]), EXPECTED).status).toBe('damaged')
        expect(classifyRoot(plain([1]), EXPECTED).status).toBe('damaged')
        expect(classifyRoot(plain({ ...body(), rts: 0 }), EXPECTED).status).toBe('damaged')
        expect(classifyRoot(plain({ ...body(), rts: '1' }), EXPECTED).status).toBe('damaged')
        expect(classifyRoot(encodeRoot(body()), { snapId: 'z'.repeat(26), folderId: FOLDER }).status).toBe('damaged')
        expect(classifyRoot(encodeRoot(body()), { snapId: SNAP, folderId: 'z'.repeat(26) }).status).toBe('damaged')
    })

    test('a damaged root: a malformed field, a short bucket list, a lineage that disagrees with the parent', () => {
        const cases: Partial<Record<keyof RootBody, unknown>>[] = [
            { assets: body().assets.slice(1) },
            { inlays: [...body().inlays, oidText(1)] },
            { state: 'nope' },
            { manifest: { oid: 'short', req: [] } },
            { parent: null },
            { lineage: ['f'.repeat(26)] },
            { lineage: new Array(257).fill(PARENT) },
            { supersedes: ['bad'] },
            { side: { 'side.iris': 'bad' } },
            { omitted: { counts: [{ kind: 'unit', reason: 'x', count: 1 }], list: null } },
            { omitted: { counts: [], list: 'bad' } },
            { counts: { objects: -1, bytes: 0 } },
            { device: { label: 1, platform: 'x', tag: 'y' } },
        ]
        for (const [i, extra] of cases.entries()) {
            expect(classifyRoot(plain({ ...body(), ...extra }), EXPECTED).status, `case ${i}`).toBe('damaged')
        }
        expect(ASSET_BUCKET_COUNT).toBe(body().assets.length)
        expect(INLAY_BUCKET_COUNT).toBe(body().inlays.length)
    })

    test('newer: rts above 1, a frame format, a codec, a unit type or a side version this build does not know', () => {
        expect(classifyRoot(plain({ rts: 2 }), EXPECTED).status).toBe('newer')
        const max = body().max
        expect(classifyRoot(encodeRoot(body({ max: { ...max, frameFmt: FRAME_FMT + 1 } })), EXPECTED).status).toBe('newer')
        expect(classifyRoot(encodeRoot(body({ max: { ...max, codec: FRAME_CODEC + 1 } })), EXPECTED).status).toBe('newer')
        expect(classifyRoot(encodeRoot(body({ max: { ...max, unitTypes: [250] } })), EXPECTED).status).toBe('newer')
        expect(classifyRoot(encodeRoot(body({ max: { ...max, sideV: { 'side.iris': 2 } } })), EXPECTED).status).toBe('newer')
    })

    test('a newer rts is newer even when its name disagrees (its body is not read as ours)', () => {
        expect(classifyRoot(plain({ rts: 3, snapId: 'other' }), EXPECTED).status).toBe('newer')
    })

    test('newer: a feature name this build does not know, before the shape is judged', () => {
        const status = (req: unknown, extra: Record<string, unknown> = {}): string =>
            classifyRoot(plain({ ...body(), manifest: { oid: oidText(1), req }, ...extra }), EXPECTED).status
        expect(status(['a-later-feature'])).toBe('newer')
        expect(status([...KNOWN_REQ, 'a-later-feature'])).toBe('newer')
        expect(status(['a-later-feature'], { snapId: 'other', lineage: 'x' })).toBe('newer')
        for (const broken of [['a-later-feature', 1], 'a-later-feature', { 0: 'a-later-feature' }, null, undefined]) {
            expect(status(broken), JSON.stringify(broken)).toBe('damaged')
        }
        expect(status(['a-later-feature'], { rts: 0 })).toBe('damaged')
    })

    test('ok: every feature name this build knows, alone and together', () => {
        for (const req of [...[...KNOWN_REQ].map(name => [name]), [...KNOWN_REQ]]) {
            expect(classifyRoot(encodeRoot(body({ manifest: { oid: oidText(1), req } })), EXPECTED).status, req.join()).toBe('ok')
        }
    })
})

describe('omitted: counts and the list object (guard; mutant: the list unsorted or the counts not grouped)', () => {
    const items: OmittedItem[] = [
        { kind: 'side', ref: 'side.iris', reason: 'unreadable' },
        { kind: 'asset', ref: 'assets/b.png', reason: 'unreadable' },
        { kind: 'asset', ref: 'assets/a.png', reason: 'too-large' },
        { kind: 'unit', ref: 'chat-9', reason: 'unreadable' },
        { kind: 'asset', ref: 'assets/c.png', reason: 'unreadable' },
    ]

    test('counts group by kind then reason and the list is sorted by kind then ref', () => {
        const built = buildOmitted(K_ID, items)
        expect(built.counts).toEqual([
            { kind: 'asset', reason: 'too-large', count: 1 },
            { kind: 'asset', reason: 'unreadable', count: 2 },
            { kind: 'side', reason: 'unreadable', count: 1 },
            { kind: 'unit', reason: 'unreadable', count: 1 },
        ])
        const list = parseOmittedList((built.list as { body: Uint8Array }).body)
        expect(list?.map(item => `${item.kind}:${item.ref}`)).toEqual([
            'asset:assets/a.png', 'asset:assets/b.png', 'asset:assets/c.png', 'side:side.iris', 'unit:chat-9',
        ])
    })

    test('the list does not depend on the order the items arrive in; nothing omitted gives no list', () => {
        const one = buildOmitted(K_ID, items)
        const two = buildOmitted(K_ID, [...items].reverse())
        expect(hexOf((one.list as { oid: Uint8Array }).oid)).toBe(hexOf((two.list as { oid: Uint8Array }).oid))
        expect(buildOmitted(K_ID, [])).toEqual({ counts: [], list: null })
        expect(KIND_OMITTED_LIST).toBe(7)
    })

    test('a list that is not the canonical sorted form does not parse', () => {
        const built = buildOmitted(K_ID, items).list as { body: Uint8Array }
        expect(parseOmittedList(new TextEncoder().encode(` ${new TextDecoder().decode(built.body)}`))).toBeNull()
        expect(parseOmittedList(plain([{ kind: 'unit', ref: 'x', reason: 'boom' }]))).toBeNull()
        expect(parseOmittedList(plain({}))).toBeNull()
    })
})

describe('S3-MAXV (root half): max follows the whole tree, table hits included (guard; M-s3x)', () => {
    let world: RtbWorld

    beforeAll(async () => {
        world = await rtbWorld({ layout: 1 })
    })

    test('the root max of a build whose every leaf is a table hit equals the max of the hashing build', async () => {
        const full = await buildPortable({ backend: await world.open(), kId: K_ID, table: null })
        const hit = await buildPortable({ backend: await world.open(), kId: K_ID, table: full.table })
        expect(hit.hits).toBe(hit.eligible)
        const fromFull = buildMax(full.max, ['side.iris'])
        const fromHit = buildMax(hit.max, ['side.iris'])
        expect(fromHit).toEqual(fromFull)
        expect(fromHit.unitTypes.length).toBeGreaterThan(1)
        expect(fromHit.unitTypes).toEqual([...fromHit.unitTypes].sort((a, b) => a - b))
        expect(fromHit.sideV).toEqual({ 'side.iris': 1 })
        const read = classifyRoot(encodeRoot(body({ max: fromHit })), EXPECTED)
        expect(read.status).toBe('ok')
    })

    test('a table that records a higher frame format makes the root newer to this build', async () => {
        const full = await buildPortable({ backend: await world.open(), kId: K_ID, table: null })
        const raised = new Map([...full.table].map(([tail, entry]) => [tail, { ...entry, fmt: FRAME_FMT + 1 }]))
        const hit = await buildPortable({ backend: await world.open(), kId: K_ID, table: raised })
        const max = buildMax(hit.max, [])
        expect(max.frameFmt).toBe(FRAME_FMT + 1)
        expect(classifyRoot(encodeRoot(body({ max })), EXPECTED).status).toBe('newer')
    })
})

describe('S6-MAXFIRST: `max` is read before the shape (RR: the root read as damaged)', () => {
    const max = body().max
    const unknownReason = { counts: [{ kind: 'unit', reason: 'boom', count: 1 }], list: null }

    test.each([
        ['frame format', { ...max, frameFmt: FRAME_FMT + 1 }],
        ['codec', { ...max, codec: FRAME_CODEC + 1 }],
        ['unit type', { ...max, unitTypes: [UNIT_TYPE.manifest, 250] }],
        ['side version', { ...max, sideV: { 'side.iris': 2 } }],
    ])('a higher %s is newer whatever else the root changed', (_name, raised) => {
        expect(classifyRoot(plain({ ...body(), max: raised, omitted: unknownReason }), EXPECTED).status).toBe('newer')
        expect(classifyRoot(plain({ ...body(), max: raised, assets: 'gone' }), EXPECTED).status).toBe('newer')
    })

    test('a max member that cannot be read does not count, and the shape is then judged', () => {
        expect(classifyRoot(plain({ ...body(), max: { ...max, frameFmt: '2' } }), EXPECTED).status).toBe('damaged')
    })
})

/** A root of the first shape that carries a delete-rules number, as literals: a later build must not widen it quietly. */
const FROZEN_ASSET_BUCKETS = 256
const FROZEN_INLAY_BUCKETS = 64
const FROZEN_OID = '0'.repeat(52)
const FROZEN_ID = 'a'.repeat(26)
const FROZEN = {
    rts: 1,
    snapId: FROZEN_ID,
    folderId: FOLDER,
    parent: null,
    lineage: [],
    supersedes: [],
    device: { label: 'PC', platform: 'windows', tag: 't' },
    writer: 'w',
    createdAt: 1,
    committedAt: 1,
    state: FROZEN_OID,
    manifest: { oid: FROZEN_OID, req: [] },
    max: { frameFmt: 1, codec: 0, unitTypes: [1], sideV: {}, deleteRules: 1 },
    assets: new Array<string>(FROZEN_ASSET_BUCKETS).fill(FROZEN_OID),
    inlays: new Array<string>(FROZEN_INLAY_BUCKETS).fill(FROZEN_OID),
    side: {},
    omitted: { counts: [] as unknown[], list: null },
    counts: { objects: 0, bytes: 0 },
}
const FROZEN_RULE = 'A build that writes a root this shape rejects raises `rts` or a member of `max`.'

describe('S6-FROZEN: the shape of a root (guard; mutant: a new omitted reason without a version change)', () => {
    const status = (change: Record<string, unknown>): string => classifyRoot(plain({ ...FROZEN, ...change }), { snapId: FROZEN_ID, folderId: FOLDER }).status

    test('the literal root is ok and every member of it is required', () => {
        expect(status({}), FROZEN_RULE).toBe('ok')
        for (const member of Object.keys(FROZEN)) {
            expect(status({ [member]: undefined }), `${member}: ${FROZEN_RULE}`).toBe('damaged')
        }
    })

    test('the omitted kinds and reasons are these and no others', () => {
        for (const kind of ['unit', 'asset', 'inlay', 'side']) {
            for (const reason of ['changed', 'unreadable', 'too-large']) {
                expect(status({ omitted: { counts: [{ kind, reason, count: 1 }], list: null } }), FROZEN_RULE).toBe('ok')
            }
        }
        for (const row of [{ kind: 'chat', reason: 'changed' }, { kind: 'unit', reason: 'gone' }]) {
            expect(status({ omitted: { counts: [{ ...row, count: 1 }], list: null } }), FROZEN_RULE).toBe('damaged')
        }
    })

    test('the bucket counts and the list caps', () => {
        expect(status({ assets: FROZEN.assets.slice(1) }), FROZEN_RULE).toBe('damaged')
        expect(status({ inlays: [...FROZEN.inlays, FROZEN_OID] }), FROZEN_RULE).toBe('damaged')
        const ids = (count: number): string[] => new Array<string>(count).fill(FROZEN_ID)
        expect(status({ supersedes: ids(256) }), FROZEN_RULE).toBe('ok')
        expect(status({ supersedes: ids(257) }), FROZEN_RULE).toBe('damaged')
        expect(status({ parent: FROZEN_ID, lineage: ids(256) }), FROZEN_RULE).toBe('ok')
        expect(status({ parent: FROZEN_ID, lineage: ids(257) }), FROZEN_RULE).toBe('damaged')
    })
})

describe('S6-RULES-TS: the number a root of this build carries (guard; mutant: the number not written)', () => {
    test('buildMax writes it and classifyRoot does not judge it', () => {
        const max = buildMax({ frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [UNIT_TYPE.manifest] }, [])
        expect(max.deleteRules).toBe(1)
        expect(DELETE_RULES).toBe(1)
        expect(classifyRoot(encodeRoot(body({ max: { ...max, deleteRules: 7 } })), EXPECTED).status).toBe('ok')
    })
})
