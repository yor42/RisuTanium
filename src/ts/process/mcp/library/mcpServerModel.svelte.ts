import { v4 } from 'uuid'
import { setConnectionKey } from '../../../connections/keyAccess'
import { storedConnections } from '../../../connections/connections'
import { isReferenceOnlyKey } from '../../../connections/keyVaultStore.svelte'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { isSecretRef } from '../../../secretRefPattern'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { classifyConfig, isPlainObject } from '../../utility/workspace/workspacePolicy'
import { readMcpRef } from '../../utility/workspace/workspaceConfig'
import { invalidateServerClients } from '../runServerClients'
import { defHash } from './mcpServerHash'
import {
    isValidServerName, readServerList, readServerRecord, SERVER_LIMITS, validateServerDefinition, admitServerUrl, vaultCarriers,
    type McpServerRecord, type ServerDefinitionRefusal, type ServerListEntry, type Slot, type SlotUse,
} from './mcpServerRecord'
import { FILESYSTEM_STARTER_VERSION, MCP_STARTERS } from './mcpStarters'

/**
 * The only writer of `Database.utilityMcpServers`. Every writer runs its checks and its write in one synchronous step with
 * no await (after any confirm). A record this build cannot read, and an id more than one entry holds, is never rewritten:
 * every writer but `removeServerRecord` refuses it, and a non-array container is never replaced. A new record is the stored
 * object spread first, so a later build's additive keys survive every write. `rev` changes only on a user edit that changes
 * the definition or enters or clears a secret value, so a workspace's enable can tell a changed server from a renamed one.
 */

export type ModelRefusal =
    | 'restoring' | 'read-only' | 'list-unreadable' | 'not-found' | 'unreadable-entry' | 'too-many' | 'unpinned'
    | 'unknown-slot' | 'invalid' | 'changed' | 'declined' | 'reference-only' | 'oauth'

export type ModelRefusalReason = ModelRefusal | ServerDefinitionRefusal

export type ModelResult = { ok: true, record: McpServerRecord } | { ok: false, reason: ModelRefusalReason }

/** The injectable sources of a new id, a new `rev` and the time. */
export interface ModelSeams {
    newId?: () => string
    newRev?: () => string
    now?: () => number
}

/** A user-typed slot: its key and the display name are derived, the value is entered through `secretValues`. */
export interface SlotInput {
    slot: string
    use: SlotUse
    header?: string
}

export interface NewServerInput {
    kind: 'http' | 'stdio'
    name: string
    url?: string
    command?: string
    args?: string[]
    env?: [string, string][]
    slots?: SlotInput[]
    /** Slot name to the typed value. */
    secretValues?: Record<string, string>
}

export interface UserEdit {
    name?: string
    url?: string
    command?: string
    args?: string[]
    env?: [string, string][]
    slots?: SlotInput[]
    secretValues?: Record<string, string>
}

export interface KeyMaterialChange {
    carrierId: string
    key: string
    keyWrapped?: string
}

export type OAuthBinding = NonNullable<McpServerRecord['oauth']>

/** The two OAuth secret values an `oauth-write` stores after the commit; `''` clears. */
export interface OAuthValues {
    refresh: string
    clientSecret: string
}

export type OAuthSlotUse = 'oauth-refresh' | 'oauth-client-secret'

export interface ChangeByReason {
    'user-edit': UserEdit
    'rename': { name: string }
    'oauth-write': { oauth: OAuthBinding, values: OAuthValues }
    'sign-out': Record<string, never>
    'wrap-swap': KeyMaterialChange
    'restore-apply': KeyMaterialChange
    'boot-wrap': KeyMaterialChange
}

export type WriteReason = keyof ChangeByReason

export interface ReferencingWorkspace {
    id: string
    name: string
}

export type RemoveResult = { ok: true } | { ok: false, reason: ModelRefusal }

function refuse(reason: ModelRefusalReason): { ok: false, reason: ModelRefusalReason } {
    return { ok: false, reason }
}

function guardRefusal(): ModelRefusal | null {
    if (restoreInProgress()) {
        return 'restoring'
    }
    if (getPageStorageMode().kind === 'read-only') {
        return 'read-only'
    }
    return null
}

