/**
 * The byte-store contract: whole binary values under string keys, one interface
 * over the desktop files and the self-hosted Node server. A key is a `/`-separated relative path (`database/database.bin`,
 * `assets/<name>`); the rules are in `keyRules.ts`.
 *
 * Invariants every adapter keeps (values are bytes):
 * - Byte identity: `read` returns, byte for byte, the last value written under
 *   the key, or the value upstream wrote there. A zero-length value is a value
 *   and is never confused with an absent key.
 * - No aliasing: changing the array handed to `write` after it resolved, or the
 *   array `read` returned, never changes what is stored.
 * - A failed or rejected write leaves the previous value readable and unchanged.
 * - A condition never degrades silently: an adapter that cannot enforce
 *   `ifVersion` rejects it and changes nothing.
 * - An unusable key is refused before any backend call.
 * - `list` returns only keys that hold an entry, each once, never a backend's
 *   internal names.
 *
 * Operations on the same key are not ordered against each other by the store;
 * callers serialize them.
 *
 * On the desktop file system a key cannot also be the directory prefix of
 * another key (`a/b` and `a/b/c` cannot both hold values); the Node server
 * allows it. No key the app uses collides this way.
 */

/**
 * Identifies the state of a key for `ifVersion`. Callers treat it as opaque: it
 * comes from `read` or `write` and goes back as `ifVersion` unchanged. On the
 * Node server it is the server's revision, a non-negative integer.
 */
export type StoreVersion = number

/**
 * Every `write`, `delete` and `deleteMany` entry says whether it is guarded.
 * `{ ifVersion }` succeeds only while the key is still at that version.
 * `'unconditional'` replaces or removes whatever is there. There is no default:
 * leaving the choice out is a type error.
 */
export type StoreCondition = { readonly ifVersion: StoreVersion } | 'unconditional'

export interface StoreCapabilities {
    /** True only when the backend enforces `ifVersion` atomically. When false every `ifVersion` is rejected. */
    readonly conditionalWrites: boolean
}

export interface ReadResult {
    /**
     * The value, as an array that owns exactly its bytes, or `null` when the
     * key holds no value. A stored zero-length value is a zero-length array.
     */
    bytes: Uint8Array | null
    /**
     * The key's version, also when `bytes` is `null` (it is then the version a
     * create must present). `null` on a store without conditional writes.
     */
    version: StoreVersion | null
}

export interface WriteResult {
    /** The version the key has now; `null` on a store without conditional writes. */
    version: StoreVersion | null
    /**
     * Present only on stores that flush a write to disk. `false` means the bytes
     * are written but the directory entry may not survive power loss (a directory
     * flush failed, or none happened for an existing key kept as is). `true` means
     * every flush succeeded. Absent means the store does not report it.
     */
    flushed?: boolean
}

export interface DeleteEntry {
    key: string
    condition: StoreCondition
}

/**
 * A value written in pieces. Calls are awaited one at a time. The writer may
 * keep the newest piece until the next call, so a piece handed to `write` is
 * never changed afterwards. Nothing is visible under any key before `finish`
 * resolves.
 */
export interface PieceWriter {
    /** Queues the bytes. A rejection means the write is over and holds nothing. */
    write(data: Uint8Array): Promise<void>
    /**
     * Completes the write. With `finalKey` (a key in the same folder as the key
     * the writer was opened for) the value is stored under `finalKey` instead,
     * unless `finalKey` already holds a value: that value is kept, the pieces are
     * discarded and the call still resolves. On the Node server keeping the
     * existing value also moves the key's version.
     */
    finish(finalKey?: string): Promise<void>
    /** Discards an unfinished write. Never rejects; a no-op after `finish` resolved. */
    abort(): Promise<void>
    /**
     * Optional: fills the writer from a native source (`native_asset_fill`) instead of `write`. Offered only
     * by the Android chunk writer; absent elsewhere. See `NativeFillRequest` and `NativeFillResult`.
     */
    fillFromNative?(request: NativeFillRequest): Promise<NativeFillResult>
}

/** One byte window of a native fill's source, checked natively against the file before any byte is copied. */
export interface NativeFillWindow {
    offset: number
    /** The window's bytes as base64. */
    data: string
}

/** What a native fill is asked to copy: the source's URI, its expected size and the windows that must match. */
export interface NativeFillRequest {
    uri: string
    size: number
    windows: readonly NativeFillWindow[]
}

/** Milliseconds the native fill spent per phase. */
export interface NativeFillTimings {
    open: number
    read: number
    hash: number
    write: number
    total: number
}

/**
 * The classified answer of a native fill. `kind: 'ok'` carries the byte count, the lowercase hex SHA-256 of the
 * bytes appended and the timings. `kind: 'failed'` carries the native status (`mismatch`, `storageFull`, ...) or
 * `invoke` (the call rejected) or `malformed` (the answer had an unreadable shape); the temp is already aborted.
 */
