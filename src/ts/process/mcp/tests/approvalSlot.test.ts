/** The arguments snapshot an automatic approval is bound to: plain data only, so equal text always means equal arguments. */
import { describe, expect, test } from 'vitest'
import { snapshotArgs } from '../approvalSlot'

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
