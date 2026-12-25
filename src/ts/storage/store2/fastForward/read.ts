import type { Store2Backend } from '../backend/types'
import { checkUnit, type UnitCheck } from '../codec/assemble'
import { IDENTITY_CONVERSATION, IDENTITY_CONVERSATION_CHUNK, IDENTITY_CONVERSATION_KEPT } from '../codec/conversations'
import type { UnitSource } from '../codec'
import { classifyCommitRead } from '../commitKey'
import { keyOfRef, readUnit, UNIT_TYPE, type ConversationPage, type Manifest, type Ref, type UnitType, type WorkspaceRecord } from '../format'
import type { PreviousEncoding } from '../codec'
import { IDENTITY_WORKSPACE, IDENTITY_WORKSPACE_FILE, type StoredTree } from '../previousOfTree'
import { checkManifestKey, readBatch } from '../tree'

/**
 * The read half of the fast-forward: the peer's manifest and only the units whose Ref differs from the acknowledged
 * encoding's (the fixed units a decision needs and the shards). Entity units are never read: a character the peer
 * changed is installed as the stub its entry stands for. The read is checked by the codec's own unit check, so a damaged
 * or newer unit is told from a failing store.
 */

export type PeerTreeRead =
    | { status: 'ok', tree: StoredTree }
    /** A unit is in a newer format, or damaged or missing: this page does not take the tree; today's prompts apply. */
    | { status: 'park', reason: 'too-new' | 'structure', detail: string }
    /** The backend failed: nothing is known; the pass retries. */
    | { status: 'retry', detail: string }
    /** The commit key no longer names the tree that was read. */
    | { status: 'moved' }

interface Wanted {
    identity: string
    ref: Ref
    type: UnitType
}

/** The fixed units and shards of `manifest` under the identities the acknowledged encoding holds them by. */
export function wantedOf(manifest: Manifest): Wanted[] {
    const fixed = manifest.fixed
    const wanted: Wanted[] = [
        { identity: 'order', ref: fixed.order, type: UNIT_TYPE.order },
        { identity: 'config', ref: fixed.config, type: UNIT_TYPE.configRoot },
        { identity: 'al:config', ref: fixed.configAl, type: UNIT_TYPE.assetList },
        { identity: 'il:config', ref: fixed.il, type: UNIT_TYPE.inlayList },
        { identity: 'statics', ref: fixed.statics, type: UNIT_TYPE.statics },
        { identity: 'loadouts', ref: fixed.loadouts, type: UNIT_TYPE.loadouts },
    ]
    if (fixed.chatDrafts !== undefined) {
        wanted.push({ identity: 'chatDrafts', ref: fixed.chatDrafts, type: UNIT_TYPE.chatDrafts })
    }
    fixed.presets.forEach((ref, index) => wanted.push({ identity: `preset:${index}`, ref, type: UNIT_TYPE.preset }))
    manifest.shards.forEach((ref, index) => wanted.push({ identity: `shard:${index}`, ref, type: UNIT_TYPE.shard }))
    return wanted
}

/** A unit of an entity the fast-forward needs the bytes of: its Ref and the type its frame must have. */
export interface EntityUnit {
    ref: Ref
    type: UnitType
}

export type EntityRead =
    | { status: 'ok', tree: StoredTree }
    | { status: 'park', reason: 'too-new' | 'structure', detail: string }
    | { status: 'retry', detail: string }

/**
 * Phase 3 of the read: the units of the characters the peer changed that a decision needs, fetched after the first
 * decision named them. The result is a tree whose source also holds those bytes; `tree` itself is never changed. Each
 * unit passes the codec's own check, so a damaged or newer unit parks and a failing store retries.
 */
export async function readEntityUnits(backend: Store2Backend, tree: StoredTree, units: readonly EntityUnit[]): Promise<EntityRead> {
    const pending = [...new Set(units.map(unit => keyOfRef(unit.ref)))].filter(key => tree.source.get(key) === undefined)
    const fetched = new Map<string, Uint8Array>()
    if (pending.length > 0) {
        const read = await readBatch(backend, pending)
        if (read.status === 'unreadable') {
            return { status: 'retry', detail: read.cause.message }
        }
        if (read.status === 'not-binary') {
            return { status: 'park', reason: 'structure', detail: `${read.key} is not binary.` }
        }
        for (const [key, value] of read.units) {
            if (value !== null) {
                fetched.set(key, value)
            }
        }
    }
    const source: UnitSource = { get: key => fetched.get(key) ?? tree.source.get(key) }
    for (const unit of units) {
        const checked = checkUnit(source, unit.ref, unit.type)
        switch (checked.status) {
            case 'ok':
            case 'newer-list':
                break
            case 'too-new':
                return { status: 'park', reason: 'too-new', detail: checked.reason }
            case 'missing':
                return { status: 'park', reason: 'structure', detail: `${keyOfRef(unit.ref)} is missing.` }
            case 'damaged':
                return { status: 'park', reason: 'structure', detail: `${keyOfRef(unit.ref)}: ${checked.reason}` }
        }
    }
    return { status: 'ok', tree: { ...tree, source } }
}

