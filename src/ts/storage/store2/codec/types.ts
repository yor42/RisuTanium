import type { JsonObject, JsonValue } from '../../blockFrame'
import type { AssetList, ContentBody, InlayList, KeyEnv, Manifest, ModuleIndex, Ref, Shard, UnitType } from '../format'
import type { KeyMint } from '../commit'
import type { ChunkMemo } from './chunkMemo'
import type { ConversationParams } from './conversations'

/**
 * Shared types of the unit codec: the pure translation between a `Database`
 * and the store2 units. Nothing here reads or writes storage.
 */

export type CodecErrorCode = 'stub' | 'input' | 'assemble'

export class CodecError extends Error {
    constructor(public readonly code: CodecErrorCode, message: string) {
        super(message)
        this.name = 'CodecError'
    }
}

/**
 * A cold-stub character, a chat that is still a cold-storage pointer, or a
 * module stub the encoder cannot carry, was offered to the encoder. Encoding it
 * would persist a placeholder in place of the data it stands for, so the
 * encoder refuses (I9).
 */
export class StubRefusedError extends CodecError {
    /** The module's name; empty for a character or a chat. */
    public readonly moduleName: string
    /** Why a module stub was refused; null for a character or a chat. */
    public readonly reason: ModuleStubReason | null

    constructor(kind: 'character' | 'chat', chaId: string, chatIndex: number | null)
    /**
     * For kind `module`, `chaId` holds the module's id, `chatIndex` is null and `module` carries the name and the reason.
     */
    constructor(kind: 'module', chaId: string, chatIndex: null, module: { name: string, reason: ModuleStubReason })
    constructor(
        public readonly kind: 'character' | 'chat' | 'module',
        public readonly chaId: string,
        public readonly chatIndex: number | null,
        module?: { name: string, reason: ModuleStubReason },
    ) {
        super('stub', kind === 'character'
            ? `Character ${chaId} is a cold-storage stub and cannot be encoded.`
            : kind === 'module'
                ? `The module "${module?.name ?? ''}" (${chaId}) is a module stub (${module?.reason}) and cannot be encoded.`
                : `Chat ${chatIndex} of character ${chaId} is a cold-storage pointer and cannot be encoded.`)
        this.name = 'StubRefusedError'
        this.moduleName = module?.name ?? ''
        this.reason = module?.reason ?? null
    }
}

/**
 * Why a module stub was refused: `edited` when its slot no longer equals the stub minted for its recorded entry,
 * `uncarriable` when the stub cannot be carried as its entry (no recorded entry, a changed handle set or a stale list).
 */
export type ModuleStubReason = 'edited' | 'uncarriable'

/** The database holds a shape the codec cannot store without losing or inventing data. */
export class CodecInputError extends CodecError {
    constructor(message: string) {
        super('input', message)
        this.name = 'CodecInputError'
    }
}

/**
 * A cold-stub character shares its `chaId` with another character, so the shard entry it stands for cannot be told
 * from the other holder's. A stub has no body to encode instead; the pass is refused until the ambiguity clears.
 */
export class SharedChaIdStubError extends CodecInputError {
    constructor(public readonly chaId: string) {
        super(`The character id ${chaId} is held by more than one character, so its stub cannot be matched to the entry it stands for.`)
        this.name = 'SharedChaIdStubError'
    }
}

/**
 * One module cannot be told from another, or its saved copy cannot be named, so a pass that met an unreadable module
 * cannot carry just that module: the whole acknowledged module set is carried instead.
 */
export class ModuleSetUnsavableError extends CodecInputError {
    constructor(public readonly id: string, public readonly moduleName: string, public readonly fault: unknown) {
        super(`The module ${JSON.stringify(moduleName === '' ? id : moduleName)} cannot be read and cannot be carried alone.`)
        this.name = 'ModuleSetUnsavableError'
    }
}