function defaultRev(): string {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function isOauthUse(use: SlotUse): boolean {
    return use === 'oauth-refresh' || use === 'oauth-client-secret'
}

function slotLabel(serverName: string, slot: string): string {
    return `${serverName} (${slot})`
}

/** The live list as entries, or a refusal when the container is not an array. */
function liveEntries(): { ok: true, entries: ServerListEntry[] } | { ok: false, reason: ModelRefusalReason } {
    const list = readServerList(DBState.db.utilityMcpServers)
    return list.ok ? list : refuse('list-unreadable')
}

function findLiveRecord(id: string): McpServerRecord | undefined {
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return undefined
    }
    const found = list.entries.find(item => isPlainObject(item.raw) && item.raw.id === id)
    return found !== undefined && found.read.ok ? found.read.record : undefined
}

/**
 * The only place a typed secret value reaches a slot, and only after the commit. The live slot is found again by its
 * carrier id through `vaultCarriers`, the union the vault host lists, so the value goes through the vault rules (pending
 * until the wrap is verified on `vault`) on the object the saved database holds, never on another record's slot, and an
 * unreadable or shared record is never reached. `''` clears.
 */
function applySlotValues(recordId: string, values: Record<string, string> | undefined): void {
    for (const [name, value] of Object.entries(values ?? {})) {
        const carrierId = `mcp:${recordId}:${name}`
        const slot = vaultCarriers(DBState.db).find(carrier => carrier.id === carrierId)
        if (slot !== undefined) {
            void setConnectionKey(slot, value)
        }
    }
}

const OAUTH_CLIENT_ID_MAX = 1024

/**
 * Whether `binding` may be stored on a record whose server URL is `serverUrl`: it names that very URL, its token address
 * has no userinfo or fragment and is `https:` (or `http:` on the server's own origin when the server is `http:`), the
 * client id is 1..1024 characters and the time is finite.
 */
function bindingAdmissible(binding: OAuthBinding, serverUrl: string): boolean {
    if (binding.url !== serverUrl || typeof binding.clientId !== 'string' || typeof binding.tokenUrl !== 'string') {
        return false
    }
    if (binding.clientId.length < 1 || binding.clientId.length > OAUTH_CLIENT_ID_MAX || !Number.isFinite(binding.at)) {
        return false
    }
    if (binding.tokenUrl.length > SERVER_LIMITS.url || binding.tokenUrl.includes('#')) {
        return false
    }
    let token: URL
    let server: URL
    try {
        token = new URL(binding.tokenUrl)
        server = new URL(serverUrl)
    } catch {
        return false
    }
    if (token.username !== '' || token.password !== '') {
        return false
    }
    if (token.protocol === 'https:') {
        return true
    }
    return token.protocol === 'http:' && server.protocol === 'http:' && token.origin === server.origin
}

function sameBinding(a: OAuthBinding, b: OAuthBinding): boolean {
    return a.url === b.url && a.clientId === b.clientId && a.tokenUrl === b.tokenUrl && a.at === b.at
}

/** A stored connection holding the carrier id would take the value instead of the slot: the parity check of `valueRefusal`. */
function connectionHoldsId(carrierId: string): boolean {
    return storedConnections(DBState.db).some(connection => connection.id === carrierId)
}

function oauthCarrierId(recordId: string, use: OAuthSlotUse): string {
    return `mcp:${recordId}:${use}`
}

function builtSlots(recordId: string, serverName: string, inputs: readonly SlotInput[], kept: readonly Slot[], relabel: boolean): Slot[] {
    return inputs.map((input): Slot => {
        const stored = kept.find(slot => slot.slot === input.slot)
        const slot: Slot = stored === undefined
            ? { id: `mcp:${recordId}:${input.slot}`, name: slotLabel(serverName, input.slot), key: '', slot: input.slot, use: input.use }
            : { ...stored, use: input.use, name: relabel ? slotLabel(serverName, input.slot) : stored.name }
        if (input.use === 'header' && input.header !== undefined) {
            slot.header = input.header
        } else {
            delete slot.header
        }
        return slot
    })
}

function valueRefusal(values: Record<string, string> | undefined, slots: readonly Slot[]): ModelRefusalReason | null {
    for (const [name, value] of Object.entries(values ?? {})) {
        const slot = slots.find(candidate => candidate.slot === name)
        if (slot === undefined || isOauthUse(slot.use)) {
            return 'unknown-slot'
        }
        if (typeof value !== 'string' || value.length > SERVER_LIMITS.slotValue) {
            return 'slot-value'
        }
        if (value !== '' && isReferenceOnlyKey(value, isSecretRef)) {
            return 'reference-only'
        }
        // Covers a clear too: a clear would drop the pending typed key of the connection that holds the id.
        if (storedConnections(DBState.db).some(connection => connection.id === slot.id)) {
            return 'invalid'
        }
    }
    return null
}

