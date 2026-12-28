/**
 * The proposal sink of a saved Hybrid run: what it stores, and when it refuses (revocation, abort, the pending-card limit
 * and half of the turn budget). The proposals are hand-built field proposals; the fingerprint is the real `fpOf`.
 */
import { describe, expect, test } from 'vitest'
import { createIrisCardSink } from '../irisCardSink'
import { fpOf, LIFECYCLE_FP } from '../irisCardFacts'
import type { IrisAnyProposal, IrisProposal } from '../irisProposal'
import type { IrisCardDraft } from '../../process/utility/conversations/irisCards'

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

describe('E5 lifecycle suggestions (delete and new character)', () => {
    const DEL = { tool: 'iris-propose-character-delete', target: { k: 'character', id: 'C' }, args: {} } as const
    const CREATE = { tool: 'iris-propose-character-create', target: { k: 'new-character' }, args: { name: 'Mira' } } as const
    const withTools = (over: Partial<Parameters<typeof createIrisCardSink>[0]> = {}) => make({ toolLimits: { delete: 1, create: 1 }, storedByTool: { delete: 0, create: 0 }, ...over })

    test('T6 a delete is stored with the lifecycle fingerprint and no id; a second delete is refused by the delete limit', () => {
        const held = withTools()
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
        expect(held.items()).toEqual([{ tool: DEL.tool, target: DEL.target, args: {}, fp: LIFECYCLE_FP }])
        expect(held.sink.storeLifecycle!(DEL)).toBe('tool-limit')
        expect(held.items()).toHaveLength(1)
    })

    test('T6 a limit of 5 with 4 stored accepts one more delete and refuses the sixth', () => {
        const held = withTools({ toolLimits: { delete: 5, create: 1 }, storedByTool: { delete: 4, create: 0 }, limit: 10 })
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
        expect(held.sink.storeLifecycle!(DEL)).toBe('tool-limit')
    })

    test('T6b with the card limit full of field cards a delete is refused by the card limit though its own limit is free', () => {
        const held = withTools({ limit: 3, storedPending: 3 })
        expect(held.sink.storeLifecycle!(DEL)).toBe('limit')
        expect(held.items()).toEqual([])
    })

    test('T6b a lifecycle card counts toward the card limit of this run', () => {
        const held = withTools({ limit: 2, toolLimits: { delete: 3, create: 3 } })
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
        expect(held.sink.storeLifecycle!(CREATE)).toBe('stored')
        expect(held.sink.storeLifecycle!(DEL)).toBe('limit')
    })

    test('T10 a create counts the ones stored in an earlier turn and the ones of this run, per tool', () => {
        expect(withTools({ storedByTool: { delete: 0, create: 1 } }).sink.storeLifecycle!(CREATE)).toBe('tool-limit')
        const held = withTools()
        expect(held.sink.storeLifecycle!(CREATE)).toBe('stored')
        expect(held.sink.storeLifecycle!(CREATE)).toBe('tool-limit')
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
    })

    test('a revoked or aborted run, a wrong tool, a wrong target kind and an oversized draft are refused', () => {
        let allowed = true
        const held = withTools({ allowed: () => allowed })
        expect(held.sink.storeLifecycle!({ ...DEL, tool: 'iris-propose-character-edit' })).toBe('refused')
        expect(held.sink.storeLifecycle!({ ...DEL, target: { k: 'new-character' } })).toBe('refused')
        expect(held.sink.storeLifecycle!({ ...CREATE, target: { k: 'character', id: 'x' } })).toBe('refused')
        expect(held.sink.storeLifecycle!({ ...CREATE, args: { name: 'x', description: 'y'.repeat(300_000) } })).toBe('size')
        expect(held.sink.sizeRefused!()).toBe(true)
        allowed = false
        expect(held.sink.storeLifecycle!(DEL)).toBe('refused')
        expect(held.sink.sizeRefused!()).toBe(false)
        expect(held.items()).toEqual([])
    })

    test('T14 the generic path stores nothing for a lifecycle tool, whatever the proposal', () => {
        const held = withTools()
        expect(held.sink(proposalOf('C'), { tool: 'iris-propose-character-delete', args: {} })).toBe(false)
        expect(held.sink(proposalOf('C'), { tool: 'iris-propose-character-create', args: { name: 'x' } })).toBe(false)
        expect(held.items()).toEqual([])
    })

    test('a sink built without tool limits reads 1 and 0', () => {
        const held = make()
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
        expect(held.sink.storeLifecycle!(DEL)).toBe('tool-limit')
    })
})
describe('suggestions of earlier parts', () => {
    const DEL = { tool: 'iris-propose-character-delete', target: { k: 'character', id: 'C' }, args: {} } as const
    const PERSONA = { tool: 'iris-propose-persona-edit', target: { k: 'persona', id: 'p1' }, args: { note: 'n' }, fp: 'fp-p' } as const
    const CHAR = { tool: 'iris-propose-character-edit', target: { k: 'character', id: 'A' }, args: { description: 'new' }, fp: fpOf(proposalOf()) } as const
    const earlier = (...drafts: IrisCardDraft[]) => ({ drafts, full: false })

    test('they count toward the card, delete and size limits of the run, and come first', () => {
        const counted = make({ limit: 2, earlier: earlier(PERSONA) })
        expect(counted.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(counted.sink.storeOwned!({ ...PERSONA, args: { note: 'other' } })).toBe('limit')
        expect(counted.items().map((draft) => draft.tool)).toEqual([PERSONA.tool, 'iris-propose-character-edit'])

        const deletes = make({ toolLimits: { delete: 1, create: 1 }, earlier: earlier({ ...DEL, fp: LIFECYCLE_FP }) })
        expect(deletes.sink.storeLifecycle!({ ...DEL, target: { k: 'character', id: 'D' } })).toBe('tool-limit')

        const sized = make({ turnBytesLimit: 16384, earlier: earlier({ ...PERSONA, args: { note: 'x'.repeat(5000) } }) })
        expect(sized.sink(proposalOf(), { tool: 'iris-propose-character-edit', args: { description: 'x'.repeat(5000) } })).toBe(false)
        expect(sized.sink.sizeRefused?.()).toBe(true)
    })

    test('an equal suggestion of any kind is answered as stored, adds nothing and does not mark the reply full', () => {
        const held = make({ limit: 1, toolLimits: { delete: 1, create: 1 }, earlier: earlier(CHAR, PERSONA, { ...DEL, fp: LIFECYCLE_FP }) })
        expect(held.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(held.sink.storeOwned!(PERSONA)).toBe('stored')
        expect(held.sink.storeLifecycle!(DEL)).toBe('stored')
        expect(held.items()).toHaveLength(3)
        expect(held.full()).toBe(false)
    })

    test('a full mark of an earlier part stays', () => {
        expect(make({ earlier: { drafts: [], full: true } }).full()).toBe(true)
    })

    test('a repeat within one part is stored as before', () => {
        const held = make()
        expect(held.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(held.sink(proposalOf(), ORIGIN)).toBe(true)
        expect(held.items()).toHaveLength(2)
    })
})

describe('E6 owned suggestions (settings and persona)', () => {
    const SETTINGS = { tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 }, fp: 'fp-s' } as const
    const PERSONA = { tool: 'iris-propose-persona-edit', target: { k: 'persona', id: 'p1' }, args: { note: 'n' }, fp: 'fp-p' } as const

    test('G-T5 the character path stores nothing for an owned tool, whatever the proposal', () => {
        const held = make()
        expect(held.sink(proposalOf(), { tool: 'iris-propose-settings-edit', args: { temperature: 90 } })).toBe(false)
        expect(held.sink(proposalOf(), { tool: 'iris-propose-persona-edit', args: { note: 'n' } })).toBe(false)
        expect(held.items()).toEqual([])
    })

    test('an owned draft is stored as given and counts toward the card limit of the run', () => {
        const held = make({ limit: 2 })
        expect(held.sink.storeOwned!(SETTINGS)).toBe('stored')
        expect(held.sink.storeOwned!(PERSONA)).toBe('stored')
        expect(held.sink.storeOwned!(PERSONA)).toBe('limit')
        expect(held.items()).toEqual([SETTINGS, PERSONA])
    })

    test('a revoked or aborted run, a wrong tool, a mismatched target kind, null arguments and an empty fingerprint are refused', () => {
        let allowed = true
        const held = make({ allowed: () => allowed })
        expect(held.sink.storeOwned!({ ...SETTINGS, tool: 'iris-propose-character-edit' })).toBe('refused')
        expect(held.sink.storeOwned!({ ...SETTINGS, target: { k: 'persona', id: 'p1' } })).toBe('refused')
        expect(held.sink.storeOwned!({ ...PERSONA, target: { k: 'settings' } })).toBe('refused')
        expect(held.sink.storeOwned!({ ...PERSONA, target: { k: 'character', id: 'p1' } })).toBe('refused')
        expect(held.sink.storeOwned!({ ...SETTINGS, fp: '' })).toBe('refused')
        expect(held.items()).toEqual([])
        allowed = false
        expect(held.sink.storeOwned!(SETTINGS)).toBe('refused')
        expect(held.items()).toEqual([])
    })

    test('an oversized draft is refused by size and reports it', () => {
        const held = make()
        expect(held.sink.storeOwned!({ ...PERSONA, args: { note: 'y'.repeat(300_000) } })).toBe('size')
        expect(held.sink.sizeRefused!()).toBe(true)
        expect(held.items()).toEqual([])
    })
})