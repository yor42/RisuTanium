import { v4 as uuidv4 } from 'uuid'
import { ASSET_PIECE_SAVE_MIN_BYTES } from '../assetHash'
import { beginChokePoint } from '../process/memory/busyActions'
import { bytesToBase64 } from './tauriByteTransport'
import { disablePickedSet, pickedNativeCandidate, readFileWindows } from './pickedNativeSource'
import type { ByteStore, NativeFillTimings, PieceWriter } from './store/contract'

/**
 * The native route of `saveAssetFromBlob`: the native side copies a picked file from its own link into the writer's
 * temporary file and hashes it there, so the page never reads or sends the file's bytes. The page names the link only
 * after the checks of `pickedNativeSource`, and the native side checks the size and eight sampled windows of the file
 * against the page's own `File` before it copies a byte.
 *
 * Every failure but a full disk leaves the save to the page route, silently: the temporary file is removed and the
 * pick's remaining files take the page route too. A full disk is the user's to hear about, and the page route would
 * only fail the same way.
 */

export interface NativeSaveDeps {
    /** Records the key as written this page load and settles a deletion that is still running; runs before `finish`. */
    note(key: string): Promise<void>
    /** The key every asset route stores a value under, built from the lowercase hex SHA-256 of the stored bytes. */
    keyFor(digestHex: string, fileName: string): string
    store: ByteStore
    /** The error a full disk ends the save with; `detail` is the native side's own text. */
    storageFullError(detail: string): Error
}

export type NativeSaveResult =
    | { kind: 'saved', key: string, timings: NativeFillTimings }
    | { kind: 'fallback', reason: string }

const DIGEST = /^[0-9a-f]{64}$/

function fallback(reason: string): NativeSaveResult {
    // Builds strip console output, so the meter is the readable record of the reason.
    console.warn(`native asset save fell back to the page route: ${reason}`)
    return { kind: 'fallback', reason }
}

/**
 * Tries to save `file` natively. Resolves `saved` with the key, or `fallback` with the reason (the caller continues on
 * the page route for this file), or throws for a full disk and for an error of `note`.
 */
export async function attemptNativeSave(file: File, fileName: string, deps: NativeSaveDeps): Promise<NativeSaveResult> {
    // A file below the piece-save threshold is read whole by the page: its link is never sent anywhere.
    if (file.size < ASSET_PIECE_SAVE_MIN_BYTES) {
        return fallback('belowThreshold')
    }
    const picked = await pickedNativeCandidate(file)
    if (picked.kind === 'none') {
        return fallback(picked.reason)
    }
    const endInFlight = beginChokePoint('asset')
    let writer: PieceWriter | null = null
    try {
        if (deps.store.openWriter === undefined) {
            return fallback('noWriter')
        }
        writer = deps.store.openWriter(`assets/incoming-${uuidv4()}`)
        if (writer.fillFromNative === undefined) {
            return fallback('noFill')
        }
        let windows: { offset: number, data: string }[]
        try {
            windows = (await readFileWindows(file)).map((window) => ({ offset: window.offset, data: bytesToBase64(window.bytes) }))
        } catch {
            // The page route reads the same file and reports a read failure as it always did.
            await writer.abort()
            return fallback('windows')
        }
        let answer: Awaited<ReturnType<NonNullable<PieceWriter['fillFromNative']>>>
        try {
            answer = await writer.fillFromNative({ uri: picked.uri, size: file.size, windows })
        } catch (error) {
            // Chunk 0 failed (the temp was never created) or the writer refused the call: nothing was filled.
            await writer.abort()
            return fallback(`chunk0: ${error instanceof Error ? error.message : String(error)}`)
        }
        if (answer.kind === 'failed') {
            disablePickedSet(file)
            await writer.abort()
            if (answer.status === 'storageFull') {
                throw deps.storageFullError(answer.detail)
            }
            return fallback(answer.status)
        }
        if (answer.length !== file.size || !DIGEST.test(answer.digest)) {
            disablePickedSet(file)
            await writer.abort()
            return fallback('malformed')
        }
        const key = deps.keyFor(answer.digest, fileName)
        // After the digest is known and before the call that decides between the rename and the discard, so a sweep
        // never takes the key from under it.
        await deps.note(key)
        try {
            await writer.finish(key)
        } catch {
            disablePickedSet(file)
            await writer.abort()
            return fallback('finish')
        }
        return { kind: 'saved', key, timings: answer.timings }
    } catch (error) {
        await writer?.abort()
        throw error
    } finally {
        endInFlight()
    }
}
