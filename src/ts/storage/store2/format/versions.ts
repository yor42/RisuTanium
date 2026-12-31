/**
 * Version constants and unit type ids of the store2 format.
 *
 * Too-new (the build goes read-only and deletes nothing): a frame `fmt` above
 * `FRAME_FMT`, a codec, reserved byte or type outside the sets below, a body
 * `fmt` above `FRAME_FMT` on the commit key or a manifest, a body `v` above
 * `BODY_V`, or an unknown `req` token.
 *
 * A derived list whose version is above its known one is a different case:
 * unreadable. The pass that needs the list deletes nothing, but the build does
 * not go read-only.
 */

export const FRAME_FMT = 1
/** UTF-8 JSON; the only codec of format 1. */
export const FRAME_CODEC = 0
export const FRAME_RESERVED = 0

/** Version of the derived asset list (`v` of types 15 and 20). */
export const ASSET_REF_V = 1
/** Version of the derived inlay list (`v` of type 21, `iv` of type 20). */
export const IL_REF_V = 1
/** `v` of every other versioned body, and of the alternatives unit that holds its records in full. */
export const BODY_V = 1
/** `v` of an alternatives unit of the shared-memory form (see `ChatAltBody`); no other body accepts it. */
export const CHAT_ALT_SHARED_V = 2

/**
 * The `req` tokens this build understands. `chat-alt` marks a store in which some chat has alternatives (type 25 units):
 * a build without the token goes read-only before it reads a unit, so it can neither drop nor garbage-collect them.
 *
 * `chat-alt-shared` marks a store in which some alternatives unit holds memory items in pool units (see `ChatAltBody`). Every
 * manifest that names a pool unit must hold it. A build without it goes read-only for the same reason: it cannot read the
 * items, and would write the records without them.
 *
 * `task-presets` marks a store that holds a task preset (type 26 units); an older build goes read-only on it for the same reason.
 * `module-buckets` marks a manifest whose module entries live in type 27 units.
 * `utility-workspaces` marks a store that has held a utility workspace (type 28 records and type 29 files). It is added
 * whenever the manifest lists one and is never lowered by a build that knows it.
 * `chat-drafts` marks a store that has held a type 30 unit (unsent message edits and long-chat hint flags). It is added
 * whenever the manifest names one and is never lowered by a build that knows it.
 * `utility-conversations` marks a store that has held a saved Utility conversation (type 31 pages, type 32 records and
 * type 33 turn chunks). It is added whenever the manifest names a page and is never lowered by a build that knows it.
 * `skill-library` marks a store that has held a skill library record (the config-root field `utilityLibrary`, whose
 * `assets/sk-*.risuskill` files only that record names). It is added whenever the field is present and not an empty array,
 * and is never lowered by a build that knows it; a build without it would drop the record's assets from its keep set.
 * `mcp-servers` marks a store that has held an MCP server record (the config-root field `utilityMcpServers`). It is added
 * whenever the field is present and not an empty array, and is never lowered by a build that knows it; a build without it
 * would keep the field on a save but drop it when a `.bin` import replaces the database.
 *
 * A new name also goes into `KNOWN_REQ` of `src-tauri/src/sync_folder/push.rs`; the shared sync vectors compare the two lists.
 * A build without the name then stops at a synced root that holds it, before it asks, writes or deletes anything.
 */
export const REQ_CHAT_ALT = 'chat-alt'
export const REQ_CHAT_ALT_SHARED = 'chat-alt-shared'
export const REQ_TASK_PRESETS = 'task-presets'
export const REQ_MODULE_BUCKETS = 'module-buckets'
export const REQ_WORKSPACES = 'utility-workspaces'
export const REQ_CHAT_DRAFTS = 'chat-drafts'
export const REQ_CONVERSATIONS = 'utility-conversations'
export const REQ_SKILL_LIBRARY = 'skill-library'
export const REQ_MCP_SERVERS = 'mcp-servers'
export const MODULE_INDEX_V = 2
export const KNOWN_REQ: ReadonlySet<string> = new Set<string>([REQ_CHAT_ALT, REQ_CHAT_ALT_SHARED, REQ_TASK_PRESETS, REQ_MODULE_BUCKETS, REQ_WORKSPACES, REQ_CHAT_DRAFTS, REQ_CONVERSATIONS, REQ_SKILL_LIBRARY, REQ_MCP_SERVERS])

export const UNIT_TYPE = {
    commit: 1,
    manifest: 2,
    shard: 3,
    characterCore: 4,
    lore: 5,
    scripts: 6,
    chatCore: 7,
    chatChunk: 8,
    module: 9,
    moduleIndex: 10,
    configRoot: 11,
    preset: 12,
    plugin: 13,
    pluginStorageValue: 14,
    assetList: 15,
    order: 16,
    loadouts: 17,
    statics: 18,
    pluginStorageBucket: 19,
    legacyList: 20,
    inlayList: 21,
    sweepRecord: 22,
    fenceRecord: 23,
    deletionSnapshot: 24,
    chatAlt: 25,
    taskPreset: 26,
    moduleBucket: 27,
    workspace: 28,
    workspaceFile: 29,
    chatDrafts: 30,
    utilityConversationPage: 31,
    utilityConversationRecord: 32,
    utilityTurnChunk: 33,
} as const

export type UnitType = typeof UNIT_TYPE[keyof typeof UNIT_TYPE]

export const UNIT_TYPE_IDS: readonly UnitType[] = Object.values(UNIT_TYPE)

const KNOWN_UNIT_TYPES: ReadonlySet<number> = new Set<number>(UNIT_TYPE_IDS)

export function isKnownUnitType(type: number): type is UnitType {
    return KNOWN_UNIT_TYPES.has(type)
}
