/**
 * `retrySlotKey` over the REAL key store and a mocked native vault: it starts a read of the slot's saved
 * key and never rejects, a transient failure leaves the slot unavailable, a success makes it readable,
 * and a slot with no wrapped key to read makes no vault call. The vault is a fake and every key is
 * synthetic; a mocked vault says nothing about native behaviour.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import type { Connection } from 'src/ts/connections/connections'
import { retrySlotKey, slotKeyTemporarilyUnavailable } from 'src/ts/connections/slotEditor'
import {
    installVaultHost, resetVaultStoreForTest, type VaultHost,
} from 'src/ts/connections/keyVaultStore.svelte'

const vault = vi.hoisted(() => ({
    unwrapKey: undefined as undefined | ((envelope: string) => Promise<unknown>),
}))

vi.mock('src/ts/android/keyVault', () => ({
    unwrapKey: vi.fn((envelope: string) => vault.unwrapKey!(envelope)),
    wrapKey: vi.fn(() => new Promise(() => {})),
    watchdogFired: () => false,
}))

import { unwrapKey } from 'src/ts/android/keyVault'

function install(platform: VaultHost['platform'], conns: Connection[]): void {
    installVaultHost({
        platform,
        findConnection: (id) => conns.find((conn) => conn.id === id),
        listConnections: () => conns,
        requestSaveNow: () => {},
        markBootWrite: () => {},
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => {}, wrapped: () => {}, reentry: () => {} },
        messages: { keyUnavailable: () => 'unavailable' },
    })
}

function wrappedConnection(): Connection {
    return { id: 'conn-1', name: 'o', provider: 'openrouter', key: '', keyWrapped: 'SYNTH-ENVELOPE' }
}

function holder(conns: Connection[]): Database {
    return { connections: conns } as unknown as Database
}

beforeEach(() => {
    resetVaultStoreForTest()
    vi.mocked(unwrapKey).mockClear()
})

afterEach(() => {
    resetVaultStoreForTest()
})

describe('retrySlotKey', () => {
    test('resolves when every attempt fails transiently, after two unwraps, and the slot stays unavailable', async () => {
        vault.unwrapKey = async () => ({ ok: false, code: 'unavailable' })
        const conns = [wrappedConnection()]
        install('vault', conns)
        const db = holder(conns)
        expect(slotKeyTemporarilyUnavailable(db, 'openrouterKey')).toBe(true)

        await expect(retrySlotKey(db, 'openrouterKey')).resolves.toBeUndefined()
        expect(unwrapKey).toHaveBeenCalledTimes(2)
        expect(slotKeyTemporarilyUnavailable(db, 'openrouterKey')).toBe(true)
    })

    test('a successful unwrap makes the slot readable', async () => {
        vault.unwrapKey = async () => ({ ok: true, value: 'SYNTH-KEY-1' })
        const conns = [wrappedConnection()]
        install('vault', conns)
        const db = holder(conns)

        await expect(retrySlotKey(db, 'openrouterKey')).resolves.toBeUndefined()
        expect(unwrapKey).toHaveBeenCalledTimes(1)
        expect(slotKeyTemporarilyUnavailable(db, 'openrouterKey')).toBe(false)
    })

    test('a slot with no connection resolves without a vault call', async () => {
        vault.unwrapKey = async () => ({ ok: true, value: 'SYNTH-KEY-1' })
        install('vault', [])
        await expect(retrySlotKey(holder([]), 'openrouterKey')).resolves.toBeUndefined()
        expect(unwrapKey).not.toHaveBeenCalled()
    })

    test('off the vault platform it resolves without a vault call', async () => {
        vault.unwrapKey = async () => ({ ok: true, value: 'SYNTH-KEY-1' })
        const conns = [wrappedConnection()]
        install('none', conns)
        await expect(retrySlotKey(holder(conns), 'openrouterKey')).resolves.toBeUndefined()
        expect(unwrapKey).not.toHaveBeenCalled()
    })
})
