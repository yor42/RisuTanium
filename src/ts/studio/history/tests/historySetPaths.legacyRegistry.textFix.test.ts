// Compatibility guard (#733): a build whose registry holds every row up to `orderByOrder`, but none of the five prompt text
// fix rows, refuses a record that names a fix path whole, whether it names it in a step or only as a restore key, keeps
// its bytes aside and never reads it with fewer steps. Passes before and after the new rows; it only guards the
// refusal once they exist. The literals are the shapes the real producer writes (textFix.records.test-helpers.ts,
// pinned by T733-PROD).
import { describe, expect, test, vi } from 'vitest'
import type { OwnerRecord, Step } from '../historyModel'
import { characterOwnerKey } from '../ownerPhase'
import { asideMarkKey, headerKey } from '../studioHistoryStore'
import { createMemoryStudioStore, seedOwner, storedRecord } from './studioStoreDoubles'
import { ABSENT, absentEditStep, asPath, restorePointOf, textOf } from './textFix.records.test-helpers'

vi.mock('../fieldRegistry', async (importOriginal) => {
    const original = await importOriginal<typeof import('../fieldRegistry')>()
    const fixes = new Set(['systemPromptFix', 'replaceGlobalNoteFix', 'additionalTextFix', 'personalityFix', 'scenarioFix'])
    const older = Object.keys(original.FIELD_SPECS).filter((path) => !fixes.has(path)) as (keyof typeof original.FIELD_SPECS)[]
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

describe('T733-OLD: an older registry refuses a record with a prompt text fix path whole and keeps its bytes', () => {
    test('a step that names systemPromptFix', async () => {
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [textStep('p:1', 'a', 'b'), absentEditStep('p:2')], undone: [], deleted: [], restore: null })
    })

    test('a record whose only mention is a restore key of scenarioFix', async () => {
        const restore = restorePointOf(asPath('scenarioFix'), ABSENT, textOf('x'))
        await refusedWhole({ ownerKey: OWNER, touchedAt: 4, done: [textStep('p:1', 'a', 'b')], undone: [], deleted: [], restore })
    })
})