/** What an item the pass went on without belongs to; the label of a `moduleSet` item is made by the save loop. */
export type SkippedItemScope = 'module' | 'moduleSet' | 'presets' | 'taskPresets' | 'plugins' | 'settings' | 'pluginData' | 'loadouts' | 'statics' | 'characterOrder' | 'workspaces' | 'chatDrafts' | 'conversations'

/** A part of the database a pass could not read as plain JSON and went on without. */
export interface SkippedItem {
    scope: SkippedItemScope
    /**
     * The stable name of the item inside its scope: a module id, `presets`, `taskPresets`, a plugin list name
     * (`plugins` or `pluginV2`), `loadouts`, `statics`, `characterOrder`, a settings field or a plugin-data key. For a
     * workspace, `ws:<id>` (the whole workspace) or `wsf:<id>:<fileId>` (a file with no text and no saved unit).
     */
    key: string
    /** What a notice calls the item: the raw name, quoted. */
    label: string
    /** The previous encoding held the item, so its last saved copy is carried; false means it is left out of the tree. */
    saved: boolean
    /** The failure of the read, for the log. */
    cause: unknown
}

/** The units do not describe a database: a missing unit, a Ref that does not match its bytes, or a body of the wrong shape. */
export class CodecAssembleError extends CodecError {
    constructor(message: string) {
        super('assemble', message)
        this.name = 'CodecAssembleError'
    }
}

interface EncodedUnitBase {
    /** Stable name of the unit's place in the tree; the reuse lookup key. */
    identity: string
    key: string
    type: UnitType
    ref: Ref
    /** Collision-resistant digest of the framed bytes (`unitDigest`); the Ref's CRC alone cannot tell two contents apart. */
    digest: string
}

/** A unit the encode must write: it holds its framed bytes until the pass ends. */
export interface WrittenUnit extends EncodedUnitBase {
    reused: false
    bytes: Uint8Array
}

/**
 * A unit equal to the previous encoding's, under that encoding's key. It holds no bytes in any property: the pass
 * frames the unit to compare it and must not keep the frame alive through the tree.
 */
export interface ReusedUnit extends EncodedUnitBase {
    reused: true
}

/**
 * One framed unit an encode produced. Narrow with `reused === false` or `isWrittenUnit`; the project compiles with
 * `strict: false`, where a negation of `reused` does not narrow.
 */
export type EncodedUnit = WrittenUnit | ReusedUnit

export function isWrittenUnit(unit: EncodedUnit): unit is WrittenUnit {
    return unit.reused === false
}

/**
 * What a later encode needs to know about one unit of an earlier one. A unit is
 * reused only when its `digest` is present and equal to the new bytes' digest;
 * `bytes`, when kept (`previousFrom` with `keepBytes`, for written units only), add a byte-for-byte comparison.
 */
export interface ReusableUnit {
    key: string
    type: UnitType
    ref: Ref
    digest?: string
    bytes?: Uint8Array
}

/**
 * The format objects of the earlier encoding, parsed. Their fields this build
 * does not know are carried onto the objects the next encode writes, matched by
 * stable identity (shard index, entry `u`, chat `cid`, module handle).
 */