export type NativeFillResult =
    | { kind: 'ok', length: number, digest: string, timings: NativeFillTimings }
    | { kind: 'failed', status: string, detail: string }

/** A stored value read in pieces; see `ByteStore.readPieces`. */
export interface PieceSource {
    /** The byte length of the whole value, as of the first piece. */
    readonly total: number
    /** The version of the value the pieces belong to; `null` on a store without versions. */
    readonly version: StoreVersion | null
    /** The pieces in order; their lengths add up to `total`. Iterated once. */
    readonly pieces: AsyncIterable<Uint8Array>
}

export interface ByteStore {
    readonly capabilities: StoreCapabilities

    /** Resolves the value and version of `key`; `bytes` is `null` when it holds none. */
    read(key: string): Promise<ReadResult>

    /** Replaces the whole value of `key`, creating it when absent. */
    write(key: string, bytes: Uint8Array, condition: StoreCondition): Promise<WriteResult>

    /** Removes `key`. Resolves when the key holds no value afterwards, also when it held none. */
    delete(key: string, condition: StoreCondition): Promise<void>

    /**
     * Removes several keys. Not atomic. Resolves when every key is removed;
     * otherwise rejects with a `StoreDeleteManyError` that reports each key.
     * A key listed twice is an invalid input.
     */
    deleteMany(entries: readonly DeleteEntry[]): Promise<void>

    /**
     * The keys that hold an entry and start with `prefix`, each once, in no
     * promised order. `prefix` is non-empty, may end with `/` or in the middle
     * of a name (`database/dbbackup-`).
     */
    list(prefix: string): Promise<string[]>

    /**
     * How many keys start with `prefix` (empty allowed), without transferring
     * the names. `null` means the backend cannot count cheaply or did not give
     * a trustworthy number (an older server, an unrecognised answer). `null` is
     * never zero: a limit check treats it as over the limit, and a caller that
     * needs the answer lists. A count cannot be re-filtered the way a `list`
     * answer is, so a caller that acts on zero confirms it with `list` first.
     * Never falls back to listing.
     */
    countPrefix?(prefix: string): Promise<number | null>

    /**
     * The keys that start with `prefix` and hold strictly more than `minSize`
     * bytes, each with its size, from one listing and no value transferred.
     * Optional and Node only. `null` means the server cannot answer (it lacks
     * `/api/list-prefix`, or ignores `min-size` and so sends no sizes); a caller
     * then has no sizes, which on a server that cannot hold more than 100 MiB
     * means nothing is larger. A server error (5xx), a rejected request (400), a
     * refused token or a transport failure rejects, never `null`. Never falls back
     * to listing and reading.
     */
    listSized?(prefix: string, minSize: number): Promise<{ key: string, size: number }[] | null>

    /**
     * The keys that start with `prefix`, each with its current revision, from
     * one listing and no value transferred. Optional and Node only. A present key
     * the server has no revision for is at 0; a key whose stored name differs
     * only in hex letter case from the one the server addresses has `rev: null`
     * (no revision is known for it). `null` means the server cannot answer (it
     * lacks `/api/list-prefix`, or ignores `revisions` and so sends none). A
     * server error (5xx), a rejected request (400), a refused token or a
     * transport failure rejects, never `null`. Never falls back to listing and
     * reading.
     */
    listRevisions?(prefix: string): Promise<{ key: string, rev: number | null }[] | null>

    /**
     * Whether `key` holds a value. The value is never transferred to the caller.
     * The Node server answers from the file's size and revision, and the
     * desktop store checks the path only.
     */
    has(key: string): Promise<boolean>

    /**
     * Keeps the existing value of `key` and moves its version, so a remove
     * conditioned on an earlier version fails. `kept: false` means the store kept
     * nothing and the caller must write the value: the key was absent, or this
     * server cannot touch it. Node only.
     */
    touch?(key: string): Promise<{ kept: true, version: StoreVersion } | { kept: false }>

    /**
     * A URL a web view can load `key` from, derived from the key alone: it never
     * reads, lists or checks the value, and a URL for an absent key is still a
     * URL. Only a backend whose files the web view can reach itself, or whose
     * server serves a value by URL, offers it; on every other backend the
     * caller reads the bytes instead. Refuses an unusable key like `read`. A
     * backend that serves only some keys by URL (the Node server serves keys
     * under `assets/` and inlay body keys) also refuses the others, and the
     * caller reads those.
     */
    urlFor?(key: string): Promise<string>