function commitNew(record: McpServerRecord, values: Record<string, string> | undefined): ModelResult {
    const live = liveEntries()
    if (live.ok === false) {
        return live
    }
    if (live.entries.length >= SERVER_LIMITS.records) {
        return refuse('too-many')
    }
    if (live.entries.some(item => isPlainObject(item.raw) && item.raw.id === record.id)) {
        return refuse('invalid')
    }
    if (readServerRecord(record).ok === false) {
        return refuse('invalid')
    }
    DBState.db.utilityMcpServers = [...live.entries.map(item => item.raw as McpServerRecord), record]
    applySlotValues(record.id, values)
    const stored = findLiveRecord(record.id)
    return stored === undefined ? refuse('invalid') : { ok: true, record: stored }
}

function newRecord(input: NewServerInput, starter: string | undefined, seams: ModelSeams): ModelResult {
    const id = (seams.newId ?? v4)()
    const now = (seams.now ?? Date.now)()
    const slots = builtSlots(id, input.name, input.slots ?? [], [], false)
    const draft = input.kind === 'http'
        ? { kind: input.kind, name: input.name, http: { url: input.url ?? '' }, secrets: slots }
        : { kind: input.kind, name: input.name, stdio: { command: input.command ?? '', args: input.args ?? [], env: input.env ?? [] }, secrets: slots }
    if (input.kind === 'http' ? input.command !== undefined || input.args !== undefined || input.env !== undefined : input.url !== undefined) {
        return refuse('other-kind')
    }
    const invalid = validateServerDefinition(draft)
    if (invalid.ok === false) {
        return refuse(invalid.reason)
    }
    const values = valueRefusal(input.secretValues, slots)
    if (values !== null) {
        return refuse(values)
    }
    const record: McpServerRecord = {
        v: 1, id, kind: input.kind, name: input.name, rev: (seams.newRev ?? defaultRev)(), createdAt: now, updatedAt: now,
    }
    if (input.kind === 'http') {
        const admitted = admitServerUrl(input.url ?? '', true, true)
        record.http = { url: admitted.ok ? admitted.url : (input.url ?? '') }
    } else {
        record.stdio = { command: input.command ?? '', args: [...(input.args ?? [])], env: (input.env ?? []).map(([name, value]): [string, string] => [name, value]) }
    }
    if (slots.length > 0) {
        record.secrets = slots
    }
    if (starter !== undefined) {
        record.starter = starter
    }
    const early = guardRefusal()
    if (early !== null) {
        return refuse(early)
    }
    return commitNew(record, input.secretValues)
}

/** Appends a new record. The unreadable neighbours stay in place as the same objects. */
export function addServerRecord(input: NewServerInput, seams: ModelSeams = {}): ModelResult {
    const early = guardRefusal()
    if (early !== null) {
        return refuse(early)
    }
    if (liveEntries().ok === false) {
        return refuse('list-unreadable')
    }
    return newRecord(input, undefined, seams)
}

export interface StarterOptions extends ModelSeams {
    /** The folder argument of the filesystem starter. */
    folder?: string
}

/** Copies a built-in starter into an ordinary record with a fresh `rev`. The filesystem starter needs its pinned version. */
export function copyStarter(starterId: string, options: StarterOptions = {}): ModelResult {
    const early = guardRefusal()
    if (early !== null) {
        return refuse(early)
    }
    if (liveEntries().ok === false) {
        return refuse('list-unreadable')
    }
    const starter = MCP_STARTERS.find(candidate => candidate.id === starterId)
    if (starter === undefined) {
        return refuse('not-found')
    }
    if (starter.kind === 'http' && starter.http !== undefined) {
        return newRecord({ kind: 'http', name: starter.name, url: starter.http.url }, starter.id, options)
    }
    if (starter.stdio === undefined) {
        return refuse('not-found')
    }
    if (starter.id === 'filesystem' && FILESYSTEM_STARTER_VERSION === null) {
        return refuse('unpinned')
    }
    const args = [...starter.stdio.args]
    if (starter.id === 'filesystem') {
        args[args.length - 1] = `${args[args.length - 1]}@${FILESYSTEM_STARTER_VERSION}`
        args.push(options.folder ?? '')
    }
    return newRecord({ kind: 'stdio', name: starter.name, command: starter.stdio.command, args, env: [...starter.stdio.env] }, starter.id, options)
}

