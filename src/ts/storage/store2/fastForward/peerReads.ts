/**
 * The assistants' app-data reading in the peer's tree against the tree this page acknowledged, compared as soon as the
 * peer's tree is read so an "off" counts while the page still waits to apply it. Read only: nothing is written and no
 * record is taken. A tree this cannot read is left for the pass itself to judge.
 */
import { notePeerReads } from '../../../process/mcp/appdata/appDataPeerReads'
import type { Store2Backend } from '../backend/types'
import { checkUnit } from '../codec/assemble'
import { readObjectField, type PreviousEncoding, type UnitSource } from '../codec'
import { keyOfRef, readUnit, UNIT_TYPE, type ContentBody, type Manifest, type Ref } from '../format'
import type { StoredTree } from '../previousOfTree'
import type { SaveEncoder } from '../saveEncoder'
import { checkManifestKey, readBatch } from '../tree'

/** Compares the peer's config unit (the base's when the unit key is the same) with the acknowledged one. Never throws. */
function compare(old: PreviousEncoding, configRef: Ref, source: UnitSource): void {
    try {
        const baseConfig = old.objects?.config
        if (baseConfig === undefined) {
            return
        }
        let peerList: unknown = baseConfig.utilityAssistants
        if (old.units.get('config')?.key !== keyOfRef(configRef)) {
            const checked = checkUnit(source, configRef, UNIT_TYPE.configRoot)
            if (checked.status !== 'ok') {
                return
            }
            peerList = readObjectField(checked.body as ContentBody, 'f', 'config root').utilityAssistants
        }
        notePeerReads(baseConfig.utilityAssistants, peerList)
    } catch (error) {
        console.error(error)
    }
}

/** The comparison over a peer tree the fast-forward has already read. Never throws. */
export function noteTreeReads(encoder: SaveEncoder, tree: StoredTree): void {
    try {
        compare(encoder.acknowledged(), tree.manifest.fixed.config, tree.source)
    } catch (error) {
        console.error(error)
    }
}

/**
 * The comparison for a peer commit nothing else reads now: the peer's manifest, and the config unit only when its key
 * differs from the base's. Applies only while the base is still `baseKey` with no attempt pending. Never throws.
 */
export async function notePeerCommitReads(backend: Store2Backend, encoder: SaveEncoder, baseKey: string, manifestKey: string): Promise<void> {
    try {
        if (checkManifestKey(manifestKey) !== null) {
            return
        }
        const first = await readBatch(backend, [manifestKey])
        const manifestBytes = first.status === 'read' ? first.units.get(manifestKey) : undefined
        if (manifestBytes === undefined || manifestBytes === null) {
            return
        }
        const parsed = readUnit(manifestBytes, UNIT_TYPE.manifest)
        if (parsed.status !== 'ok' && parsed.status !== 'stale') {
            return
        }
        const configRef = (parsed.value.body as Manifest).fixed.config
        const bytes = new Map<string, Uint8Array>()
        const configKey = keyOfRef(configRef)
        if (encoder.acknowledged().units.get('config')?.key !== configKey) {
            const second = await readBatch(backend, [configKey])
            const configBytes = second.status === 'read' ? second.units.get(configKey) : undefined
            if (configBytes === undefined || configBytes === null) {
                return
            }
            bytes.set(configKey, configBytes)
        }
        if (encoder.manifestKey !== baseKey || encoder.pendingKey !== null) {
            return
        }
        compare(encoder.acknowledged(), configRef, { get: key => bytes.get(key) })
    } catch (error) {
        console.error(error)
    }
}
