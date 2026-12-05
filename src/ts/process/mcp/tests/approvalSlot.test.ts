/**
 * The approval slot (#1265 S5, PLAN G): inert by default, and the contract a later judge must keep. Unit level: the
 * default slot, the test factory and the consult wrapper.
 */
import { describe, expect, test, vi } from 'vitest'
import { activeApprovalSlot, buildSlotDescriptor, snapshotArgs, consultApprovalSlot, createApprovalSlot, NO_APPROVAL_SLOT, slotArgsHash, slotEligible, type SlotAdvisor, type SlotDescriptor } from '../approvalSlot'
import { CAPABILITY_CLASSES } from '../toolCapability'

async function descriptor(cap: SlotDescriptor['cap'] = 'workspace-write'): Promise<SlotDescriptor> {
    const built = await buildSlotDescriptor({ cap, tool: 'write_file', ws: 'ws1', snapshot: snapshotArgs({ path: 'a.md', text: 'héllo' })!, mode: 'utility' })
    if (built === null) {
        throw new Error('descriptor')
    }
    return built
}
const signal = () => new AbortController().signal

describe('inert by default', () => {
    test('the active slot is the constant none slot and abstains for every class', async () => {
        expect(activeApprovalSlot()).toBe(NO_APPROVAL_SLOT)
        for (const cap of CAPABILITY_CLASSES) {
            expect(await NO_APPROVAL_SLOT.consult(await descriptor(cap), signal())).toBe('abstain')
        }
    })

    test('an unarmed slot never calls its advisors, even approve-everything ones', async () => {
        const advisor = vi.fn(() => 'approve')
        const slot = createApprovalSlot({ armed: false, advisors: [advisor] })
        expect(await consultApprovalSlot(slot, await descriptor(), {})).toBe('abstain')
        expect(advisor).not.toHaveBeenCalled()
    })

    test('an armed slot without advisors abstains', async () => {
        expect(await consultApprovalSlot(createApprovalSlot({ armed: true, advisors: [] }), await descriptor(), {})).toBe('abstain')
    })

    test('the module exports no way to install or arm a slot', async () => {
        const names = Object.keys(await import('../approvalSlot')).sort()
        expect(names.filter((name) => /^(set|register|install|arm)/i.test(name))).toEqual([])
    })
})

describe('eligibility comes from the capability table only', () => {
    test('only workspace-write is eligible today', () => {
        expect(CAPABILITY_CLASSES.filter((cap) => slotEligible(cap))).toEqual(['workspace-write'])
    })

    test('an approve-everything armed slot approves only the eligible class; the never classes abstain', async () => {
        const slot = createApprovalSlot({ armed: true, advisors: [() => 'approve'] })
        for (const cap of CAPABILITY_CLASSES) {
            const verdict = await consultApprovalSlot(slot, await descriptor(cap), {})
            expect(verdict, cap).toBe(cap === 'workspace-write' ? 'approve' : 'abstain')
        }
        for (const cap of ['instruction-write', 'code-run', 'network-mcp', 'workspace-delete'] as const) {
            expect(await consultApprovalSlot(slot, await descriptor(cap), {}), cap).toBe('abstain')
        }
    })

    test('an unknown future class abstains', async () => {
        const slot = createApprovalSlot({ armed: true, advisors: [() => 'approve'] })
        const future = { ...(await descriptor()), cap: 'future-class' } as unknown as SlotDescriptor
        expect(await consultApprovalSlot(slot, future, {})).toBe('abstain')
    })
})

