/**
 * The snapshot trim and the selection effect's `fronted` signal on the exported `takeStore2Snapshot`. The trim keeps the
 * live tracker's first character as the next window's sticky front, except when the effect reports nothing selected
 * (`fronted === null`) and no run of the tree is live; every unknown keeps the front.
 *
 * Labels: reproducer (fails on the base, which has no signal and always keeps the front), guard (passes with or without
 * the change).
 */
import { describe, expect, test } from 'vitest'
import { takeStore2Snapshot } from 'src/ts/storage/store2/saveLoop'
import { newRunCover } from 'src/ts/storage/treeCover'
import type { toSaveType } from 'src/ts/storage/risuSave'

function snapshotOf(tracker: toSaveType) {
    return takeStore2Snapshot({ tracker, reloadFlag: { state: false }, snapshotTaken: () => {} })
}

function trackerOf(character: string[]): toSaveType {
    return {
        character, chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false,
    }
}

describe('takeStore2Snapshot: the sticky front follows what the selection effect reports', () => {
    test('U1 reproducer: nothing selected and no live run drops the front, while the snapshot still names every mark and the ended run', () => {
        const live = trackerOf(['X', 'Y'])
        live.fronted = null
        live.epoch = 4
        const ended = newRunCover({})
        ended.endedAt = 4
        live.covers = [ended]

        const { toSave } = snapshotOf(live)

        expect(toSave.character).toEqual(['X', 'Y'])
        expect(toSave.covers).toEqual([ended])
        expect(live.character).toEqual([])
        expect(live.stickyFront).toBeUndefined()
    })

    test('U2 guard: a signal never reported keeps the front', () => {
        const live = trackerOf(['X', 'Y'])
        snapshotOf(live)
        expect(live.character).toEqual(['X'])
        expect(live.stickyFront).toBe('X')
    })

    test('U3 guard: a reported id keeps the front even when no run is live', () => {
        const live = trackerOf(['X', 'Y'])
        live.fronted = 'X'
        live.covers = []
        snapshotOf(live)
        expect(live.character).toEqual(['X'])
        expect(live.stickyFront).toBe('X')
    })

    test('U4 guard: a reported null with a live run keeps the front', () => {
        const live = trackerOf(['X', 'Y'])
        live.fronted = null
        live.covers = [newRunCover({})]
        snapshotOf(live)
        expect(live.character).toEqual(['X'])
        expect(live.stickyFront).toBe('X')
    })

    test('U5 guard: the signal is never copied into the snapshot, and the trim leaves it as it was', () => {
        const live = trackerOf(['X'])
        live.fronted = null
        const { toSave } = snapshotOf(live)
        expect(Object.prototype.hasOwnProperty.call(toSave, 'fronted')).toBe(false)
        expect(live.fronted).toBeNull()
    })

    test('U6 guard: a front that is the reported id is kept over a previous sticky front', () => {
        const live = trackerOf(['A', 'X'])
        live.stickyFront = 'X'
        live.fronted = 'A'
        // No live run, so only the signal keeps the front: a trim that compared the signal with the previous sticky front
        // instead of reading `null` would drop it here.
        snapshotOf(live)
        expect(live.character).toEqual(['A'])
        expect(live.stickyFront).toBe('A')
    })
})