export interface PreviousObjects {
    manifest?: Manifest
    /** The shard bodies by shard index. */
    shards?: readonly Shard[]
    moduleIndex?: ModuleIndex
    /**
     * The config unit's fields as the encoding holds them. In memory only (never written): a setting a later pass cannot
     * read is put back from here.
     */
    config?: JsonObject
    /** The statics unit's body as the encoding holds it. In memory only (never written): the fast-forward merges it per key. */
    statics?: ContentBody
    /** The order unit's body (`chars`, `characterOrder`) as the encoding holds it. In memory only (never written). */
    order?: ContentBody
    /**
     * The loadouts unit's items as the encoding holds them. In memory only (never written): a list a later pass cannot
     * read is put back whole from here, and the config asset list is derived from it. Absent when the unit was not read
     * or did not parse: a later loadouts fault then fails the pass.
     */
    loadouts?: readonly JsonValue[]
    /**
     * The draft unit's `chats` list as the encoding holds it. In memory only (never written): a draft set a later pass
     * cannot read is put back whole from here. Absent when the encoding holds no unit or the unit was not read or did not parse.
     * Never mutated, only replaced: the draft memo's list may be this array.
     */
    chatDrafts?: readonly JsonValue[]
    /**
     * The decoded bot preset bodies, in list order, of the encoding. In memory only (never written). Absent when the
     * encoding does not hold them all (a carried list, or a unit the boot did not read): a preset record is then never
     * merged from it.
     */
    presets?: readonly JsonObject[]
    /**
     * Each workspace record (type 28) of the encoding by workspace id, whole (unknown fields included) but without `v`
     * and without each file's `ref` (see `workspaceBaseOf`); absent only when there is no workspace. In memory only
     * (never written). The next encode writes the entry beneath `v`, `ws` and `files`, which always win, so a field a
     * newer build wrote is put back on the record of the same workspace id; a workspace the encode no longer writes
     * loses its entry.
     */
    workspaces?: ReadonlyMap<string, JsonObject>
}

/**
 * The units of a stored tree an import may take by content: the candidates per framed-unit digest, in the order the
 * tree was walked. A unit is taken only when its type, framed length, CRC and digest equal the imported unit's, so a
 * candidate never hands over an identity, only a key. The map is never mutated while an encode consults it.
 */
export interface ContentIndex {
    units: ReadonlyMap<string, readonly ReusableUnit[]>
}

/** The earlier encoding a new encode reuses keys from. */
export interface PreviousEncoding {
    units: ReadonlyMap<string, ReusableUnit>
    /** Character handle (`<chaId>#<occurrence>`) to the entity id `u` minted for it. */
    entities: ReadonlyMap<string, string>
    /** The parsed previous format objects whose unknown fields are carried; absent when there are none to carry. */
    objects?: PreviousObjects
}

export interface EncodedTree {
    manifestKey: string
    manifest: Manifest
    /**
     * Every unit this encode produced, the manifest last. A unit a scoped encode carried without encoding it is not
     * here; it is only in `index.units`.
     */
    units: EncodedUnit[]
    /** Pass as `previous` of the next encode. */
    index: PreviousEncoding
}

/** The config-level parts of a database an asset or inlay list is derived from. */
export interface ConfigOwner {
    config: JsonObject
    presets: JsonObject[]
    plugins: JsonObject[]
    pluginStorage: JsonObject
    loadouts: JsonValue[]
    statics: JsonValue | undefined
    characterOrder: JsonValue | undefined
}

/** What a derivation collected from one part of an owner; opaque to everything but the derivation that made it. */
export type InlayTerm = object

/**
 * What the save encoder remembers of one chat's last emit, by the chat's key object (held weakly): the entity and handle
 * it was emitted under, the signature of the refs the emit named, and its inlay term. A narrowed encode carries a chat
 * only when this entry matches the acknowledged entry's refs.
 */
export interface ChatCarryEntry {
    u: string
    cid: string
    sig: string
    term: InlayTerm
}

/** The memo of `ChatCarryEntry` and the function that names a live chat's key object (undefined: the chat has none). */
export interface ChatCarry {
    memo: WeakMap<object, ChatCarryEntry>
    keyOf(chat: object): object | undefined
}

/**
 * Derivation of the asset and inlay lists, injected by the caller. The codec
 * only frames what these return; it has no default and no empty fallback, so an
 * encode cannot produce empty lists by accident. Each function receives the
 * owner as stored (normalised JSON, volatile fields removed).
 */