function sameDefinition(a: McpServerRecord, b: McpServerRecord): boolean {
    return defHash(a) === defHash(b)
}

/**
 * Writes one change onto an existing record. `reason` selects what may change and whether `rev` moves. The result is
 * `{...storedRaw, ...changedFields, rev, updatedAt}`, and the typed secret values are written after the commit through the
 * vault on the live committed slots. A result the reader cannot read is never committed. A `user-edit` re-validates the whole merged
 * definition, so a change of the name alone belongs to `rename`, which never re-validates the stored definition.
 */
export function writeServerRecord<R extends WriteReason>(id: string, change: ChangeByReason[R], reason: R, seams: ModelSeams = {}): ModelResult {
    const early = guardRefusal()
    if (early !== null) {
        return refuse(early)
    }
    const live = liveEntries()
    if (live.ok === false) {
        return live
    }
    const entry = live.entries.find(item => isPlainObject(item.raw) && item.raw.id === id)
    if (entry === undefined) {
        return refuse('not-found')
    }
    if (entry.read.ok === false || entry.shared) {
        return refuse('unreadable-entry')
    }
    const stored = entry.read.record
    const now = (seams.now ?? Date.now)()
    const changed: Record<string, unknown> = {}
    let rev = stored.rev
    let values: Record<string, string> | undefined
    let dropOauth = false
    let removedOauthSlots: Slot[] = []

    if (reason === 'user-edit') {
        const edit = change as UserEdit
        if (stored.kind === 'http' ? edit.command !== undefined || edit.args !== undefined || edit.env !== undefined : edit.url !== undefined) {
            return refuse('other-kind')
        }
        const name = edit.name ?? stored.name
        const nameChanged = name !== stored.name
        const storedSlots = stored.secrets ?? []
        const oauthSlots = storedSlots.filter(slot => isOauthUse(slot.use))
        let userSlots = storedSlots.filter(slot => !isOauthUse(slot.use)).map((slot): Slot => ({ ...slot, name: nameChanged ? slotLabel(name, slot.slot) : slot.name }))
        if (edit.slots !== undefined) {
            userSlots = builtSlots(id, name, edit.slots, storedSlots.filter(slot => !isOauthUse(slot.use)), nameChanged)
        }
        let http = stored.http
        let stdio = stored.stdio
        if (stored.kind === 'http' && edit.url !== undefined) {
            const admitted = admitServerUrl(edit.url, true, true)
            http = { url: admitted.ok ? admitted.url : edit.url }
            changed.http = http
            dropOauth = http.url !== stored.http?.url
        }
        if (stored.kind === 'stdio' && (edit.command !== undefined || edit.args !== undefined || edit.env !== undefined) && stored.stdio !== undefined) {
            stdio = {
                command: edit.command ?? stored.stdio.command,
                args: [...(edit.args ?? stored.stdio.args)],
                env: (edit.env ?? stored.stdio.env).map(([key, value]): [string, string] => [key, value]),
            }
            changed.stdio = stdio
        }
        const invalid = validateServerDefinition(stored.kind === 'http'
            ? { kind: stored.kind, name, http, secrets: userSlots }
            : { kind: stored.kind, name, stdio, secrets: userSlots })
        if (invalid.ok === false) {
            return refuse(invalid.reason)
        }
        const refusedValue = valueRefusal(edit.secretValues, userSlots)
        if (refusedValue !== null) {
            return refuse(refusedValue)
        }
        values = edit.secretValues
        const typedValues = Object.keys(values ?? {}).length > 0
        const keptOauth = dropOauth ? [] : oauthSlots
        const allSlots = [...userSlots, ...keptOauth]
        const candidate: McpServerRecord = { ...stored, http, stdio, secrets: allSlots }
        if (stored.kind === 'http') {
            delete candidate.stdio
        } else {
            delete candidate.http
        }
        if (nameChanged) {
            changed.name = name
        }
        if (edit.slots !== undefined || typedValues || nameChanged || (dropOauth && oauthSlots.length > 0)) {
            if (stored.secrets !== undefined || allSlots.length > 0) {
                changed.secrets = allSlots
            }
        }
        if (!sameDefinition(candidate, stored) || typedValues) {
            rev = (seams.newRev ?? defaultRev)()
        }
    } else if (reason === 'rename') {
        const name = (change as ChangeByReason['rename']).name
        if (!isValidServerName(name)) {
            return refuse('name')
        }
        changed.name = name
        if (stored.secrets !== undefined) {
            changed.secrets = stored.secrets.map((slot): Slot => ({ ...slot, name: slotLabel(name, slot.slot) }))
        }
    } else if (reason === 'oauth-write') {
        if (stored.kind !== 'http') {
            return refuse('other-kind')
        }
        const write = change as ChangeByReason['oauth-write']
        const oauth = write.oauth
        if (stored.http === undefined || !bindingAdmissible(oauth, stored.http.url)) {
            return refuse('oauth')
        }
        const refresh = write.values.refresh
        const clientSecret = write.values.clientSecret
        if (typeof refresh !== 'string' || typeof clientSecret !== 'string' || refresh.length > SERVER_LIMITS.slotValue || clientSecret.length > SERVER_LIMITS.slotValue) {
            return refuse('slot-value')
        }
        if (connectionHoldsId(oauthCarrierId(id, 'oauth-refresh')) || connectionHoldsId(oauthCarrierId(id, 'oauth-client-secret'))) {
            return refuse('invalid')
        }
        changed.oauth = { url: oauth.url, clientId: oauth.clientId, tokenUrl: oauth.tokenUrl, at: oauth.at }
        const appSlots: OAuthSlotUse[] = ['oauth-refresh', 'oauth-client-secret']
        changed.secrets = [
            ...(stored.secrets ?? []).filter(slot => !isOauthUse(slot.use)).map((slot): Slot => ({ ...slot })),
            ...appSlots.map((use): Slot => ({ id: oauthCarrierId(id, use), name: slotLabel(stored.name, use), key: '', slot: use, use })),
        ]
        values = { 'oauth-refresh': refresh, 'oauth-client-secret': clientSecret }
    } else if (reason === 'sign-out') {
        dropOauth = true
        removedOauthSlots = (stored.secrets ?? []).filter(slot => isOauthUse(slot.use))
        if (stored.secrets !== undefined) {
            changed.secrets = stored.secrets.filter(slot => !isOauthUse(slot.use)).map((slot): Slot => ({ ...slot }))
        }
    } else {
        const material = change as KeyMaterialChange
        const slots = stored.secrets ?? []
        if (!slots.some(slot => slot.id === material.carrierId)) {
            return refuse('unknown-slot')
        }
        changed.secrets = slots.map((slot): Slot => {
            if (slot.id !== material.carrierId) {
                return { ...slot }
            }
            const next: Slot = { ...slot, key: material.key }
            if (material.keyWrapped === undefined) {
                delete next.keyWrapped
            } else {
                next.keyWrapped = material.keyWrapped
            }
            return next
        })
    }

    const next: Record<string, unknown> = { ...(entry.raw as Record<string, unknown>), ...changed, rev, updatedAt: now }
    if (dropOauth) {
        delete next.oauth
    }
    if (readServerRecord(next).ok === false) {
        return refuse('invalid')
    }
    DBState.db.utilityMcpServers = live.entries.map(item => (item === entry ? next : item.raw) as McpServerRecord)
    applySlotValues(id, values)
    // The removed slots are detached from the record now; clearing them drops any pending wrap of their ids, so a late
    // wrap cannot put a signed-out token back on a slot a later sign-in creates.
    for (const slot of removedOauthSlots) {
        void setConnectionKey(slot, '')
    }
    // A new `rev` is a changed definition or a typed secret: every client built for the old one closes at once. A sign-out
    // keeps `rev` and still ends the server for a running reply.
    if (rev !== stored.rev || reason === 'sign-out') {
        invalidateServerClients(id)
    }
    const committed = findLiveRecord(id)
    return committed === undefined ? refuse('invalid') : { ok: true, record: committed }
}

