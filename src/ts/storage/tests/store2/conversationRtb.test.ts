// @vitest-environment node
/**
 * Saved Utility conversations in a `.rtb` export and restore (#1266 S1, MC-7208). Stores come from the real producer
 * (`encodeDatabase`), the export is the real `exportClosure` walk, the restore is the real `planRestore` and commit, and
 * damage is made by flipping bytes of real-encoder frames.
 *
 * Labels: compatibility guards of a new contract (no pre-fix base); each turns red on a named scratch mutant:
 * the export walk using `O3_ROWS` only (T42a), the restore `allO3` check using `O3_ROWS` only (T42b), the restore dropping
 * only the damaged Ref instead of the entry (T42b), `verifyClosure` not given the conversation rows (T42b), the
 * count check missing for type 33 (T7), a too-new conversation unit omitted instead of failing (T42f).
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { checkRefs, V1_REF_STRINGS } from 'src/ts/drive/rtb/refsFingerprint'
import { UNIT_TYPE, type UnitType } from 'src/ts/storage/store2/format'
import { exportClosure, ExportClosureError } from 'src/ts/storage/store2/rtb/exportClosure'
import { edgesOfBody, verifyClosure, type ClosureEdge, type ClosureInput, type ClosureTail } from 'src/ts/storage/store2/rtb/closureVerify'
import { planRestore, RtbRestoreError } from 'src/ts/storage/store2/rtb/restoreBuild'
import { CONVERSATION_ROWS, OMITTABLE_ROWS, O3_ROWS, WALK_PARENT_TYPES } from 'src/ts/storage/store2/rtb/rows'
import { classifyRtbUnitAlone } from 'src/ts/storage/store2/rtb/unitCheck'
import {
    assembleStore, captureExport, commitRestore, conversationUnitsOf, damagedFrame, newerTypeFrame, rtbWorld, type Captured, type RtbWorld,
} from './rtbFixtures'
import { buildSmall, type Obj } from './codecFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

const CHUNK_ROW = '31:conversations[].chunks[]'
const RECORD_ROW = '31:conversations[].record'

interface Assembled {
    utilityConversations?: { id: string, turns: unknown[] }[]
}

let world: RtbWorld
let units: ReturnType<typeof conversationUnitsOf>

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
    units = conversationUnitsOf(world)
})

const tailOf = (key: string): string => key.slice('store2/'.length)

async function captured(replace: ReadonlyMap<string, Uint8Array | null>): Promise<Captured> {
    return await captureExport(await world.open(replace))
}

function damagedAt(key: string): ReadonlyMap<string, Uint8Array | null> {
    return new Map([[key, damagedFrame(world.store.get(key) as Uint8Array)]])
}

function closureInputOf(file: Captured): ClosureInput {
    const tails = new Map<string, ClosureTail>()
    const edges = new Map<string, readonly ClosureEdge[]>()
    for (const [tail, frame] of file.frames) {
        const alone = classifyRtbUnitAlone(tail, frame[5], frame)
        if (alone.cls.status !== 'ok' && alone.cls.status !== 'unreadable-list') {
            throw new Error(`${tail} is ${alone.cls.status}`)
        }
        const type = frame[5] as UnitType
        tails.set(tail, { type, length: frame.length, crc: new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(frame.length - 4, true), items: alone.items })
        if (alone.cls.status === 'ok' && (tail === file.root[0] || WALK_PARENT_TYPES.has(type))) {
            edges.set(tail, edgesOfBody(type, alone.cls.body))
        }
    }
    return { root: file.root, tails, edges, omitted: new Set(file.omitted.map((entry) => entry.name)) }
}

async function restored(file: Captured): Promise<Assembled> {
    const request = planRestore({ frames: file.frames, root: file.root, omitted: new Set(file.omitted.map((entry) => entry.name)), target: { legacyKeep: null, req: [] } })
    const result = await commitRestore(request)
    return assembleStore(result.units, result.manifestKey) as Assembled
}

const original = (): Assembled => assembleStore(world.store, world.manifestKey) as Assembled

describe('the rows', () => {
    test('CONVERSATION_ROWS are the page rows, OMITTABLE_ROWS add them to O3_ROWS and O3_ROWS keeps its two rows', () => {
        expect(CONVERSATION_ROWS).toEqual([RECORD_ROW, CHUNK_ROW])
        expect(O3_ROWS).toEqual(['2:fixed.taskPresets[]', '3:entries[].chats[].alt[]'])
        expect(OMITTABLE_ROWS).toEqual([...O3_ROWS, ...CONVERSATION_ROWS])
    })
})

describe('T5 and T7: a clean export carries pages, records and chunks', () => {
    test('every unit the page names travels, with no omission, and the walk lists the three conversation rows', async () => {
        const closure = await exportClosure(await world.open(), { onUnits: async () => {} })
        const file = await captured(new Map())
        expect(units.map((unit) => unit.id)).toEqual(['c1', 'c2'])
        for (const unit of units) {
            expect(file.frames.has(tailOf(unit.recordKey))).toBe(true)
            for (const chunk of unit.chunkKeys) {
                expect(file.frames.has(tailOf(chunk))).toBe(true)
            }
        }
        expect(world.keysOfType(UNIT_TYPE.utilityConversationPage)).toHaveLength(1)
        expect(file.frames.has(tailOf(world.keysOfType(UNIT_TYPE.utilityConversationPage)[0]))).toBe(true)
        expect(file.omitted).toEqual([])
        for (const row of ['2:fixed.utilityConversations[]', RECORD_ROW, CHUNK_ROW]) {
            expect(closure.refRows).toContain(row)
        }
    })

    test('T5: the walk\'s row list is newer to a reader whose table lacks the conversation rows, and names them', async () => {
        const closure = await exportClosure(await world.open(), { onUnits: async () => {} })
        const older = V1_REF_STRINGS.filter((text) => !['2:fixed.utilityConversations[]', RECORD_ROW, CHUNK_ROW].includes(text))
        const result = checkRefs(closure.refRows, { table: older })
        expect(result.kind).toBe('newer')
        expect(result.kind === 'newer' ? [...result.refs].sort() : []).toEqual(['2:fixed.utilityConversations[]', CHUNK_ROW, RECORD_ROW].sort())
        expect(checkRefs(closure.refRows)).toEqual({ kind: 'ok' })
    })

    test('verifyClosure accepts the clean file and reaches every unit', async () => {
        const file = await captured(new Map())
        const verdict = verifyClosure(closureInputOf(file))
        expect(verdict.ok).toBe(true)
        expect(verdict.ok && verdict.reachable).toBe(file.frames.size)
    })

    test('verifyClosure flags a turn chunk whose body holds another number of turns than the page says (count check for type 33)', async () => {
        const file = await captured(new Map())
        const input = closureInputOf(file)
        const chunkTail = tailOf(units[0].chunkKeys[0])
        const info = input.tails.get(chunkTail) as ClosureTail
        expect(info.items).toBe(2)
        expect(verifyClosure({ ...input, tails: new Map(input.tails).set(chunkTail, { ...info, items: 3 }) }).ok).toBe(false)
        const page = [...input.edges.values()].find((list) => list.some((edge) => edge.row === CHUNK_ROW)) as readonly ClosureEdge[]
        expect(page.filter((edge) => edge.row === CHUNK_ROW).every((edge) => typeof edge.count === 'number')).toBe(true)
        const stated = page.map((edge) => edge.tail === chunkTail ? { ...edge, count: undefined } : edge)
        const parent = [...input.edges].find(([, list]) => list === page)?.[0] as string
        expect(verifyClosure({ ...input, edges: new Map(input.edges).set(parent, stated) }).ok).toBe(false)
    })

    test('classifyRtbUnitAlone reports the turn count of a type 33 unit', async () => {
        const key = units[0].chunkKeys[0]
        const frame = world.store.get(key) as Uint8Array
        expect(classifyRtbUnitAlone(tailOf(key), UNIT_TYPE.utilityTurnChunk, frame).items).toBe(2)
        expect(classifyRtbUnitAlone(tailOf(units[0].recordKey), UNIT_TYPE.utilityConversationRecord, world.store.get(units[0].recordKey) as Uint8Array).items).toBeNull()
    })

    test('the restore of the clean file reproduces the conversations', async () => {
        const file = await captured(new Map())
        expect(await restored(file)).toEqual(original())
    })
})

describe('T14: a Hybrid record and a persona preset travel in a full .rtb (compatibility guard, passes on the base too)', () => {
    test('the real producer encodes them, the export carries them and the restore deep-equals the original', async () => {
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        database.taskPresets = [
            { id: 'tp1', name: 'Voice', instructions: 'i', model: 'm', persona: '  {{char}} voice\n', futureKey: { n: [1] } },
            { id: 'tp2', name: 'Newer', instructions: 'j', model: 'm', persona: { v: 1 } },
        ]
        database.utilityConversations = [
            { id: 'h1', record: { mode: 'hybrid', workspaceId: null, preset: { id: 'tp1', name: 'Voice' }, title: 'Talk', createdAt: 1, updatedAt: 2 }, turns: [{ id: 't1', role: 'user', content: 'hello', at: 10, state: 'done' }, { id: 't2', role: 'assistant', content: 'hi', at: 11, state: 'done' }] },
        ]
        const hybrid = await rtbWorld({ layout: 1, database })
        const file = await captureExport(await hybrid.open())
        expect(file.omitted).toEqual([])

        const request = planRestore({ frames: file.frames, root: file.root, omitted: new Set(), target: { legacyKeep: null, req: [] } })
        const result = await commitRestore(request)
        const back = assembleStore(result.units, result.manifestKey) as Obj
        const before = assembleStore(hybrid.store, hybrid.manifestKey) as Obj

        expect(back).toEqual(before)
        expect((back.utilityConversations as Obj[])[0].record).toMatchObject({ mode: 'hybrid', preset: { id: 'tp1', name: 'Voice' } })
        expect((back.taskPresets as Obj[]).map((preset) => preset.persona)).toEqual(['  {{char}} voice\n', { v: 1 }])
        expect((back.taskPresets as Obj[])[0].futureKey).toEqual({ n: [1] })
    })
})

describe('T12: the checklist record field travels in a full .rtb (compatibility guard, passes on the base too)', () => {
    test('v1 with a top-level extra, an item-extra value and version 2 restore deep-equal and the export omits nothing', async () => {
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        const checklists: unknown[] = [
            { v: 1, items: [{ text: 'a', status: 'done' }], future: { n: [1] } },
            { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] },
            { v: 2, items: [{ text: 'a', status: 'todo' }] },
        ]
        database.utilityConversations = checklists.map((checklist, index) => ({
            id: `k${index}`,
            record: { mode: 'utility', workspaceId: null, preset: null, title: `K${index}`, createdAt: 1, updatedAt: 2, checklist },
            turns: [{ id: `t${index}`, role: 'user', content: 'hello', at: 10, state: 'done' }],
        }))
        const withChecklist = await rtbWorld({ layout: 1, database })
        const file = await captureExport(await withChecklist.open())
        expect(file.omitted).toEqual([])

        const request = planRestore({ frames: file.frames, root: file.root, omitted: new Set(), target: { legacyKeep: null, req: [] } })
        const result = await commitRestore(request)
        const back = assembleStore(result.units, result.manifestKey) as Obj
        expect((back.utilityConversations as Obj[]).map((item) => (item.record as Obj).checklist)).toEqual(checklists)
        expect(back).toEqual(assembleStore(withChecklist.store, withChecklist.manifestKey))
    })
})

describe('T42: a damaged conversation unit is left out and the restore drops its whole conversation', () => {
    test('(a) a CRC-damaged chunk is omitted at the chunk row; the export succeeds and its readable siblings travel', async () => {
        const key = units[0].chunkKeys[0]
        const file = await captured(damagedAt(key))
        expect(file.omitted).toEqual([{ kind: 'unit', name: tailOf(key), reason: 'damaged', row: CHUNK_ROW, conversation: units[0].id }])
        expect(file.frames.has(tailOf(key))).toBe(false)
        expect(file.frames.has(tailOf(units[0].recordKey))).toBe(true)
        expect(file.frames.has(tailOf(units[1].recordKey))).toBe(true)
    })

    test('(a) a damaged record is omitted at the record row', async () => {
        const key = units[0].recordKey
        const file = await captured(damagedAt(key))
        expect(file.omitted).toEqual([{ kind: 'unit', name: tailOf(key), reason: 'damaged', row: RECORD_ROW, conversation: units[0].id }])
    })

    test('(a) a missing chunk is omitted like a damaged one', async () => {
        const key = units[1].chunkKeys[0]
        const file = await captured(new Map([[key, null]]))
        expect(file.omitted).toEqual([{ kind: 'unit', name: tailOf(key), reason: 'damaged', row: CHUNK_ROW, conversation: units[1].id }])
    })

    test('(b) verifyClosure accepts the file and the restore holds the other conversation with its turns intact', async () => {
        const file = await captured(damagedAt(units[0].chunkKeys[0]))
        expect(verifyClosure(closureInputOf(file)).ok).toBe(true)
        const result = await restored(file)
        expect(result.utilityConversations?.map((item) => item.id)).toEqual(['c2'])
        expect(result.utilityConversations?.[0].turns).toEqual(original().utilityConversations?.find((item) => item.id === 'c2')?.turns)
    })

    test('(b) a damaged record variant restores the same way, and the unreferenced siblings are not in the assembled conversations', async () => {
        const file = await captured(damagedAt(units[1].recordKey))
        expect(verifyClosure(closureInputOf(file)).ok).toBe(true)
        const result = await restored(file)
        expect(result.utilityConversations?.map((item) => item.id)).toEqual(['c1'])
        expect(result.utilityConversations?.[0].turns).toEqual(original().utilityConversations?.[0].turns)
    })

    test('(b) every conversation damaged restores an empty page, and nothing else of the profile is lost', async () => {
        const replace = new Map<string, Uint8Array | null>([...damagedAt(units[0].chunkKeys[0]), ...damagedAt(units[1].recordKey)])
        const file = await captured(replace)
        const result = await restored(file) as Assembled & { characters?: unknown[] }
        expect(result.utilityConversations ?? []).toEqual([])
        expect(result.characters).toEqual((original() as Assembled & { characters?: unknown[] }).characters)
    })

    test('(f) a conversation chunk of a newer format fails the export instead of being left out', async () => {
        const key = units[0].chunkKeys[0]
        const backend = await world.open(new Map([[key, newerTypeFrame(world.store.get(key) as Uint8Array)]]))
        const failure = await exportClosure(backend, { onUnits: async () => {} }).then(() => null, (error: unknown) => error)
        expect(failure).toBeInstanceOf(ExportClosureError)
        expect((failure as ExportClosureError).kind).toBe('too-new')
    })

    test('the restore defence: an omitted unit named at a row outside OMITTABLE_ROWS still fails the restore (guard)', async () => {
        const file = await captured(new Map())
        const shardTail = [...file.frames].find(([, frame]) => frame[5] === UNIT_TYPE.shard)?.[0] as string
        const frames = new Map(file.frames)
        frames.delete(shardTail)
        const attempt = (): unknown => planRestore({ frames, root: file.root, omitted: new Set([shardTail]), target: { legacyKeep: null, req: [] } })
        expect(attempt).toThrow(RtbRestoreError)
        expect(attempt).toThrow(/not a row where a unit may be left out/)
    })
})
