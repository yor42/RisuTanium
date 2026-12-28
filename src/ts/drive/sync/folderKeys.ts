import type { ConnectionHolder } from '../../connections/connections'
import { exportKeyReader, exportKeySnapshot, wrappedOf, type ExportKeySnapshot } from '../../connections/keyVaultStore.svelte'
import { vaultCarriers } from '../../process/mcp/library/mcpServerRecord'
import type { ContentBody } from '../../storage/store2/format'
import type { FolderKeys, LostKey, UnlockedConfig } from './portable'

/**
 * The unlock step of a phone's upload: every Keystore envelope of the settings becomes its plain key, as a `.rtb` export
 * writes it, so that the sealed folder holds the form a PC would. A key this device can never read goes up empty and is
 * named in `lost`; a key the vault gives no answer for now locks the whole step. No error or log of this step carries a
 * name, a key or the text of the settings.
 */

type Holder = ConnectionHolder & { utilityMcpServers?: unknown }

async function unlock(body: ContentBody): Promise<UnlockedConfig> {
    const copy = structuredClone(body)
    const fields = copy.f
    if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
        return { kind: 'unchanged' }
    }
    const carriers = vaultCarriers(fields as Holder)
    const enveloped = carriers.filter(carrier => wrappedOf(carrier) !== undefined)
    if (enveloped.length === 0) {
        return { kind: 'unchanged' }
    }
    let snapshot: ExportKeySnapshot
    try {
        snapshot = await exportKeySnapshot(carriers)
    } catch {
        // The vault's own error can quote what it was given, so it is not passed on.
        return { kind: 'locked' }
    }
    if (snapshot.unavailableNow.size > 0) {
        return { kind: 'locked' }
    }
    const reader = exportKeyReader(snapshot)
    const lost: LostKey[] = []
    for (const carrier of enveloped) {
        const dead = carrier.key === '' && snapshot.unreadable.has(wrappedOf(carrier) as string)
        carrier.key = reader.keyOf(carrier)
        delete carrier.keyWrapped
        if (dead) {
            lost.push({ id: carrier.id, name: carrier.name })
        }
    }
    if (reader.late().length > 0) {
        return { kind: 'locked' }
    }
    return { kind: 'unlocked', body: copy, lost }
}

export const folderKeys: FolderKeys = { unlock }
