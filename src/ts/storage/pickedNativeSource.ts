import { importPickArm, importPickTakeAll } from '../android/hostBridge'
import { ASSET_PIECE_SAVE_MIN_BYTES } from '../assetHash'

/**
 * The files of one picker use, tied to the links the host captured for the same use. A file picked through an opted-in
 * picker is registered here; a save may then ask for the link of its own file (`pickedNativeCandidate`) and let the
 * native fill copy from it. Nothing here opens a link: a link is only ever handed to a save after the checks below.
 *
 * Rules:
 * - The set holds every file the chooser returned, in the chooser's order, before the extension filter, because the
 *   host's links are in that order and count.
 * - The links are taken once per set (`importPickTakeAll` is one-shot) and shared by every save of the set.
 * - A set whose link count differs from its file count is never trusted: every file of it takes the page route.
 * - Files of the pick that are at least `ASSET_PIECE_SAVE_MIN_BYTES` large, of equal size and equal at the sampled
 *   windows cannot be told apart by the native check, so neither of such a pair is filled natively.
 * - After the first native failure of a set (`disablePickedSet`), later saves of the set take the page route. A fill
 *   that is already running is never stopped by it.
 */

/** Why a picked file takes the page route instead of a native fill. */
export type PickedMissReason = 'noCandidate' | 'countMismatch' | 'lookalike' | 'disabled'

export type PickedCandidate =
    | { kind: 'candidate', uri: string }
    | { kind: 'none', reason: PickedMissReason }

interface PickedResolution {
    /** The links in the chooser's order; `null` when the host gave none or a different count. */
    uris: readonly string[] | null
    miss: PickedMissReason
    /** Indexes of the files that have an equal-size, equal-window sibling in the pick. */
    lookalike: ReadonlySet<number>
}

interface PickedSet {
    token: string
    files: readonly File[]
    resolution: Promise<PickedResolution> | null
    disabled: boolean
}

const sets = new WeakMap<File, PickedSet>()

/** The bytes of one sampled window of a file. */
export interface FileWindow {
    offset: number
    bytes: Uint8Array
}

/** Every sampled window of `file` (`sampleOffsets`: up to 8, each 1 to 4096 bytes and inside the file), read from the file. */
export async function readFileWindows(file: File): Promise<FileWindow[]> {
    const { sampleOffsets } = await import('../drive/nativeImport')
    return await Promise.all(sampleOffsets(file.size).map(async (offset) => ({
        offset,
        bytes: new Uint8Array(await file.slice(offset, Math.min(offset + 4096, file.size)).arrayBuffer()),
    })))
}

function sameWindows(left: readonly FileWindow[], right: readonly FileWindow[]): boolean {
    if (left.length !== right.length) {
        return false
    }
    return left.every((window, index) => {
        const other = right[index]
        return window.offset === other.offset
            && window.bytes.length === other.bytes.length
            && window.bytes.every((byte, at) => byte === other.bytes[at])
    })
}

async function lookalikeIndexes(files: readonly File[]): Promise<Set<number>> {
    const bySize = new Map<number, number[]>()
    files.forEach((file, index) => {
        if (file.size >= ASSET_PIECE_SAVE_MIN_BYTES) {
            bySize.set(file.size, [...(bySize.get(file.size) ?? []), index])
        }
    })
    const excluded = new Set<number>()
    for (const group of bySize.values()) {
        if (group.length < 2) {
            continue
        }
        try {
            const windows = await Promise.all(group.map((index) => readFileWindows(files[index])))
            for (let first = 0; first < group.length; first++) {
                for (let second = first + 1; second < group.length; second++) {
                    if (sameWindows(windows[first], windows[second])) {
                        excluded.add(group[first])
                        excluded.add(group[second])
                    }
                }
            }
        } catch {
            // A file that cannot be read for the comparison cannot be vouched for either.
            group.forEach((index) => excluded.add(index))
        }
    }
    return excluded
}

async function resolveSet(set: PickedSet): Promise<PickedResolution> {
    const uris = await importPickTakeAll(set.token)
    if (uris.length === 0) {
        return { uris: null, miss: 'noCandidate', lookalike: new Set() }
    }
    if (uris.length !== set.files.length) {
        return { uris: null, miss: 'countMismatch', lookalike: new Set() }
    }
    return { uris, miss: 'noCandidate', lookalike: await lookalikeIndexes(set.files) }
}

/**
 * Arms the host's capture of the next chooser launch with a fresh 128-bit token (32 lowercase hex characters) and
 * returns the token, or null when the host cannot capture. Synchronous: the picker opens in the caller's own turn after it.
 */
export function armPickedSource(): string | null {
    const draw = new Uint8Array(16)
    globalThis.crypto.getRandomValues(draw)
    const token = Array.from(draw, (byte) => byte.toString(16).padStart(2, '0')).join('')
    return importPickArm(token) ? token : null
}

/** Registers the files of one pick (all of them, in the chooser's order) with the token the host was armed with. */
export function registerPickedFiles(token: string, files: readonly File[]): void {
    const set: PickedSet = { token, files: [...files], resolution: null, disabled: false }
    for (const file of files) {
        sets.set(file, set)
    }
}

/** Whether `blob` is a file registered by an opted-in picker. */
export function isPickedFile(blob: Blob): blob is File {
    return typeof File !== 'undefined' && blob instanceof File && sets.has(blob)
}

/**
 * The link for `file`, or why it has none. The set's links are taken from the host once, whichever save asks first, and
 * every concurrent save of the set shares that one answer.
 */
export async function pickedNativeCandidate(file: File): Promise<PickedCandidate> {
    const set = sets.get(file)
    if (set === undefined) {
        return { kind: 'none', reason: 'noCandidate' }
    }
    if (set.disabled) {
        return { kind: 'none', reason: 'disabled' }
    }
    set.resolution ??= resolveSet(set)
    const resolution = await set.resolution
    if (set.disabled) {
        return { kind: 'none', reason: 'disabled' }
    }
    if (resolution.uris === null) {
        return { kind: 'none', reason: resolution.miss }
    }
    const index = set.files.indexOf(file)
    if (index < 0 || index >= resolution.uris.length) {
        return { kind: 'none', reason: 'noCandidate' }
    }
    if (resolution.lookalike.has(index)) {
        return { kind: 'none', reason: 'lookalike' }
    }
    return { kind: 'candidate', uri: resolution.uris[index] }
}

/** Marks the set of `file` as failed: later saves of the pick take the page route; a fill already running goes on. */
export function disablePickedSet(file: File): void {
    const set = sets.get(file)
    if (set !== undefined) {
        set.disabled = true
    }
}
