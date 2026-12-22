/**
 * The proposal sink of a saved Hybrid run: what it stores, and when it refuses (revocation, abort, the pending-card limit
 * and half of the turn budget). The proposals are hand-built field proposals; the fingerprint is the real `fpOf`.
 */
import { describe, expect, test } from 'vitest'
import { createIrisCardSink } from '../irisCardSink'
import { fpOf } from '../irisCardFacts'
import type { IrisAnyProposal, IrisProposal } from '../irisProposal'

function proposalOf(chaId = 'A', before = 'old'): IrisProposal {
    return {
        id: 'iris-1', key: `dialogue:${chaId}`, chaId, characterName: 'Alice',
        changes: [{
            kind: 'field', arg: 'description', path: 'desc', label: 'Description',
            before: { had: true, value: before }, after: 'new', beforeSize: { chars: 3, lines: 1 }, afterSize: { chars: 3, lines: 1 },
        }],
        addedHosts: [], addedMore: 0,
    }
}

const ORIGIN = { tool: 'iris-propose-character-edit', args: { id: 'Alice', description: 'new' } }

function make(over: Partial<Parameters<typeof createIrisCardSink>[0]> = {}) {
    return createIrisCardSink({ limit: 3, storedPending: 0, turnBytesLimit: 262144, signal: new AbortController().signal, allowed: () => true, ...over })
}

describe('what the sink stores', () => {
    test('T2 a draft holds the tool, the character target, the arguments without id, and the fingerprint of the facts', () => {
        const held = make()
        const proposal: IrisAnyProposal = proposalOf()
        expect(held.sink(proposal, ORIGIN)).toBe(true)
        expect(held.items()).toEqual([{ tool: 'iris-propose-character-edit', target: { k: 'character', id: 'A' }, args: { description: 'new' }, fp: fpOf(proposal) }])
        expect(ORIGIN.args.id).toBe('Alice')
    })

    test('the fingerprint changes with the facts the proposal was made against', () => {
        expect(fpOf(proposalOf('A', 'old'))).not.toBe(fpOf(proposalOf('A', 'other')))
        expect(fpOf(proposalOf('A', 'old'))).toBe(fpOf(proposalOf('A', 'old')))
    })

    test('a call with no origin, an unknown tool or non-object arguments stores nothing', () => {
        const held = make()
        expect(held.sink(proposalOf())).toBe(false)
        expect(held.sink(proposalOf(), { tool: 'risu-set-character-info', args: {} })).toBe(false)
        expect(held.sink(proposalOf(), { tool: 'iris-propose-character-edit', args: 'x' })).toBe(false)
        expect(held.items()).toEqual([])
    })
})

describe('when the sink refuses', () => {
    test('T3b a sink called after the run stopped being allowed refuses and stores nothing', () => {
        let allowed = true
        const held = make({ allowed: () => allowed })
        expect(held.sink(proposalOf(), ORIGIN)).toBe(true)
        allowed = false
        expect(held.sink(proposalOf(), ORIGIN)).toBe(false)
        expect(held.items()).toHaveLength(1)
    })

    test('only the size refusal reports sizeRefused; the count limit and a revoked run do not, and a later accepted call clears it', () => {
        const full = make({ limit: 1, storedPending: 1 })
        expect(full.sink(proposalOf(), ORIGIN)).toBe(false)
        expect(full.sink.sizeRefused?.()).toBe(false)
        const held = make({ turnBytesLimit: 16384 })
        expect(held.sink(proposalOf(), { tool: 'iris-propose-character-edit', args: { description: 'x'.repeat(10 * 1024) } })).toBe(false)
        expect(held.sink.sizeRefused?.()).toBe(true)
        expect(held.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(held.sink.sizeRefused?.()).toBe(false)
    })

    test('an aborted run refuses', () => {
        const controller = new AbortController()
        const held = make({ signal: controller.signal })
        controller.abort()
        expect(held.sink(proposalOf(), ORIGIN)).toBe(false)
    })

    test('T11 with a limit of 3 and 3 pending in earlier turns the fourth is refused, and this run counts its own', () => {
        const full = make({ limit: 3, storedPending: 3 })
        expect(full.sink(proposalOf(), ORIGIN)).toBe(false)
        const partly = make({ limit: 3, storedPending: 1 })
        expect(partly.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(partly.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(partly.sink(proposalOf(), ORIGIN)).toBe(false)
        expect(partly.items()).toHaveLength(2)
    })

    test('T12 at 256 KiB a 150 KiB item is refused and a 100 KiB item is kept; at 16 KiB a 4 KiB item is kept and a 10 KiB item is refused', () => {
        const big = (kib: number) => ({ tool: 'iris-propose-character-edit', args: { description: 'x'.repeat(kib * 1024) } })
        expect(make({ turnBytesLimit: 262144 }).sink(proposalOf(), big(150))).toBe(false)
        expect(make({ turnBytesLimit: 262144 }).sink(proposalOf(), big(100))).toBe(true)
        expect(make({ turnBytesLimit: 16384 }).sink(proposalOf(), big(4))).toBe(true)
        expect(make({ turnBytesLimit: 16384 }).sink(proposalOf(), big(10))).toBe(false)
    })

    test('T12 the half budget counts every card of the run, not each alone', () => {
        const held = make({ limit: 10, turnBytesLimit: 16384 })
        const origin = { tool: 'iris-propose-character-edit', args: { description: 'x'.repeat(5000) } }
        expect(held.sink(proposalOf(), origin)).toBe(true)
        expect(held.sink(proposalOf(), origin)).toBe(false)
        expect(held.sink.sizeRefused?.()).toBe(true)
        expect(held.items()).toHaveLength(1)
    })
})
