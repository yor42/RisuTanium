// The library thumbnail of a character: a 3:4 centre crop of a chosen image, shrunk to at most 480 x 640 and encoded as a
// JPEG of at most 200 KB. The bytes are stored through `saveAsset` and only the returned `assets/` key reaches the meta, so
// a thumbnail is never an inline URL (`data:` or `blob:`) and a failed save writes nothing.
//
// Canvas, decode, save and notices are injectable (`ThumbDeps`, `PickThumbDeps`); the defaults are the page's own.

import { alertError, alertNormal } from './alert'
import { language } from '../lang'
import { decode, type Decoded } from './chatCardImage'
import { announceCharMetaUnreadable } from './characterMetaNotice'
import { charMetaIndex, setThumb, setThumbAfterSave, type CharMetaHost, type CharMetaWrite } from './characterMeta'
import { saveAsset } from './globalApi.svelte'
import { DBState } from './stores.svelte'

export const THUMB_MAX_WIDTH = 480
export const THUMB_MAX_HEIGHT = 640
export const THUMB_MAX_BYTES = 200 * 1024
/** JPEG qualities tried in order; the first result within `THUMB_MAX_BYTES` wins. */
export const THUMB_QUALITIES: readonly number[] = [0.82, 0.74, 0.66, 0.58, 0.5, 0.42]
const THUMB_RATIO = 3 / 4

export interface ThumbCrop {
    /** The source rectangle: a centred 3:4 region of the image. */
    sx: number
    sy: number
    sw: number
    sh: number
    /** The output size. */
    dw: number
    dh: number
}

/** The 3:4 centre crop of a `width` x `height` image, shrunk to fit 480 x 640 and never enlarged; null for an empty image. */
export function planThumbCrop(width: number, height: number): ThumbCrop | null {
    if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
        return null
    }
    let sw = width
    let sh = height
    if (width / height > THUMB_RATIO) {
        sw = Math.max(1, Math.floor(height * THUMB_RATIO))
    } else {
        sh = Math.max(1, Math.floor(width / THUMB_RATIO))
    }
    const scale = Math.min(1, THUMB_MAX_WIDTH / sw, THUMB_MAX_HEIGHT / sh)
    return {
        sx: Math.floor((width - sw) / 2),
        sy: Math.floor((height - sh) / 2),
        sw,
        sh,
        dw: Math.max(1, Math.round(sw * scale)),
        dh: Math.max(1, Math.round(sh * scale)),
    }
}

export interface ThumbDeps {
    decode(blob: Blob, signal: AbortSignal): Promise<Decoded | null>
    /** Draws the crop of `source` on a white canvas and encodes it as a JPEG at `quality`; null when the encode gave nothing. */
    encodeJpeg(source: CanvasImageSource, crop: ThumbCrop, quality: number): Promise<Uint8Array | null>
}

async function canvasEncodeJpeg(source: CanvasImageSource, crop: ThumbCrop, quality: number): Promise<Uint8Array | null> {
    const canvas = document.createElement('canvas')
    canvas.width = crop.dw
    canvas.height = crop.dh
    try {
        const context = canvas.getContext('2d')
        if (!context) {
            return null
        }
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, crop.dw, crop.dh)
        context.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.dw, crop.dh)
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (blob === null || blob.size === 0 || blob.type !== 'image/jpeg') {
            return null
        }
        return new Uint8Array(await blob.arrayBuffer())
    } finally {
        canvas.width = 0
        canvas.height = 0
    }
}

export const pageThumbDeps: ThumbDeps = { decode, encodeJpeg: canvasEncodeJpeg }

/**
 * Decodes `file`, crops and encodes it. Null for an undecodable or aborted file, a null encode, or a result that is still
 * above `THUMB_MAX_BYTES` at the lowest quality. The decoded image is released on every path.
 */
export async function renderLibraryThumb(file: Blob, deps: ThumbDeps, signal: AbortSignal): Promise<Uint8Array | null> {
    let decoded: Decoded | null = null
    try {
        decoded = await deps.decode(file, signal)
        if (decoded === null || signal.aborted) {
            return null
        }
        const crop = planThumbCrop(decoded.width, decoded.height)
        if (crop === null) {
            return null
        }
        for (const quality of THUMB_QUALITIES) {
            const bytes = await deps.encodeJpeg(decoded.source, crop, quality)
            if (bytes === null || signal.aborted) {
                return null
            }
            if (bytes.byteLength <= THUMB_MAX_BYTES) {
                return bytes
            }
        }
        return null
    } catch {
        return null
    } finally {
        decoded?.release()
    }
}

export type PickThumbResult = CharMetaWrite | 'unusable' | 'failed'

export interface PickThumbDeps extends ThumbDeps {
    /** The reactive host, read at each use so readability and the slot check are decided at the moment of the write. */
    host(): CharMetaHost
    save(bytes: Uint8Array): Promise<string>
    announceUnreadable(): void
    announceUnusable(): void
    reportError(error: unknown): void
}

export const pagePickDeps: PickThumbDeps = {
    ...pageThumbDeps,
    host: () => DBState.db,
    save: (bytes) => saveAsset(bytes, '', 'thumb.jpg'),
    announceUnreadable: announceCharMetaUnreadable,
    announceUnusable: () => alertNormal(language.charThumbUnusable),
    reportError: (error) => alertError(error instanceof Error ? error : String(error)),
}

/**
 * Renders `file` and stores it as the library thumbnail of `chaId`. An unreadable meta announces once before anything is
 * rendered. An unusable file shows one notice. A rejected save writes nothing and goes to the error path. An aborted run
 * writes nothing and shows nothing. 'gone' is silent: the asset the save wrote is unreferenced and the sweep collects it.
 */
export async function pickLibraryThumbnail(chaId: string, file: Blob, deps: PickThumbDeps = pagePickDeps, signal: AbortSignal = new AbortController().signal): Promise<PickThumbResult> {
    if (charMetaIndex(deps.host()).kind === 'unreadable') {
        deps.announceUnreadable()
        return 'unreadable'
    }
    const bytes = await renderLibraryThumb(file, deps, signal)
    if (signal.aborted) {
        return 'failed'
    }
    if (bytes === null) {
        deps.announceUnusable()
        return 'unusable'
    }
    let result: CharMetaWrite
    try {
        result = await setThumbAfterSave(deps.host, chaId, () => deps.save(bytes))
    } catch (error) {
        deps.reportError(error)
        return 'failed'
    }
    if (result === 'unreadable') {
        deps.announceUnreadable()
    }
    return result
}

/** Removes the library thumbnail of `chaId`; the avatar shows again. An unreadable meta announces once. */
export function clearLibraryThumbnail(chaId: string, host: () => CharMetaHost = () => DBState.db, announceUnreadable: () => void = announceCharMetaUnreadable): CharMetaWrite {
    const result = setThumb(host(), chaId, null)
    if (result === 'unreadable') {
        announceUnreadable()
    }
    return result
}