/**
 * The refusal an OAuth write of `binding` onto server `id` would meet right now, or null. Synchronous and free of side
 * effects: the restore and read-only guard first, then a readable, unshared http record whose `oauth` equals `binding` field
 * by field (`at` included) and names the record's own URL.
 */
export function oauthWriteRefusal(id: string, binding: OAuthBinding): ModelRefusalReason | null {
    const early = guardRefusal()
    if (early !== null) {
        return early
    }
    const live = liveEntries()
    if (live.ok === false) {
        return live.reason
    }
    const entry = live.entries.find(item => isPlainObject(item.raw) && item.raw.id === id)
    if (entry === undefined) {
        return 'not-found'
    }
    if (entry.read.ok === false || entry.shared) {
        return 'unreadable-entry'
    }
    const record = entry.read.record
    if (record.kind !== 'http' || record.http === undefined || record.oauth === undefined) {
        return 'oauth'
    }
    if (!sameBinding(record.oauth, binding) || record.oauth.url !== record.http.url) {
        return 'oauth'
    }
    return null
}

/**
 * The only writer of an OAuth slot value after sign-in (a rotated refresh token, a cleared one). In one synchronous
 * step: `oauthWriteRefusal`, the carrier-id parity check, the live slot found again by id, then the vault write. A refusal
 * writes nothing and is returned; null means the value was handed to the vault.
 */