/** Whether two Ref lists name the same unit keys in the same order. */
function sameKeyList(a: readonly Ref[], b: readonly Ref[]): boolean {
    return a.length === b.length && a.every((ref, index) => keyOfRef(ref) === keyOfRef(b[index]))
}

/** The park a failed check of one unit is, or null when the unit is readable. */
function parkOfCheck(checked: UnitCheck, ref: Ref): PeerTreeRead | null {
    switch (checked.status) {
        case 'ok':
        case 'newer-list':
            return null
        case 'too-new':
            return { status: 'park', reason: 'too-new', detail: checked.reason }
        case 'missing':
            return { status: 'park', reason: 'structure', detail: `${keyOfRef(ref)} is missing.` }
        case 'damaged':
            return { status: 'park', reason: 'structure', detail: `${keyOfRef(ref)}: ${checked.reason}` }
    }
}

/**
 * The saved Utility conversations of the peer's tree, read only when its page list differs from the acknowledged
 * encoding's: every page, then the record and the chunks of each conversation (its first holder, a repeated id is
 * not read) except a unit the old encoding holds under the same identity or names as a kept unit by its own key, and a
 * unit this page's own placeholders name (`heldKeys`): those are carried by reference and never read here, so a record the
 * store no longer yields cannot park a change to another conversation. Every unit read passes the codec's own check.
 * Null when all is read and checked; otherwise the result to return.
 */
async function loadConversationUnits(
    manifest: Manifest,
    old: PreviousEncoding,
    load: (keys: readonly string[]) => Promise<PeerTreeRead | null>,
    source: UnitSource,
    heldKeys: ReadonlySet<string>,
): Promise<PeerTreeRead | null> {
    const pageRefs = manifest.fixed.utilityConversations ?? []
    if (sameKeyList(pageRefs, old.objects?.manifest.fixed.utilityConversations ?? [])) {
        return null
    }
    const pagesRead = await load(pageRefs.map(keyOfRef))
    if (pagesRead !== null) {
        return pagesRead
    }
    const wanted: { ref: Ref, type: UnitType }[] = []
    const seen = new Set<string>()
    for (const pageRef of pageRefs) {
        const checked = checkUnit(source, pageRef, UNIT_TYPE.utilityConversationPage)
        const refused = parkOfCheck(checked, pageRef)
        if (refused !== null) {
            return refused
        }
        if (checked.status !== 'ok') {
            continue
        }
        for (const entry of (checked.body as ConversationPage).conversations) {
            if (seen.has(entry.id)) {
                continue
            }
            seen.add(entry.id)
            const named: { identity: string, ref: Ref, type: UnitType }[] = [
                { identity: `${IDENTITY_CONVERSATION}${entry.id}`, ref: entry.record, type: UNIT_TYPE.utilityConversationRecord },
                ...entry.chunks.map((ref, index) => ({ identity: `${IDENTITY_CONVERSATION_CHUNK}${entry.id}:${index}`, ref, type: UNIT_TYPE.utilityTurnChunk })),
            ]
            for (const unit of named) {
                const key = keyOfRef(unit.ref)
                if (old.units.get(unit.identity)?.key !== key && !old.units.has(`${IDENTITY_CONVERSATION_KEPT}${key}`) && !heldKeys.has(key)) {
                    wanted.push({ ref: unit.ref, type: unit.type })
                }
            }
        }
    }
    const unitsRead = await load(wanted.map(unit => keyOfRef(unit.ref)))
    if (unitsRead !== null) {
        return unitsRead
    }
    for (const unit of wanted) {
        const refused = parkOfCheck(checkUnit(source, unit.ref, unit.type), unit.ref)
        if (refused !== null) {
            return refused
        }
    }
    return null
}

/**
 * The workspace records the acknowledged encoding holds, record key to workspace id. A peer record under one of these
 * keys is unchanged: the read does not fetch it or its files, the advance keeps its units and the prepare keeps this
 * page's object.
 */
export function heldWorkspaceRecords(old: PreviousEncoding): Map<string, string> {
    const out = new Map<string, string>()
    for (const [identity, unit] of old.units) {
        if (identity.startsWith(IDENTITY_WORKSPACE)) {
            out.set(unit.key, identity.slice(IDENTITY_WORKSPACE.length))
        }
    }
    return out
}

/**
 * The workspaces of the peer's tree, read only when its record list differs from the acknowledged encoding's: every
 * changed or new record, then each of its files that the old encoding does not hold under the same identity and key.
 * Every unit read passes the codec's own check. Null when all is read and checked; otherwise the result to return.
 */
