// Compatibility guard (#980): a build whose registry holds every row but `firstMessageFix` and `exampleMessageFix` refuses a
// record that names either fix path whole, whether it names it in a step, in a revert step beside a list op, or only as a
// restore key, keeps its bytes aside and never reads it with fewer steps. The literals name the fix paths themselves, so
// before the rows exist they are unknown to the real registry too and the guard is not a reproducer; it guards the refusal
// once the rows exist. The literals are the shapes the real producer writes (greetingFix.records.test-helpers.ts, pinned
// by P1 and P2).
import { describe, expect, test, vi } from 'vitest'
import type { OwnerRecord, RestorePoint, Step } from '../historyModel'
import { characterOwnerKey } from '../ownerPhase'
import { asideMarkKey, headerKey } from '../studioHistoryStore'
import { createMemoryStudioStore, seedOwner, storedRecord } from './studioStoreDoubles'
import { ABSENT, EX_FIX_NAME, FM_BASE, FM_FIX_NAME, fixAbsentStep, fixForeignStep, restorePointOf, textOf } from './greetingFix.records.test-helpers'

vi.mock('../fieldRegistry', async (importOriginal) => {
    const original = await importOriginal<typeof import('../fieldRegistry')>()
    const drop = new Set(['firstMessageFix', 'exampleMessageFix'])
    const older = Object.keys(original.FIELD_SPECS).filter((path) => !drop.has(path)) as (keyof typeof original.FIELD_SPECS)[]
    return {
        ...original,
        FIELD_SPECS: Object.fromEntries(older.map((path) => [path, original.FIELD_SPECS[path]])),
        FIELD_PRESENTATION: Object.fromEntries(older.map((path) => [path, original.FIELD_PRESENTATION[path]])),
    }
})

const OWNER = characterOwnerKey('c1')

function textStep(id: string, before: string, after: string): Step {
    return { id, at: 1, label: { kind: 'field', field: 'desc' }, ops: [{ op: 'set', path: 'desc', before: { had: true, value: before }, after: { had: true, value: after } }] }
}

async function refusedWhole(written: OwnerRecord): Promise<void> {
    const shared = new Map<string, string>()
    seedOwner(shared, written, 'w:1')
    expect(storedRecord(shared, OWNER)).toBeNull()
    const originals = [...shared].filter(([key]) => key.startsWith('e:'))
    expect(originals.length).toBeGreaterThan(0)
    const headerText = shared.get(headerKey(OWNER))

    const store = createMemoryStudioStore({ shared })
    expect(await store.load(OWNER)).toEqual({ kind: 'unreadable' })
    const mine: OwnerRecord = { ownerKey: OWNER, touchedAt: 9, done: [textStep('p:9', 'a', 'b')], undone: [], deleted: [], restore: null }
    expect(await store.save(OWNER, mine, new Set([OWNER]))).toMatchObject({ kind: 'ok', asided: true })
    expect(shared.get(asideMarkKey(OWNER))).toBe(headerText)
    for (const [key, value] of originals) {
        expect(shared.get(key), key).toBe(value)
    }
}

describe('G3: an older registry refuses a record with a greeting fix path whole and keeps its bytes', () => {
    test.each(['firstMessage', 'exampleMessage'] as const)('(i) a step that names the %s fix path, over a missing key and over a stored 5', async (base) => {
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [textStep('p:1', 'a', 'b'), fixAbsentStep(base, 'p:2')], undone: [], deleted: [], restore: null })
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [fixForeignStep(base)], undone: [], deleted: [], restore: null })
    })

    test.each([FM_FIX_NAME, EX_FIX_NAME])('(ii) a record whose only mention is a restore key of %s', async (path) => {
        const restore = restorePointOf(path, ABSENT, textOf('x'))
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [textStep('p:1', 'a', 'b')], undone: [], deleted: [], restore })
    })

    test('(iii) a swap record: the first message set on the base path beside a list op, and the slot restore key alone', async () => {
        const swap: Step = {
            id: 'p:1',
            at: 1,
            label: { kind: 'greetingSwap' },
            ops: [
                { op: 'set', path: FM_BASE, before: textOf('M'), after: textOf('g1') },
                { op: 'listSet', index: 1, before: 'g1', after: 'M' },
            ],
        }
        const restore: RestorePoint = restorePointOf(FM_FIX_NAME, textOf('M'), textOf('g1'))
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [swap], undone: [], deleted: [], restore })
    })

    test('(iv) a revert step holding a set of the slot and a list op', async () => {
        const revert: Step = {
            id: 'p:2',
            at: 2,
            label: { kind: 'revert', toStepId: 'p:1' },
            ops: [
                { op: 'set', path: FM_FIX_NAME, before: textOf('g1'), after: textOf('M') },
                { op: 'listSet', index: 1, before: 'M', after: 'g1' },
            ],
        }
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [textStep('p:1', 'a', 'b'), revert], undone: [], deleted: [], restore: null })
    })
})
