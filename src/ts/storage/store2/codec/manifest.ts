import { carryUnknownFields, KNOWN_FIELDS, REQ_CHAT_ALT, REQ_CHAT_ALT_SHARED, REQ_CHAT_DRAFTS, REQ_CONVERSATIONS, REQ_MCP_SERVERS, REQ_MODULE_BUCKETS, REQ_SKILL_LIBRARY, REQ_TASK_PRESETS, REQ_WORKSPACES, unionReq, type ListRef, type Manifest, type Ref } from '../format'
import { sameJsonValue } from './normalize'
import { PLUGIN_STORAGE_BUCKETS } from './pluginStorage'

/**
 * Manifest assembly. The manifest is write-once, names only fixed-size sets of
 * units (the shards, the fixed units, one Ref per preset, plugin and plugin
 * storage bucket, and at most 16 module buckets) and never an unbounded per-module list,
 * so its size does not grow with the number of characters, chats or modules.
 */

/** A store with no feature a reader must know: the `req` of a manifest that needs none. */
export const MANIFEST_REQ: readonly string[] = []

export interface ManifestParts {
    /** Whether any chat of this encode has alternatives; it adds the `chat-alt` token, which a later write never lowers. */
    chatAlt: boolean
    /** Whether any chat of this encode is named with a pool unit; it adds the `chat-alt-shared` token, which a later write never lowers. */
    chatAltShared?: boolean
    seq: number
    createdAt: number
    shardCount: number
    shards: Ref[]
    config: Ref
    configAl: ListRef
    il: ListRef
    statics: Ref
    order: Ref
    loadouts: Ref
    moduleIndex: Ref
    moduleBuckets?: Ref[]
    presets: Ref[]
    /** One Ref per task preset; a non-empty list adds the `task-presets` token, which a later write never lowers. */
    taskPresets?: Ref[]
    plugins: Ref[]
    pluginStorageRefs: Ref[]
    /** One Ref per utility workspace record; a non-empty list adds the `utility-workspaces` token, which a later write never lowers. */
    workspaces?: Ref[]
    /** One Ref per type 31 page of saved Utility conversations; a non-empty list adds the `utility-conversations` token, which a later write never lowers. */
    utilityConversations?: Ref[]
    /** The type 30 unit of unsent message edits and hint flags; its presence adds the `chat-drafts` token, which a later write never lowers. */
    chatDrafts?: Ref
    /** Whether the config-root `utilityLibrary` field is present and not an empty array; it adds the `skill-library` token, which a later write never lowers. */
    skillLibrary?: boolean
    /** Whether the config-root `utilityMcpServers` field is present and not an empty array; it adds the `mcp-servers` token, which a later write never lowers. */
    mcpServers?: boolean
}

/**
 * `next` with the fields of the previous manifest this build does not know, at
 * the top level, in `fixed` and in `fixed.pluginStorage`, and with the union of
 * both `req` lists: a writer never drops a field or a requirement a newer build
 * added. A previous keep set (`fixed.legacyKeep`) is carried whole, unknown fields
 * inside it included, when `next` has none.
 */
export function carryManifest(prev: Manifest | undefined, next: Manifest): Manifest {
    if (prev === undefined) {
        return next
    }
    carryUnknownFields(prev, next, KNOWN_FIELDS.manifest)
    carryUnknownFields(prev.fixed, next.fixed, KNOWN_FIELDS.manifestFixed)
    carryUnknownFields(prev.fixed.pluginStorage, next.fixed.pluginStorage, KNOWN_FIELDS.manifestPluginStorage)
    if (next.fixed.legacyKeep === null && prev.fixed.legacyKeep !== null) {
        next.fixed.legacyKeep = structuredClone(prev.fixed.legacyKeep)
    }
    next.req = unionReq(next.req, prev.req)
    return next
}

/**
 * Whether `next` says what `previous` says: the same top-level fields, each equal in depth, `seq` and `createdAt`
 * aside (they differ on every commit and say nothing about the stored state). An absent `previous` is never equal, so
 * a pass with nothing to compare against commits.
 */
export function manifestStateEquals(next: Manifest, previous: Manifest | undefined): boolean {
    if (previous === undefined) {
        return false
    }
    const left = next as unknown as Record<string, unknown>
    const right = previous as unknown as Record<string, unknown>
    const leftKeys = Object.keys(left).filter(key => key !== 'seq' && key !== 'createdAt')
    const rightKeys = Object.keys(right).filter(key => key !== 'seq' && key !== 'createdAt')
    return leftKeys.length === rightKeys.length && leftKeys.every(key => Object.hasOwn(right, key) && sameJsonValue(left[key], right[key]))
}

/**
 * The manifest body. `legacyKeep` is written null here; a re-encode carries the
 * previous keep set (`carryManifest`), so no plain encode ever releases it to
 * null. Setting, replacing or releasing it is an explicit step that writes the
 * next manifest's `legacyKeep` itself (the conversion, the clearing of the old data).
 */
export function buildManifest(parts: ManifestParts): Manifest {
    const hasTaskPresets = parts.taskPresets !== undefined && parts.taskPresets.length > 0
    const hasWorkspaces = parts.workspaces !== undefined && parts.workspaces.length > 0
    const hasConversations = parts.utilityConversations !== undefined && parts.utilityConversations.length > 0
    const manifest: Manifest = {
        fmt: 1,
        req: unionReq(
            MANIFEST_REQ, parts.chatAlt ? [REQ_CHAT_ALT] : [], parts.chatAltShared === true ? [REQ_CHAT_ALT_SHARED] : [], hasTaskPresets ? [REQ_TASK_PRESETS] : [],
            parts.moduleBuckets?.length ? [REQ_MODULE_BUCKETS] : [], hasWorkspaces ? [REQ_WORKSPACES] : [],
            parts.chatDrafts !== undefined ? [REQ_CHAT_DRAFTS] : [], hasConversations ? [REQ_CONVERSATIONS] : [],
            parts.skillLibrary === true ? [REQ_SKILL_LIBRARY] : [], parts.mcpServers === true ? [REQ_MCP_SERVERS] : [],
        ),
        seq: parts.seq,
        createdAt: parts.createdAt,
        shardCount: parts.shardCount,
        shards: parts.shards,
        fixed: {
            config: parts.config,
            configAl: parts.configAl,
            il: parts.il,
            statics: parts.statics,
            order: parts.order,
            loadouts: parts.loadouts,
            moduleIndex: parts.moduleIndex,
            presets: parts.presets,
            plugins: parts.plugins,
            pluginStorage: { buckets: PLUGIN_STORAGE_BUCKETS, refs: parts.pluginStorageRefs },
            legacyKeep: null,
        },
    }
    if (hasTaskPresets && parts.taskPresets !== undefined) {
        manifest.fixed.taskPresets = parts.taskPresets
    }
    if (parts.moduleBuckets !== undefined && parts.moduleBuckets.length > 0) {
        manifest.fixed.moduleBuckets = parts.moduleBuckets
    }
    if (hasWorkspaces && parts.workspaces !== undefined) {
        manifest.fixed.workspaces = parts.workspaces
    }
    if (hasConversations && parts.utilityConversations !== undefined) {
        manifest.fixed.utilityConversations = parts.utilityConversations
    }
    if (parts.chatDrafts !== undefined) {
        manifest.fixed.chatDrafts = parts.chatDrafts
    }
    return manifest
}