async function loadWorkspaceUnits(
    manifest: Manifest,
    old: PreviousEncoding,
    load: (keys: readonly string[]) => Promise<PeerTreeRead | null>,
    source: UnitSource,
): Promise<PeerTreeRead | null> {
    const refs = manifest.fixed.workspaces ?? []
    if (sameKeyList(refs, old.objects?.manifest.fixed.workspaces ?? [])) {
        return null
    }
    const held = heldWorkspaceRecords(old)
    const changed = refs.filter(ref => !held.has(keyOfRef(ref)))
    const recordsRead = await load(changed.map(keyOfRef))
    if (recordsRead !== null) {
        return recordsRead
    }
    const wanted: Ref[] = []
    for (const ref of changed) {
        const checked = checkUnit(source, ref, UNIT_TYPE.workspace)
        const refused = parkOfCheck(checked, ref)
        if (refused !== null) {
            return refused
        }
        if (checked.status !== 'ok') {
            continue
        }
        const record = checked.body as WorkspaceRecord
        for (const file of record.files) {
            if (old.units.get(`${IDENTITY_WORKSPACE_FILE}${record.ws.id}:${file.id}`)?.key !== keyOfRef(file.ref)) {
                wanted.push(file.ref)
            }
        }
    }
    const filesRead = await load(wanted.map(keyOfRef))
    if (filesRead !== null) {
        return filesRead
    }
    for (const ref of wanted) {
        const refused = parkOfCheck(checkUnit(source, ref, UNIT_TYPE.workspaceFile), ref)
        if (refused !== null) {
            return refused
        }
    }
    return null
}

/**
 * Reads the tree `manifestKey` names, against `old`, the acknowledged encoding. After the units are read the commit key
 * is read once more: a `current` that is no longer `manifestKey` is `moved` (a later peer commit), never damage.
 * `heldKeys` are the unit keys this page's placeholders name; the conversation read leaves them out.
 */
export async function readPeerTree(backend: Store2Backend, manifestKey: string, old: PreviousEncoding, heldKeys: ReadonlySet<string> = new Set<string>()): Promise<PeerTreeRead> {
    const refused = checkManifestKey(manifestKey)
    if (refused !== null) {
        return { status: 'park', reason: 'structure', detail: `${manifestKey} is not a manifest key.` }
    }
    const bytes = new Map<string, Uint8Array>()
    const source: UnitSource = { get: key => bytes.get(key) }
    const load = async (keys: readonly string[]): Promise<PeerTreeRead | null> => {
        const pending = [...new Set(keys)].filter(key => !bytes.has(key))
        if (pending.length === 0) {
            return null
        }
        let batch = pending
        while (batch.length > 0) {
            const read = await readBatch(backend, batch)
            if (read.status === 'unreadable') {
                return { status: 'retry', detail: read.cause.message }
            }
            if (read.status === 'not-binary') {
                return { status: 'park', reason: 'structure', detail: `${read.key} is not binary.` }
            }
            for (const [key, value] of read.units) {
                if (value !== null) {
                    bytes.set(key, value)
                }
            }
            break
        }
        return null
    }

    const first = await load([manifestKey])
    if (first !== null) {
        return first
    }
    const manifestBytes = bytes.get(manifestKey)
    if (manifestBytes === undefined) {
        return { status: 'park', reason: 'structure', detail: `${manifestKey} is missing.` }
    }
    const parsed = readUnit(manifestBytes, UNIT_TYPE.manifest)
    if (parsed.status === 'too-new' || parsed.status === 'unreadable') {
        return { status: 'park', reason: 'too-new', detail: parsed.reason }
    }
    if (parsed.status !== 'ok' && parsed.status !== 'stale') {
        return { status: 'park', reason: 'structure', detail: parsed.reason }
    }
    const manifest = parsed.value.body as Manifest
    const changed = wantedOf(manifest).filter((item) => {
        const held = old.units.get(item.identity)
        return held === undefined || held.key !== keyOfRef(item.ref)
    })
    const second = await load(changed.map(item => keyOfRef(item.ref)))
    if (second !== null) {
        return second
    }
    for (const item of changed) {
        const checked = checkUnit(source, item.ref, item.type)
        switch (checked.status) {
            case 'ok':
                break
            case 'too-new':
                return { status: 'park', reason: 'too-new', detail: checked.reason }
            case 'newer-list':
                break
            case 'missing':
                return { status: 'park', reason: 'structure', detail: `${keyOfRef(item.ref)} is missing.` }
            case 'damaged':
                return { status: 'park', reason: 'structure', detail: `${keyOfRef(item.ref)}: ${checked.reason}` }
        }
    }
    const conversations = await loadConversationUnits(manifest, old, load, source, heldKeys)
    if (conversations !== null) {
        return conversations
    }
    const workspaces = await loadWorkspaceUnits(manifest, old, load, source)
    if (workspaces !== null) {
        return workspaces
    }
    let commit
    try {
        commit = classifyCommitRead(await backend.readCommit())
    } catch (error) {
        return { status: 'retry', detail: error instanceof Error ? error.message : String(error) }
    }
    if (commit.status !== 'parsed' || commit.value.current?.key !== manifestKey) {
        return { status: 'moved' }
    }
    return { status: 'ok', tree: { manifestKey, manifest, source } }
}