    /**
     * Stores a Blob as the value of `key` without reading the whole Blob into
     * memory. Any key other than an inlay body key or a key under `assets/` is
     * refused before anything is written, so every other key class keeps holding
     * bytes. The Node store offers it for those two key classes: it reads the
     * Blob one slice at a time and uploads the slices and holds no Blob; a server
     * without the upload routes gets the whole value in one request. The Tauri
     * store offers it for the same two key classes: it reads the Blob one slice
     * at a time into its chunked writer (replacing the key when the last chunk
     * lands).
     * The value reads back through `read` as the same bytes, and
     * `list`, `has` and `delete` treat the key like any other. A File is stored as
     * a Blob over the same bytes. An error thrown while a slice of the Blob is
     * read reaches the caller as it is, and the write is abandoned and not re-sent.
     * `onProgress`, when given, may be called with `doneBytes`, the bytes handed to the
     * store so far, and `totalBytes`, the Blob's size, in increasing order and only
     * before the write settles; a store may never call it. An error the callback
     * throws is ignored and never ends the write.
     */
    writeBlob?(key: string, blob: Blob, condition: StoreCondition, onProgress?: (doneBytes: number, totalBytes: number) => void): Promise<WriteResult>

    /**
     * Starts a write of one value that arrives in pieces, so the caller never
     * holds the whole value. `key` is only the folder and the name of the
     * temporary file: a caller that finishes with a `finalKey` never creates
     * `key`. Refuses an unusable key like `write`. The desktop store and the
     * Node store offer it; every other caller writes the whole value with `write`.
     * The Node store uploads in chunks when the server offers `pieces`, and
     * otherwise collects the pieces and writes the whole value in one request,
     * so the caller never sees a missing upload route. A write that fails
     * rejects: with the transport's own error when a re-sent append fails again,
     * with `NodeHttpError` when the server answers with its own failure, and with
     * a typed error when the upload is gone, the server holds too many staged
     * bytes or the commit's outcome is unknown (`UploadGoneError`,
     * `UploadCapacityError`, `StoreOutcomeUnknownError`).
     */
    openWriter?(key: string): PieceWriter

    /**
     * Reads the value of `key` as consecutive pieces without ever holding the
     * whole value, or resolves `null` when the key holds no value. `total` and
     * `version` are known from the first piece, which is already fetched. The
     * pieces never restart: when the value changes after the first piece the
     * iteration rejects with `StoreValueChangedError`, and any other failure
     * rejects with the transport's own error, which is never an absence. Only
     * the Node store offers it, and falls back to one whole read when its server
     * lacks ranged reads.
     */
    readPieces?(key: string): Promise<PieceSource | null>

    /**
     * Whether the server's last successful capability probe said it takes chunked
     * uploads and ranged reads (`pieces`). Optional and Node only. Makes no
     * request, and is `false` before any probe and after a probe or a ranged
     * read found the routes missing.
     */
    readonly piecesRecorded?: () => boolean

    /**
     * Guarded operations. Optional and Node only: every other adapter leaves it
     * out. The self-hosted Node server alone can compare other keys' revisions
     * inside the same step as a write or a removal.
     */
    guarded?: GuardedOperations

    /**
     * The page-generation gate for the store2 decisive writes. Optional and
     * Tauri only: every other adapter leaves it out.
     */
    pageGate?: PageGateOperations

    /**
     * Reads several store2 unit files in one call. Optional and Tauri only, like `pageGate`. It answers only the keys whose
     * whole, current bytes it read, each with a buffer of its own; every key it leaves out (absent, unreadable, too large,
     * refused, or never asked) is for the caller to read with `read`, which alone decides `null` or a failure. It never
     * rejects. `null` means the batch was not taken (a transport, a hidden page or a setting that does not batch).
     */
    readUnitBatch?(keys: readonly string[]): Promise<Map<string, Uint8Array> | null>

    /**
     * Writes several new store2 unit files in one native call, in order, never overwriting. Optional and Tauri only, like
     * `readUnitBatch`. It rejects before anything is sent when a key is refused (`StoreInvalidKeyError`), when the call is
     * over the transport's caps (`RangeError`); a repeated key is refused by the native side for the whole call before any
     * disk access. Any other rejection means the outcome of every unit is
     * unknown, since the native side may have written a prefix. It is never retried per key. The outcomes are in unit order;
     * after the first one that is not `ok` with `flushed: true` every later one is `skipped`.
     */
    writeUnitBatch?(units: readonly UnitBatchEntry[]): Promise<UnitBatchOutcome[]>
}

/** A store2 unit key and its framed bytes, as `writeUnitBatch` takes them. */
export interface UnitBatchEntry {
    key: string
    bytes: Uint8Array
}

/**
 * What the native side did with one unit of a `writeUnitBatch`: written (`flushed` is whether every directory flush after
 * the rename succeeded), refused because a file already stands at the key, failed, or never started.
 */
export type UnitBatchOutcome =
    | { k: 'ok', flushed: boolean }
    | { k: 'exists' }
    | { k: 'error', message: string }
    | { k: 'skipped' }

