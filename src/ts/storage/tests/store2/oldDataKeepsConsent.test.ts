// @vitest-environment node
/**
 * Compatibility guard (passes before and after the `.bin` consent clear): the device-local consent files under `consent/` are
 * no old data. The old-data plan observes, lists and plans only the old profile's own files, and the allowlist it deletes
 * through does not name a consent key, so a boot import that cleared those keys can never have them swept as old data.
 */
import { describe, expect, test } from 'vitest'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { observeOldData, planOldDataDeletion, planOldDataSnapshot, type UnitIdOf } from 'src/ts/storage/store2/oldData/plan'
import { isOldDataKey } from 'src/ts/storage/store2/format'

const MAIN = 'database/database.bin'
const CONSENT_KEYS = [
    'consent/workspace-tool-grants.json',
    'consent/mcp-stdio-approvals.json',
    'consent/folder-bindings.json',
    'consent/script-approvals.json',
    'consent/folder-undo/ws1.json',
]
const plainUnitId: UnitIdOf = key => {
    const name = key.slice('coldstorage/'.length)
    return key.startsWith('coldstorage/') && !name.includes('/') ? name : null
}

function storeWithConsent() {
    const store = createMemoryByteStore()
    store.files.set(MAIN, new Uint8Array([1]))
    store.files.set('blocks/head', new Uint8Array([1]))
    store.files.set('coldstorage/00000000-0000-4000-8000-0000000000a1', new Uint8Array([1]))
    for (const key of CONSENT_KEYS) {
        store.files.set(key, new Uint8Array([2]))
    }
    return store
}

describe('the old-data plan never lists a consent key', () => {
    test('T-OB2 old_data_plan_never_lists_consent_keys: observation, plan and allowlist', async () => {
        const store = storeWithConsent()
        const source = { store, listBackupTimes: async () => [] as number[], unitIdOf: plainUnitId }

        const seen = await observeOldData(source)
        const plan = planOldDataDeletion(seen, null, plainUnitId)
        const snapshot = await planOldDataSnapshot(source, null)

        const listed = JSON.stringify(seen.listing)
        expect(listed).not.toContain('consent/')
        expect(plan).not.toBeNull()
        expect(plan?.keys.filter((key) => key.startsWith('consent/'))).toEqual([])
        expect(snapshot?.keys.filter((key) => key.startsWith('consent/'))).toEqual([])
        expect(CONSENT_KEYS.filter((key) => isOldDataKey(key))).toEqual([])
        expect(plan?.keys.length).toBeGreaterThan(0)
        expect(store.deletes).toEqual([])
    })
})