export function writeOAuthSlotValue(id: string, binding: OAuthBinding, use: OAuthSlotUse, value: string): ModelRefusalReason | null {
    const refused = oauthWriteRefusal(id, binding)
    if (refused !== null) {
        return refused
    }
    if (typeof value !== 'string' || value.length > SERVER_LIMITS.slotValue) {
        return 'slot-value'
    }
    const carrierId = oauthCarrierId(id, use)
    if (connectionHoldsId(carrierId)) {
        return 'invalid'
    }
    const slot = vaultCarriers(DBState.db).find(carrier => carrier.id === carrierId)
    if (slot === undefined) {
        return 'unknown-slot'
    }
    void setConnectionKey(slot, value)
    return null
}

/** The workspaces whose config holds a reference to server `id`. */
export function workspacesReferencing(id: string): ReferencingWorkspace[] {
    const found: ReferencingWorkspace[] = []
    const workspaces: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(workspaces)) {
        return found
    }
    for (const workspace of workspaces as unknown[]) {
        if (!isPlainObject(workspace)) {
            continue
        }
        const gate = classifyConfig(workspace.config)
        if (gate.kind !== 'readable' || !Array.isArray(gate.config.enabledMcp)) {
            continue
        }
        if ((gate.config.enabledMcp as unknown[]).some(entry => readMcpRef(entry)?.id === id)) {
            found.push({ id: typeof workspace.id === 'string' ? workspace.id : '', name: typeof workspace.name === 'string' ? workspace.name : '' })
        }
    }
    return found
}

/**
 * Deletes one entry of the live list, readable or not (an entry without an id included). `entry` is the value read from the
 * live `DBState.db.utilityMcpServers`, never a copy: the live list holds proxies, so a copy is never equal to its element and
 * the call answers `changed`. The element is found again by object identity after the question, so a list that changed while
 * the confirm was open deletes the right record or none. References in workspaces stay and resolve as missing; nothing
 * cascades and nothing else in the list is rewritten.
 */
export async function removeServerRecord(
    entry: unknown,
    confirm: (info: { entry: unknown, referencing: ReferencingWorkspace[] }) => Promise<boolean>,
): Promise<RemoveResult> {
    const early = guardRefusal()
    if (early !== null) {
        return { ok: false, reason: early }
    }
    const stored: unknown = DBState.db.utilityMcpServers
    if (stored !== undefined && !Array.isArray(stored)) {
        return { ok: false, reason: 'list-unreadable' }
    }
    const id = isPlainObject(entry) && typeof entry.id === 'string' ? entry.id : null
    const referencing = id === null ? [] : workspacesReferencing(id)
    if (!await confirm({ entry, referencing })) {
        return { ok: false, reason: 'declined' }
    }
    const again = guardRefusal()
    if (again !== null) {
        return { ok: false, reason: again }
    }
    const liveRaw: unknown = DBState.db.utilityMcpServers
    if (liveRaw !== undefined && !Array.isArray(liveRaw)) {
        return { ok: false, reason: 'list-unreadable' }
    }
    const live = liveRaw === undefined ? [] : liveRaw as unknown[]
    let at = -1
    for (let index = 0; index < live.length; index++) {
        if (live[index] === entry) {
            at = index
            break
        }
    }
    if (at < 0) {
        return { ok: false, reason: 'changed' }
    }
    DBState.db.utilityMcpServers = [...live.slice(0, at), ...live.slice(at + 1)] as McpServerRecord[]
    if (id !== null) {
        invalidateServerClients(id)
    }
    return { ok: true }
}