/**
 * What the Tauri shell's process-wide generation gate offers. A page registers once
 * and presents the generation it was issued on every decisive call; the native side
 * refuses a call whose generation is not the current one before it touches the disk,
 * so a write of a page that died cannot land after a newer page registered.
 *
 * `registerPage` issues the generation; `writeTop` and `removeTop` are the decisive calls: each resolves only after the target holds the new bytes (or
 * the keys are removed) under the native gate lock. Failures:
 * - `StoreStaleGenerationError`: refused, nothing applied.
 * - `StoreRegistrationTimeoutError` (`registerPage`): no generation was issued.
 * - `StoreInvalidKeyError`: the key is not one the gate may change; nothing applied.
 * - any other rejection may have been applied: the caller reads back.
 * Only `store2-commit` and `store2-fence` are written, and only `store2/` keys and
 * `store2-fence` are removed; the commit key is never removed.
 */
export interface PageGateOperations {
    /** Issues the next generation (always above 0). Waits, bounded, for a decisive write still in flight. */
    registerPage(): Promise<number>

    /** Replaces the whole value of `key` under `generation`; `flushed` reports the directory flush as `write` does. */
    writeTop(generation: number, key: string, bytes: Uint8Array): Promise<WriteResult>

    /**
     * Removes `keys` under one hold of the gate, an absent key counting as removed.
     * Resolves when every key is removed; otherwise rejects with a
     * `StoreDeleteManyError` that reports each key (`removed` or `failed`).
     */
    removeTop(generation: number, keys: readonly string[]): Promise<void>
}

/**
 * A key whose version is only compared. It is never written, removed or bumped
 * by the request that names it. A key that is absent, or was retired, compares
 * as version 0 and so fails for any version of 1 or more.
 */
export interface CheckOnlyEntry {
    key: string
    version: StoreVersion
}

/** What the server's guarded routes can do. `pieces` says the server takes chunked uploads and ranged reads of asset keys. */
export interface GuardedCapabilities {
    checkOnly: boolean
    retire: boolean
    pieces: boolean
}

/**
 * Every call is fail-closed on its own: the server must answer with its marker,
 * a numeric revision and an echo of exactly the checks the call sent, otherwise
 * the call rejects with `ServerLacksCapabilityError` (`mayHaveApplied` says
 * whether the request may have run). `probe` exists only so a page can park
 * with a clear message at boot and at the start of a clean-up pass; it is not
 * what makes a call safe.
 *
 * Failures:
 * - `StoreVersionConflictError` names the key that did not match (a written or
 *   removed key, or a check-only key) with its `currentVersion`; nothing was
 *   changed.
 * - `ServerLacksCapabilityError`: see above.
 * - `StoreCheckListTooLongError`: more check-only keys than a request holds. Never
 *   retried as it is.
 * - `NodeHttpError` (Node adapter): any other status. A 5xx, or a status from an
 *   intermediary, after the request was sent may have applied; handle it like
 *   `StoreOutcomeUnknownError`. A 400, 401, 403 or 429 applied nothing (a refused
 *   count list is a `ServerLacksCapabilityError`, not this).
 * - `StoreOutcomeUnknownError`: the connection failed after the request was
 *   sent. Re-read the commit key before anything; a collection pass is abandoned.
 * - `StoreInvalidKeyError` and `StoreInvalidConditionError`, before any request.
 */
export interface GuardedOperations {
    /** Asks the server for its capabilities. Not cached (the Node store records `pieces` from each answer); rejects with `ServerLacksCapabilityError` unless the answer has the marker and the three booleans. */
    probe(): Promise<GuardedCapabilities>

    /** The server's clock in milliseconds, from a guarded no-store `caps` request. Optional and Node only. Rejects with `ServerLacksCapabilityError` unless the answer has the marker and a non-negative safe integer `now`; the page's own clock is never a substitute. */
    serverNow?(): Promise<number>

    /** `write`, with `checkOnly` compared in the same step. */
    writeChecked(key: string, bytes: Uint8Array, condition: StoreCondition, checkOnly: readonly CheckOnlyEntry[]): Promise<WriteResult>

    /** One request that removes `entries` when every `checkOnly` entry still matches. The caller sizes the batch. */
    removeChecked(entries: readonly DeleteEntry[], checkOnly: readonly CheckOnlyEntry[]): Promise<void>

    /**
     * Like `removeChecked`, and the removed keys are also forgotten by the
     * server: afterwards each reads as version 0 and its name must never be
     * written again. For garbage collection only: every key must be under the
     * A-lite prefix and at least one check-only entry (the commit key) is
     * required; otherwise it rejects before any request.
     */
    retireChecked(entries: readonly DeleteEntry[], checkOnly: readonly CheckOnlyEntry[]): Promise<void>
}
