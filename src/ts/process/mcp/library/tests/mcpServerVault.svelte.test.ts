import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as typeof import('../../../../stores.svelte')
})

vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

const vault = vi.hoisted(() => ({
    hold: false,
    held: [] as Array<() => void>,
    wraps: [] as string[],
}))

// A fake vault with envelopes in a layout opaque to this code. A pass says nothing about the native Keystore.
vi.mock('src/ts/android/keyVault', () => {
    const answer = <T,>(value: T): Promise<T> => (vault.hold
        ? new Promise<T>((resolve) => { vault.held.push(() => resolve(value)) })
        : Promise.resolve(value))
    return {
        wrapKey: vi.fn((plain: string) => {
            vault.wraps.push(plain)
            return answer({ ok: true as const, value: Buffer.from('ENV:' + Buffer.from(plain).toString('hex')).toString('base64') })
        }),
        unwrapKey: vi.fn((envelope: string) => answer({
            ok: true as const,
            value: Buffer.from(Buffer.from(envelope, 'base64').toString().slice(4), 'hex').toString(),
        })),
        watchdogFired: () => false,
    }
})

import { DBState } from '../../../../stores.svelte'
import {
    installVaultHost, resetVaultStoreForTest, connectionKeyForUi, vaultLeaveFlush, type KeyCarrier,
} from '../../../../connections/keyVaultStore.svelte'
import { writeServerRecord } from '../mcpServerModel.svelte'
import type { McpServerRecord } from '../mcpServerRecord'
import { cloned, SLOT_KEY_CANARY, WRITER_SHAPED, WRITER_SHAPED_ID } from './mcpServerFixtures'

// T28 (with T46w): a typed slot value on `vault` through the model, the vault host and the leave flush. The host lists
// the live slots through test code, not through the production carrier helpers, so the model's own write is what is under test.

const REV_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const REV_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const TYPED = 'SYNTH-TYPED-SLOT-0001'
const TOKEN_ID = `mcp:${WRITER_SHAPED_ID}:token`

const counts = { saves: 0, bootWrites: 0 }

function records(): McpServerRecord[] {
    return DBState.db.utilityMcpServers as unknown as McpServerRecord[]
}

function liveSlots(): KeyCarrier[] {
    return records().flatMap(record => record.secrets ?? [])
}

function tokenSlot(): KeyCarrier {
    const slot = liveSlots().find(item => item.id === TOKEN_ID)
    if (slot === undefined) {
        throw new Error('the token slot is missing')
    }
    return slot
}

async function release(): Promise<void> {
    vault.hold = false
    for (let round = 0; round < 3; round++) {
        for (const fn of vault.held.splice(0)) {
            fn()
        }
        await new Promise<void>(resolve => setTimeout(resolve, 0))
    }
}

beforeEach(() => {
    resetVaultStoreForTest()
    vault.hold = false
    vault.held.length = 0
    vault.wraps.length = 0
    counts.saves = 0
    counts.bootWrites = 0
    DBState.db = { utilityMcpServers: [{ ...cloned(WRITER_SHAPED), rev: REV_A }] } as unknown as Database
    installVaultHost({
        platform: 'vault',
        findConnection: id => liveSlots().find(item => item.id === id),
        listConnections: () => liveSlots(),
        requestSaveNow: () => { counts.saves++ },
        markBootWrite: () => { counts.bootWrites++ },
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => {}, wrapped: () => {}, reentry: () => {} },
        messages: { keyUnavailable: () => 'unavailable' },
    })
})

afterEach(() => {
    resetVaultStoreForTest()
})

describe('T28 a typed slot value on the vault platform', () => {
    // regression reproducer: before S2a the model wrote the plain into the slot at once and never called the vault
    test('the typed value is pending until the verified wrap, then swaps onto the live slot found again by id', async () => {
        vault.hold = true
        const result = writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: TYPED } }, 'user-edit', { newRev: () => REV_B, now: () => 1700000000005 })
        expect(result.ok).toBe(true)
        expect(records()[0].rev).toBe(REV_B)
        expect(vault.wraps).toEqual([TYPED])
        // The committed slot keeps its old value; the typed one is served from the pending entry.
        expect(tokenSlot().key).toBe(SLOT_KEY_CANARY)
        expect(connectionKeyForUi(tokenSlot())).toBe(TYPED)

        // A rename in between commits a new record and new slot objects; the swap must land on the new live slot.
        expect(writeServerRecord(WRITER_SHAPED_ID, { name: 'Renamed' }, 'rename', { now: () => 1700000000009 }).ok).toBe(true)
        const listBefore = DBState.db.utilityMcpServers
        const recordBefore = records()[0]
        const updatedAtBefore = recordBefore.updatedAt
        const liveSlot = tokenSlot()
        expect(liveSlot.name).toBe('Renamed (token)')

        await release()
        await release()

        expect(tokenSlot()).toBe(liveSlot)
        expect(liveSlot.key).toBe('')
        expect(typeof liveSlot.keyWrapped).toBe('string')
        expect(connectionKeyForUi(liveSlot)).toBe(TYPED)
        expect(counts.bootWrites).toBe(1)
        // T46w: the vault swap writes in place; it never mints rev, never stamps the record, never replaces the array or record.
        expect(records()[0].rev).toBe(REV_B)
        expect(records()[0].updatedAt).toBe(updatedAtBefore)
        expect(DBState.db.utilityMcpServers).toBe(listBefore)
        expect(records()[0]).toBe(recordBefore)
    })

    test('the leave flush writes the pending value plain once and asks for one save', async () => {
        vault.hold = true
        expect(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: TYPED } }, 'user-edit', { newRev: () => REV_B }).ok).toBe(true)
        const recordBefore = records()[0]
        const updatedAtBefore = recordBefore.updatedAt

        vaultLeaveFlush()
        vaultLeaveFlush()

        expect(tokenSlot().key).toBe(TYPED)
        expect(counts.saves).toBe(1)
        expect(records()[0]).toBe(recordBefore)
        expect(records()[0].updatedAt).toBe(updatedAtBefore)
        expect(records()[0].rev).toBe(REV_B)

        await release()
        await release()
        expect(tokenSlot().key).toBe('')
        expect(typeof tokenSlot().keyWrapped).toBe('string')
        expect(connectionKeyForUi(tokenSlot())).toBe(TYPED)
    })

    test('a clear drops the pending value and leaves an empty slot with no envelope', async () => {
        vault.hold = true
        expect(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: TYPED } }, 'user-edit', { newRev: () => REV_B }).ok).toBe(true)
        expect(writeServerRecord(WRITER_SHAPED_ID, { secretValues: { token: '' } }, 'user-edit', { newRev: () => REV_B }).ok).toBe(true)
        await release()
        await release()
        expect(tokenSlot().key).toBe('')
        expect(Object.hasOwn(tokenSlot(), 'keyWrapped')).toBe(false)
        expect(connectionKeyForUi(tokenSlot())).toBe('')
    })
})
