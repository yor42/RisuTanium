// @vitest-environment node
/**
 * The review state of a card over proposals the real snapshot builds (scripts and background embeddings): a long change keeps
 * the box locked until it was opened in full, a short one ticks at once, and the confirmation is read once.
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
import { escapeForApproval } from 'src/ts/process/mcp/risuaccess/writeApproval'
import { LUA_ROW, type Row } from 'src/ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import { parseScriptArgs, snapshotScriptProposal } from '../irisScriptProposal'
import { parseProposalArgs, snapshotProposal, type IrisProposal } from '../irisProposal'
import { IRIS_CARD_COLLAPSE_OVER } from '../irisCardClip'
import type { IrisScriptProposal } from '../irisScriptKind'
import {
    createReview,
    markFullOpened,
    needsReview,
    reviewReady,
    reviewUnlocked,
    setTicked,
    takeReviewConfirmation,
} from '../irisReview.svelte'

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
        createReview(long)
        expect(reviewUnlocked(long)).toBe(false)
        expect(setTicked(long, true)).toBe(false)
        expect(reviewReady(long)).toBe(false)
        markFullOpened(long, long.changes[0].id)
        expect(reviewUnlocked(long)).toBe(true)
        expect(setTicked(long, true)).toBe(true)
        expect(reviewReady(long)).toBe(true)

        const short = shortOne()
        createReview(short)
        expect(reviewUnlocked(short)).toBe(true)
        expect(setTicked(short, true)).toBe(true)
        expect(reviewReady(short)).toBe(true)
    })

    test('T2 a new object starts unticked with no record, and reading never creates one', () => {
        const fresh = shortOne()
        expect(reviewReady(fresh)).toBe(false)
        expect(reviewUnlocked(fresh)).toBe(false)
        expect(setTicked(fresh, true)).toBe(false)
        markFullOpened(fresh, fresh.changes[0].id)
        expect(reviewReady(fresh)).toBe(false)
        expect(takeReviewConfirmation(fresh)).toBe(false)
        createReview(fresh)
        expect(reviewReady(fresh)).toBe(false)
        expect(takeReviewConfirmation(fresh)).toBe(false)
    })

    test('an equal copy of a proposal has no record of its own', () => {
        const original = shortOne()
        createReview(original)
        setTicked(original, true)
        const copy = { ...original }
        expect(reviewReady(copy)).toBe(false)
        expect(takeReviewConfirmation(copy)).toBe(false)
        expect(takeReviewConfirmation(original)).toBe(true)
    })

    test('T1 the confirmation is consumed by the first read', () => {
        const short = shortOne()
        createReview(short)
        setTicked(short, true)
        expect(takeReviewConfirmation(short)).toBe(true)
        expect(takeReviewConfirmation(short)).toBe(false)
        expect(reviewReady(short)).toBe(false)
    })

    test('unticking is always allowed, and the opened mark stays', () => {
        const long = longOne()
        createReview(long)
        markFullOpened(long, long.changes[0].id)
        setTicked(long, true)
        expect(setTicked(long, false)).toBe(true)
        expect(reviewReady(long)).toBe(false)
        expect(reviewUnlocked(long)).toBe(true)
    })

    test('an unticked or locked read is consumed and gives false', () => {
        const long = longOne()
        createReview(long)
        expect(takeReviewConfirmation(long)).toBe(false)
        expect(reviewUnlocked(long)).toBe(false)
    })

    test('an id that is not a change of the proposal opens nothing', () => {
        const long = longOne()
        createReview(long)
        markFullOpened(long, 'nope')
        expect(reviewUnlocked(long)).toBe(false)
    })
})

function fieldProposal(args: Record<string, unknown>): IrisProposal {
    const target = { type: 'character', chaId: 'cha-a', name: 'Alice', desc: 'd0', backgroundHTML: 'old bg', chats: [], chatPage: 0 } as unknown as character
    const parsed = parseProposalArgs(args, { chaId: 'cha-a', name: 'Alice' })
    if ('error' in parsed) {
        throw new Error(parsed.error)
    }
    const snapshot = snapshotProposal(target, parsed.parsed)
    if ('error' in snapshot) {
        throw new Error(snapshot.error)
    }
    return snapshot.proposal
}

const background = (text: string): IrisProposal => fieldProposal({ backgroundEmbedding: text })

describe('the review state of a background embedding', () => {
    test('E4-T12a a long proposed text keeps the box locked until the field is opened in full, and the confirmation is read once', () => {
        const long = background('x'.repeat(1000))
        expect(needsReview(long)).toBe(true)
        createReview(long)
        expect(reviewUnlocked(long)).toBe(false)
        expect(setTicked(long, true)).toBe(false)
        markFullOpened(long, 'backgroundHTML')
        expect(setTicked(long, true)).toBe(true)
        expect(reviewReady(long)).toBe(true)
        expect(takeReviewConfirmation(long)).toBe(true)
        expect(takeReviewConfirmation(long)).toBe(false)
    })

    test('E4-T12b a short proposed text ticks at once, and a removal needs no opening', () => {
        const short = background('x'.repeat(100))
        createReview(short)
        expect(setTicked(short, true)).toBe(true)
        const removal = background('')
        createReview(removal)
        expect(setTicked(removal, true)).toBe(true)
    })

    test('E4-T12c length is measured on the escaped text: invisible characters count as their codes', () => {
        const text = 'a'.repeat(370) + '\u200B'.repeat(20)
        expect(text.length).toBeLessThanOrEqual(IRIS_CARD_COLLAPSE_OVER)
        expect(escapeForApproval(text, { singleLine: false }).length).toBeGreaterThan(IRIS_CARD_COLLAPSE_OVER)
        const p = background(text)
        createReview(p)
        expect(setTicked(p, true)).toBe(false)
        markFullOpened(p, 'backgroundHTML')
        expect(setTicked(p, true)).toBe(true)
    })

    test('E4-T12d a proposal that leaves the background embedding alone needs no review and cannot be ticked', () => {
        const p = fieldProposal({ description: 'new' })
        expect(needsReview(p)).toBe(false)
        createReview(p)
        expect(setTicked(p, true)).toBe(false)
        expect(takeReviewConfirmation(p)).toBe(false)
    })

    test('E4-T12e the boundary is the card clip: 400 escaped characters tick at once, 401 need opening', () => {
        const at = background('b'.repeat(IRIS_CARD_COLLAPSE_OVER))
        createReview(at)
        expect(setTicked(at, true)).toBe(true)
        const over = background('b'.repeat(IRIS_CARD_COLLAPSE_OVER + 1))
        createReview(over)
        expect(setTicked(over, true)).toBe(false)
        markFullOpened(over, 'backgroundHTML')
        expect(setTicked(over, true)).toBe(true)
    })
})
