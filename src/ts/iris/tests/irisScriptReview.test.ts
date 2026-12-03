// @vitest-environment node
/**
 * The review state of a script card over proposals the real snapshot builds: a long change keeps the box locked until it
 * was opened in full, a short one ticks at once, and the confirmation is read once.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('localforage', () => ({ default: { createInstance: () => ({}) } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

import type { character } from 'src/ts/storage/database.svelte'
import { LUA_ROW, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import type { IrisScriptProposal } from '../irisScriptKind'
import {
    createScriptReview,
    markFullOpened,
    scriptReviewReady,
    scriptReviewUnlocked,
    setTicked,
    takeScriptConfirmation,
} from '../irisScriptReview.svelte'

function proposal(lua: string, stored: string): IrisScriptProposal {
    const list: Row[] = [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: stored }] }]
    const target = { type: 'character', chaId: 'cha-a', name: 'Alice', chats: [], chatPage: 0, triggerscript: list } as unknown as character
    const parsed = parseScriptArgs({ lua }, { chaId: 'cha-a', name: 'Alice' })
    if (parsed.ok === false) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotScriptProposal(target, parsed.parsed)
    if (snapshot.ok === false) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

const lines = (n: number, tag: string): string => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join('\n')
const longOne = (): IrisScriptProposal => proposal(lines(3000, 'new'), lines(3000, 'old'))
const shortOne = (): IrisScriptProposal => proposal('print(2)', 'print(1)')

describe('the review state', () => {
    test('T2 a long change cannot be ticked until it is opened in full; a short one ticks at once', () => {
        const long = longOne()
        expect(long.changes[0].view.long).toBe(true)
        createScriptReview(long)
        expect(scriptReviewUnlocked(long)).toBe(false)
        expect(setTicked(long, true)).toBe(false)
        expect(scriptReviewReady(long)).toBe(false)
        markFullOpened(long, long.changes[0].id)
        expect(scriptReviewUnlocked(long)).toBe(true)
        expect(setTicked(long, true)).toBe(true)
        expect(scriptReviewReady(long)).toBe(true)

        const short = shortOne()
        createScriptReview(short)
        expect(scriptReviewUnlocked(short)).toBe(true)
        expect(setTicked(short, true)).toBe(true)
        expect(scriptReviewReady(short)).toBe(true)
    })

    test('T2 a new object starts unticked with no record, and reading never creates one', () => {
        const fresh = shortOne()
        expect(scriptReviewReady(fresh)).toBe(false)
        expect(scriptReviewUnlocked(fresh)).toBe(false)
        expect(setTicked(fresh, true)).toBe(false)
        markFullOpened(fresh, fresh.changes[0].id)
        expect(scriptReviewReady(fresh)).toBe(false)
        expect(takeScriptConfirmation(fresh)).toBe(false)
        createScriptReview(fresh)
        expect(scriptReviewReady(fresh)).toBe(false)
        expect(takeScriptConfirmation(fresh)).toBe(false)
    })

    test('an equal copy of a proposal has no record of its own', () => {
        const original = shortOne()
        createScriptReview(original)
        setTicked(original, true)
        const copy = { ...original }
        expect(scriptReviewReady(copy)).toBe(false)
        expect(takeScriptConfirmation(copy)).toBe(false)
        expect(takeScriptConfirmation(original)).toBe(true)
    })

    test('T1 the confirmation is consumed by the first read', () => {
        const short = shortOne()
        createScriptReview(short)
        setTicked(short, true)
        expect(takeScriptConfirmation(short)).toBe(true)
        expect(takeScriptConfirmation(short)).toBe(false)
        expect(scriptReviewReady(short)).toBe(false)
    })

    test('unticking is always allowed, and the opened mark stays', () => {
        const long = longOne()
        createScriptReview(long)
        markFullOpened(long, long.changes[0].id)
        setTicked(long, true)
        expect(setTicked(long, false)).toBe(true)
        expect(scriptReviewReady(long)).toBe(false)
        expect(scriptReviewUnlocked(long)).toBe(true)
    })

    test('an unticked or locked read is consumed and gives false', () => {
        const long = longOne()
        createScriptReview(long)
        expect(takeScriptConfirmation(long)).toBe(false)
        expect(scriptReviewUnlocked(long)).toBe(false)
    })

    test('an id that is not a change of the proposal opens nothing', () => {
        const long = longOne()
        createScriptReview(long)
        markFullOpened(long, 'nope')
        expect(scriptReviewUnlocked(long)).toBe(false)
    })
})