export interface ListDerivation {
    configAssets(owner: ConfigOwner): AssetList
    configInlays(owner: ConfigOwner): InlayList
    characterAssets(character: JsonObject): AssetList
    characterInlays(character: JsonObject): InlayList | null
    /**
     * The inlay ids one part of a character holds, as an opaque term only this derivation reads (`characterInlaysOfTerms`).
     * The save loop's narrowed encode uses it per chat: the character's list is the union of the terms of the core (the
     * owner with `chats: []`) and of every assembled chat, and the union's size cap is decided after the union.
     * Offering both term methods promises that `characterAssets` reads nothing under `chats` and that
     * `characterInlays(owner)` equals `characterInlaysOfTerms` over the terms of those parts, in any order. A derivation
     * without them never narrows.
     */
    characterInlayTerm?(part: JsonObject): InlayTerm
    characterInlaysOfTerms?(terms: readonly InlayTerm[]): InlayList | null
    moduleAssets(module: JsonObject): AssetList
    moduleInlays(module: JsonObject): InlayList | null
    /**
     * Opt-in to carrying a module's previous list units. Set only by a derivation whose module lists are a pure
     * function of the module unit's bytes and whose list versions are these: when a module's unit is reused and the
     * previous index entry names list units of exactly these versions, the encode keeps those units instead of
     * deriving the lists again. Absent, every module's lists are derived on every encode.
     *
     * "A carried list equals a fresh derivation" holds only while the writer invariant holds (every module list unit
     * a previous index entry names was derived from the module unit that entry names) and while any change to the
     * module list derivation bumps the matching version. A derivation that changes without a bump is carried stale.
     */
    readonly moduleListVersions?: { readonly asset: number, readonly inlay: number }
}

/** The sections whose unit puts a measurement build counts apart: the sink attributes each put to the one set last. */
export type SplitPutSection = 'front' | 'modules' | 'characters' | 'finish'

/** The span fields a codec hook adds to (milliseconds of synchronous work; a yield's wait is never inside one). */
export type SplitMsField =
    | 'splitScopeMs' | 'splitSinkMs' | 'splitListMs' | 'splitFrontMs' | 'splitModulesMs' | 'splitCarriedMs'
    | 'splitPreviousEntriesMs' | 'splitCarriedUnitsMs' | 'splitFinishTreeMs' | 'splitPlanTailMs'
    | 'splitModuleReadMs' | 'splitModuleListsMs'
    | 'splitFinishShardsMs' | 'splitFinishFixedMs' | 'splitFinishConfigMs' | 'splitFinishManifestMs'

/**
 * The recorder a measurement build hands to the codec, only ever set by the save encoder under `MEASURE`. The codec
 * reads its clock through `now()` and writes numbers into it; it never reads anything back, so a recorder cannot
 * change what is encoded. Every method is total: a failure inside the recorder is swallowed by the recorder.
 */
export interface SplitRecorder {
    now(): number
    /** The section the sink counts the next puts under. */
    section: SplitPutSection | null
    addMs(field: SplitMsField, ms: number): void
    /**
     * One unit put by the sink: the time spent framing the body and the time spent digesting the frame, and the framed
     * byte length (the bytes digested; a chunk-memo hit frames and digests nothing, so it passes 0).
     */
    splitUnitCost(encodeMs: number, digestMs: number, framedBytes: number): void
    /**
     * One chunk put through the chunk memo: whether the memo answered it (a hit), whether a miss's `remember` refused
     * the payload, the payload text length and the time a hit took. A put that bypasses the memo is not a chunk.
     */
    splitChunk(hit: boolean, refused: boolean, payloadChars: number, hitMs: number): void
    /** One module's turn, counted toward the module set. */
    splitModuleCount(): void
    /** One named character's synchronous block. */
    splitCharacter(chaId: string, normalizeMs: number, emitMs: number, skipped: boolean): void
    /** The per-pass set of shared ids `encodeScopedParts` computed, as that pass used it. */
    splitAmbiguous(ambiguous: ReadonlySet<string>): void
    /**
     * One character that was offered a narrowed read: whether it was taken (false: the whole read ran), how many chats it
     * carried and how many it read.
     */
    splitNarrow?(chaId: string, narrowed: boolean, carried: number, read: number): void
}

/**
 * The last draft list a save encoder framed and that frame's digest, kept whether or not the plan commits. INVARIANT: the
 * list is the pass's own plain copy and is never mutated at any depth; otherwise a changed set compares equal and is not saved.
 */
