// @vitest-environment node

/**
 * The card source read of the create-from-a-character flow (#2366 UI stage): the call shape of the one-item import batch, what
 * each reader outcome turns into, and the chooser that returns nothing. All are diagnostic tests of a new module.
 *
 * REAL: the card source module. MOCKED: `characterCards` (`importCharacterFile`), `importBatch` (`runImportBatch`, a stand-in that
 * runs the one item and reports the outcome the way the real batch summarizes it) and `util` (the file chooser).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { character } from '../storage/database.svelte'

const h = vi.hoisted(() => ({
    importFile: vi.fn(),
    choose: vi.fn(),
    batches: [] as Array<{ items: unknown[], opts: unknown, outcome: unknown }>,
}))

vi.mock('../characterCards', () => ({ importCharacterFile: h.importFile }))
vi.mock('../util', () => ({ selectSingleFileObject: h.choose }))
vi.mock('../importBatch', () => ({
    runImportBatch: async (items: Array<{ run: (progress: object) => Promise<unknown> }>, opts: unknown) => {
        const outcome = await items[0].run({})
        h.batches.push({ items, opts, outcome })
        return { imported: 0, skipped: 0, declined: 0, notImported: 0, notes: [], own: outcome, message: null }
    },
}))

import { language } from '../../lang'
import { readCardSource } from './assistantCardSource'

const card = { chaId: 'card', name: 'Card' } as unknown as character
const file = new File([new Uint8Array([1, 2])], 'ann.png')

beforeEach(() => {
    h.importFile.mockReset()
    h.choose.mockReset()
    h.batches.length = 0
})

describe('readCardSource', () => {
    test('the chooser takes any file, and the reader is asked for the character, not an import', async () => {
        h.choose.mockResolvedValue(file)
        h.importFile.mockResolvedValue({ kind: 'imported', index: null, character: card, carriage: { format: 'old' } })

        const read = await readCardSource()

        expect(h.choose).toHaveBeenCalledWith(['*'])
        expect(h.importFile).toHaveBeenCalledTimes(1)
        expect(h.importFile.mock.calls[0][0]).toEqual({ name: 'ann.png', data: file, returnCharacter: true })
        expect(read).toBe(card)
        const batch = h.batches[0]
        expect((batch.items[0] as { name: string, size: number }).size).toBe(2)
        expect(batch.opts).toMatchObject({ task: { title: language.cardUpdate.taskTitle }, failedHeadline: language.cardUpdate.readFailed })
        // The item ends as declined, so the batch records no imported result.
        expect(batch.outcome).toEqual({ kind: 'declined' })
    })

    test('an imported outcome with no character is refused as not a card file and yields nothing', async () => {
        h.choose.mockResolvedValue(file)
        h.importFile.mockResolvedValue({ kind: 'imported', index: 3 })

        expect(await readCardSource()).toBeNull()
        expect(h.batches[0].outcome).toEqual({ kind: 'refused', reason: language.importNotCardFile })
    })

    test.each([
        ['refused', { kind: 'refused', reason: 'No.' }],
        ['failed', { kind: 'failed', error: 'x' }],
        ['skipped', { kind: 'skipped' }],
        ['declined', { kind: 'declined' }],
    ])('a %s outcome is passed through to the batch and yields nothing', async (_label, outcome) => {
        h.choose.mockResolvedValue(file)
        h.importFile.mockResolvedValue(outcome)

        expect(await readCardSource()).toBeNull()
        expect(h.batches[0].outcome).toEqual(outcome)
    })

    test('a cancelled chooser reads nothing and starts no batch', async () => {
        h.choose.mockResolvedValue(null)

        expect(await readCardSource()).toBeNull()
        expect(h.importFile).not.toHaveBeenCalled()
        expect(h.batches).toHaveLength(0)
    })
})