describe('failures are abstains', () => {
    const run = async (advisors: SlotAdvisor[], options = {}) => consultApprovalSlot(createApprovalSlot({ armed: true, advisors }), await descriptor(), options)

    test('throw, reject, malformed answers', async () => {
        expect(await run([() => { throw new Error('x') }])).toBe('abstain')
        expect(await run([async () => { throw new Error('x') }])).toBe('abstain')
        for (const bad of [undefined, null, true, 'APPROVE', 'allow', { v: 'approve' }, 1]) {
            expect(await run([() => bad]), String(bad)).toBe('abstain')
        }
    })

    test('timeout abstains and aborts the advisor signal', async () => {
        let seen: AbortSignal | null = null
        const answer = await run([(_d, s) => { seen = s; return new Promise(() => { }) }], { timeoutMs: 20 })
        expect(answer).toBe('abstain')
        expect(seen!.aborted).toBe(true)
    })

    test('a stopped run abstains, before and during the call', async () => {
        const stopped = new AbortController()
        stopped.abort()
        expect(await run([() => 'approve'], { signal: stopped.signal })).toBe('abstain')
        const during = new AbortController()
        const started = Date.now()
        const pending = run([() => new Promise(() => { })], { signal: during.signal, timeoutMs: 5000 })
        during.abort()
        expect(await pending).toBe('abstain')
        expect(Date.now() - started).toBeLessThan(2000)
    })

    test('one failing or abstaining advisor keeps an approval from standing; a deny wins over an approve', async () => {
        expect(await run([() => 'approve', () => { throw new Error('x') }])).toBe('abstain')
        expect(await run([() => 'approve', () => 'abstain'])).toBe('abstain')
        expect(await run([() => 'approve', () => 'deny'])).toBe('deny')
        expect(await run([() => 'approve', () => 'approve'])).toBe('approve')
    })

    test('a slot that answers late with approve after the timeout is not honoured', async () => {
        const late: SlotAdvisor = () => new Promise((resolve) => setTimeout(() => resolve('approve'), 60))
        expect(await run([late], { timeoutMs: 10 })).toBe('abstain')
    })
})

describe('the snapshot is plain data only (equal text must mean equal arguments)', () => {
    test('a toJSON, a non-enumerable key, a getter, a class instance, a symbol key and a sparse array give no snapshot', () => {
        const withToJson: Record<string, unknown> = { path: 'a.md', text: 'x' }
        withToJson.toJSON = () => ({ path: 'a.md', text: 'x' })
        const hidden: Record<string, unknown> = { path: 'a.md' }
        Object.defineProperty(hidden, 'text', { value: 'x', enumerable: false })
        const getter = { path: 'a.md', get text() { return 'x' } }
        class Args { path = 'a.md' }
        const symbol: Record<PropertyKey, unknown> = { path: 'a.md' }
        symbol[Symbol('s')] = 1
        for (const bad of [withToJson, hidden, getter, new Args(), symbol, [1, , 3], { n: Infinity }, { f: () => 1 }, { u: undefined }]) {
            expect(snapshotArgs(bad)).toBeNull()
        }
    })

    test('plain data gives a key-order independent snapshot, and nested plain data is allowed', () => {
        expect(snapshotArgs({ b: [1, 'x', null, true], a: { c: 'd' } })).toBe(snapshotArgs({ a: { c: 'd' }, b: [1, 'x', null, true] }))
        expect(snapshotArgs(Object.create(null))).toBe('{}')
    })
})

describe('the redacted descriptor', () => {
    test('carries class, tool, workspace, normalized path, byte size, mode and hash, and no argument text', async () => {
        const built = await buildSlotDescriptor({ cap: 'workspace-write', tool: 'write_file', ws: 'ws1', snapshot: snapshotArgs({ path: 'dir/a.md', text: 'héllo CANARY' })!, mode: 'hybrid' })
        expect(built).toMatchObject({ cap: 'workspace-write', tool: 'write_file', ws: 'ws1', path: 'dir/a.md', bytes: 13, mode: 'hybrid' })
        expect(built!.argsHash).toMatch(/^[0-9a-f]{64}$/)
        expect(JSON.stringify(built)).not.toContain('CANARY')
        expect(Object.isFrozen(built)).toBe(true)
    })

    test('the hash ignores key order, differs for different arguments, and is null for arguments that cannot be rendered', async () => {
        expect(await slotArgsHash({ a: 1, b: 2 })).toBe(await slotArgsHash({ b: 2, a: 1 }))
        expect(await slotArgsHash({ a: 1 })).not.toBe(await slotArgsHash({ a: 2 }))
        const cyclic: Record<string, unknown> = {}
        cyclic.self = cyclic
        expect(await slotArgsHash(cyclic)).toBeNull()
        expect(snapshotArgs(cyclic)).toBeNull()
    })
})
