/**
 * Compatibility guard (passes on a build with no script approvals): "Revoke all" takes back every saved tool grant and leaves
 * the script approvals file alone, because a script approval is not a grant. The approvals bytes are seeded raw, so this file
 * imports no script module and runs against any build.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))

import { addToolGrant, listToolGrants, resetToolGrantsForTests, revokeAllToolGrants } from '../toolGrants'

const KEY = 'consent/script-approvals.json'
const GOLDEN = '{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f","at":1700000000000}}}}'
let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetToolGrantsForTests()
})

describe('Revoke all', () => {
    test('empties the tool grants and keeps the script approvals bytes', async () => {
        store.files.set(KEY, new TextEncoder().encode(GOLDEN))
        expect(await addToolGrant('w1', 'internal:workspace', 'write_file')).toBe(true)
        expect((await listToolGrants()).length).toBe(1)
        const n = store.writes.length

        expect(await revokeAllToolGrants()).toBe(true)

        expect(await listToolGrants()).toEqual([])
        expect(new TextDecoder().decode(store.files.get(KEY)!)).toBe(GOLDEN)
        expect(store.writes.slice(n).filter(key => key === KEY)).toEqual([])
    })
})
