/**
 * The per-subject run count behind the run probe (MC-13512, #2671). The count must be reactive: a reader of
 * `folderGrantSubjectRunning` has to re-run when the last run of a subject ends, or the Undo controls stay disabled.
 * The probe registered here is the same shape the conversation module registers (`count > 0`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync } from 'svelte'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import {
    folderGrantRunCount, folderGrantRunEnded, folderGrantRunStarted, folderGrantSubjectRunning, resetFolderGrantsForTests, setFolderGrantRunProbe,
    type GrantSubject,
} from '../folderGrants'

const A: GrantSubject = { kind: 'assistant', id: 'a1' }
const B: GrantSubject = { kind: 'assistant', id: 'b1' }

beforeEach(() => {
    resetFolderGrantsForTests()
    setFolderGrantRunProbe((subject) => folderGrantRunCount(subject) > 0)
})

afterEach(() => {
    resetFolderGrantsForTests()
})

describe('A-T7r the run count is reactive', () => {
    test('probe_change_reruns_effect: a reader sees false, true, false as a run starts and ends', () => {
        const seen: boolean[] = []
        const stop = $effect.root(() => {
            $effect(() => {
                seen.push(folderGrantSubjectRunning(A))
            })
        })
        flushSync()
        folderGrantRunStarted(A)
        flushSync()
        folderGrantRunEnded(A)
        flushSync()
        stop()

        expect(seen).toEqual([false, true, false])
    })

    test('counts are per subject and per run: the first end of two keeps the subject running, and an extra end never goes below zero', () => {
        folderGrantRunStarted(A)
        folderGrantRunStarted(A)
        folderGrantRunStarted(B)
        folderGrantRunEnded(A)

        expect(folderGrantRunCount(A)).toBe(1)
        expect(folderGrantSubjectRunning(A)).toBe(true)
        expect(folderGrantRunCount(B)).toBe(1)

        folderGrantRunEnded(A)
        folderGrantRunEnded(A)

        expect(folderGrantRunCount(A)).toBe(0)
        expect(folderGrantSubjectRunning(A)).toBe(false)
        expect(folderGrantSubjectRunning(B)).toBe(true)
    })

    test('the test reset clears the counts as well as the probe', () => {
        folderGrantRunStarted(A)

        resetFolderGrantsForTests()

        expect(folderGrantRunCount(A)).toBe(0)
        expect(folderGrantSubjectRunning(A)).toBe(true)
    })
})