export interface ChatDraftsMemo {
    last?: { items: readonly JsonValue[], digest: string }
}

/**
 * The last plain statics value an encoder read, with the write generation sampled before that read, the object that held
 * it under the db and the digest of its unit. `distrusted` turns the memo off for the encoder's life after a verify read
 * disagreed with it. INVARIANTS: the value is the read's own plain copy and is never mutated at any depth, and never
 * assigned into live state (the same rule as `ChatDraftsMemo`; a changed value would compare equal). A memo forms only
 * from a read that was not a fault fallback and in which every object under statics was tracked by the write hook.
 * Sample, read, put and record happen in one synchronous stretch of `finishTree`; an `await` there is a defect, because
 * a front verdict can interleave with a plan on one encoder. A front verdict always reads statics in full, so a parked
 * judgement sees every live change; it may refresh the memo.
 */
export interface StaticsMemo {
    last?: { signal: number, container: unknown, digest: string, value: JsonValue | undefined }
    distrusted: boolean
}

/**
 * How the statics unit may be taken from the acknowledged encoding. `signal` is the write generation (`null` when
 * unknown, which forces a read) and `tracked` says whether a write through a node is seen by the hook (`top` marks the
 * object held under `db.statics`). `verify` forces a read that is compared with the memo; `onFullRead` runs after a read
 * actually happened, and `onDisagree` after a verify read found a value the memo did not hold.
 */
export interface StaticsOptions {
    memo: StaticsMemo
    signal: () => number | null
    tracked: (node: object, top: boolean) => boolean
    verify: boolean
    onFullRead?: () => void
    onDisagree: () => void
}

export interface EncodeOptions {
    /** Randomness and clock for keys and entity ids; a CSPRNG in production. */
    env: KeyEnv
    lists: ListDerivation
    /** `seq` of the manifest. */
    seq: number
    /** `createdAt` of the manifest. */
    createdAt: number
    /** The earlier encoding to reuse keys from; absent on a first encode. */
    previous?: PreviousEncoding | null
    /**
     * The commit attempt's key mint. A unit that is not reused takes its key from here, so the keys of a tree built
     * for a commit are exactly those the commit accepts; absent, keys come from `env` (conversion, goldens).
     */
    keys?: KeyMint
    /**
     * The saved chunk texts of the save encoder (see `ChunkMemo`): a chunk whose text is the remembered one and whose
     * previous unit has the remembered digest is taken without being framed. Absent, every chunk is framed.
     */
    chunkMemo?: ChunkMemo
    /**
     * The saved texts of workspace files: a file whose text is the remembered one and whose previous unit has the
     * remembered digest is taken without being framed. The save encoder prunes it to each adopted encoding's units.
     */
    workspaceMemo?: ChunkMemo
    /** The draft unit's memo (see `ChatDraftsMemo`). Absent, the draft list is framed on every pass. */
    chatDraftsMemo?: ChatDraftsMemo
    /** The statics unit's reuse (see `StaticsOptions`). Absent, statics is read and framed on every pass. */
    statics?: StaticsOptions
    /** Writer parameters of the saved conversations (chunk cap, page entries, page cap); absent keys take the defaults. The tests inject small values. */
    conversationParams?: Partial<ConversationParams>
    /**
     * The stored units an import takes by content (see `ContentIndex`). An import-only rule: it never accompanies
     * `previous`, so every entity id of the encode is new.
     */
    content?: ContentIndex
    /** The save encoder's chat carry memo (see `ChatCarry`); with it a character's emit remembers each chat it frames. */
    chatCarry?: ChatCarry
    /**
     * Called with the `chaId` of every character the pass reads, before its first read of `previous`'s units for that
     * character, so a unit whose digest was deferred has it by then. Absent, every digest is present.
     */
    ensureDigests?: (chaId: string) => void
}

/** Where `assembleDatabase` reads unit bytes from. */
export interface UnitSource {
    get(key: string): Uint8Array | undefined
}
