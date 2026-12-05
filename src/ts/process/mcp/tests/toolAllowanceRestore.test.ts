/**
 * A restore ends every live allowance and every conversation server grant (#1265 S3, S2b leftover A9). The bump and the
 * seal are synchronous and first, so nothing matches while the clear's write is still in flight, and the conversation
 * server grants are dropped whatever the write's outcome without the function ever rejecting.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop } from '../../request/toolLoop'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

import { allowanceKey, grantAllowance, hasAllowance } from '../toolAllowance.svelte'
import { clearToolGrantsForRestore, resetToolGrantsForTests, toolGrantsOffered } from '../toolGrants'
import { addServerConversationGrant, hasServerConversationGrant, isActiveConversation, noteActiveConversation, resetServerChatGrantsForTests } from '../serverChatGrants.svelte'

const KEY = allowanceKey('ws1', 'workspace-write')

beforeEach(() => {
    h.store = createMemoryByteStore()
    resetToolGrantsForTests()
    resetServerChatGrantsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('clearToolGrantsForRestore', () => {
    test('(M25) the epoch moves synchronously, before the returned promise settles', async () => {
        const loop = newToolLoop(null)
        grantAllowance(loop, KEY)

        const pending = clearToolGrantsForRestore()

        expect(hasAllowance(loop, KEY)).toBe(false)
        expect(toolGrantsOffered()).toBe(false)
        const result = await pending
        expect(result.ok).toBe(true)
    })

    test('(E2) the conversation server grants are dropped synchronously, before the returned promise settles, and the active conversation is kept', async () => {
        noteActiveConversation('utility:c1')
        addServerConversationGrant('utility:c1', 'https://srv.example/mcp')

        const pending = clearToolGrantsForRestore()

        expect(hasServerConversationGrant('utility:c1', 'https://srv.example/mcp')).toBe(false)
        expect(isActiveConversation('utility:c1')).toBe(true)
        await expect(pending).resolves.toMatchObject({ ok: true })
    })

    test('conversation server grants are dropped and the active conversation is kept', async () => {
        noteActiveConversation('utility:c1')
        addServerConversationGrant('utility:c1', 'https://srv.example/mcp')
        expect(hasServerConversationGrant('utility:c1', 'https://srv.example/mcp')).toBe(true)

        await clearToolGrantsForRestore()

        expect(hasServerConversationGrant('utility:c1', 'https://srv.example/mcp')).toBe(false)
        expect(isActiveConversation('utility:c1')).toBe(true)
    })

    test('a write that fails still ends the grants and the function does not reject', async () => {
        noteActiveConversation('utility:c1')
        addServerConversationGrant('utility:c1', 'https://srv.example/mcp')
        h.store = { ...createMemoryByteStore(), write: async () => { throw new Error('disk full') } } as unknown as ByteStore
        const loop = newToolLoop(null)
        grantAllowance(loop, KEY)

        const result = await clearToolGrantsForRestore()

        expect(result.ok).toBe(false)
        expect(hasServerConversationGrant('utility:c1', 'https://srv.example/mcp')).toBe(false)
        expect(hasAllowance(loop, KEY)).toBe(false)
        expect(toolGrantsOffered()).toBe(true)
    })
})
