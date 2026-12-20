import { decode as decodeImage, type Decoded } from '../../../chatCardImage'
import { CARD_IMAGE_MAX_SOURCE_BYTES } from '../../../chatCardReadGate'
import { saveAsset } from '../../../globalApi.svelte'
import { canvasToBytes } from '../../../media/canvasEncode'
import { classifyImage } from '../../../media/imageClass'
import { countAnimationFrames, gifFirstFrameExtent, readImageSize, type ImageSize } from '../../../media/imageHeader'
import { fitWithin } from '../../../media/portraitDisplay'
import {
    precheckAssistantIcon,
    precheckAssistantStateImage,
    setAssistantIcon,
    setAssistantStateImage,
    type AssistantImageRefusal,
    type AssistantImageWrite,
} from './assistantStore'

/**
 * Turns a picked file into the bytes of an assistant's icon or state image, stores them as an asset and records the key.
 *
 * A still source is fitted and re-encoded to the slot's side and byte caps. An animated source (GIF, APNG, animated WebP) that
 * fits the slot's side, byte and frame-pixel caps is stored as its original bytes and never drawn; one that does not is
 * refused when downscaling would need every frame (APNG, WebP) and stored as its first frame when it is a GIF.
 *
 * No source is decoded unless its header size passes the pixel cap (for a GIF, the larger of its screen and its first frame's
 * rectangle; a GIF with no frame descriptor in the header probe is unsupported), and no animated file is read whole or decoded unless it
 * passes the side and byte caps. Preparation runs one file at a time, and a failed one never blocks the next.
 */

export type AssistantImageSlot = 'icon' | 'state'
export type AssistantImageExt = 'png' | 'jpg' | 'gif' | 'webp'
export type PrepRefusal = 'source-too-large' | 'unsupported' | 'too-many-pixels' | 'animated-too-large' | 'undecodable' | 'aborted'
export type PreparedImage = { ok: true, bytes: Uint8Array, ext: AssistantImageExt, animated: boolean } | { ok: false, reason: PrepRefusal }

export interface DrawnImage {
    /** True when every pixel is fully opaque, so a JPEG loses nothing. */
    opaque: boolean
    encode(type: 'image/png' | 'image/jpeg', quality?: number): Uint8Array | null
    release(): void
}

export interface AssistantImageDeps {
    decode(blob: Blob, signal: AbortSignal): Promise<Decoded | null>
    draw(source: CanvasImageSource, width: number, height: number): DrawnImage | null
    save(bytes: Uint8Array, ext: AssistantImageExt): Promise<string>
}

export const SOURCE_MAX_BYTES = CARD_IMAGE_MAX_SOURCE_BYTES
export const HEADER_PROBE_BYTES = 1024 * 1024
export const SOURCE_MAX_PIXELS = 4096 * 4096
export const ICON_MAX_SIDE = 256
export const ICON_MAX_BYTES = 128 * 1024
export const STATE_MAX_SIDE = 1024
export const STATE_MAX_BYTES = 1280 * 1024
export const ANIMATED_ICON_MAX_BYTES = 1024 * 1024
export const ANIMATED_STATE_MAX_BYTES = 4 * 1024 * 1024
export const ANIMATED_ICON_MAX_FRAME_PIXELS = 4 * 1024 * 1024
export const ANIMATED_STATE_MAX_FRAME_PIXELS = 16 * 1024 * 1024
const SCALE_STEPS = [1, 0.75, 0.5]
const JPEG_QUALITIES = [0.86, 0.76, 0.66]

interface SlotLimits {
    side: number
    stillBytes: number
    animatedBytes: number
    animatedFramePixels: number
}

const SLOT_LIMITS: Record<AssistantImageSlot, SlotLimits> = {
    icon: { side: ICON_MAX_SIDE, stillBytes: ICON_MAX_BYTES, animatedBytes: ANIMATED_ICON_MAX_BYTES, animatedFramePixels: ANIMATED_ICON_MAX_FRAME_PIXELS },
    state: { side: STATE_MAX_SIDE, stillBytes: STATE_MAX_BYTES, animatedBytes: ANIMATED_STATE_MAX_BYTES, animatedFramePixels: ANIMATED_STATE_MAX_FRAME_PIXELS },
}

function drawOnCanvas(source: CanvasImageSource, width: number, height: number): DrawnImage | null {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const release = () => {
        canvas.width = 0
        canvas.height = 0
    }
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context === null) {
        release()
        return null
    }
    try {
        context.imageSmoothingQuality = 'high'
        context.drawImage(source, 0, 0, width, height)
        const pixels = context.getImageData(0, 0, width, height).data
        let opaque = true
        for (let at = 3; at < pixels.length; at += 4) {
            if (pixels[at] !== 255) {
                opaque = false
                break
            }
        }
        return { opaque, encode: (type, quality) => canvasToBytes(canvas, type, quality), release }
    }
    catch (error) {
        release()
        throw error
    }
}

/** The page's decoder, canvas and asset store. */
export const defaultAssistantImageDeps: AssistantImageDeps = {
    decode: (blob, signal) => decodeImage(blob, signal),
    draw: drawOnCanvas,
    save: (bytes, ext) => saveAsset(bytes, '', `assistant.${ext}`),
}

let queue: Promise<unknown> = Promise.resolve()

/** Runs `job` after every earlier job has settled, whatever way it settled; the next job never waits on a stuck chain of rejections. */
function serialized<T>(job: () => Promise<T>): Promise<T> {
    const result = queue.then(job)
    queue = result.catch(() => undefined)
    return result
}

function refuse(reason: PrepRefusal): { ok: false, reason: PrepRefusal } {
    return { ok: false, reason }
}

async function readBytes(blob: Blob): Promise<Uint8Array> {
    return new Uint8Array(await blob.arrayBuffer())
}

function extOfAnimated(format: ImageSize['format']): AssistantImageExt {
    return format === 'gif' ? 'gif' : format === 'webp' ? 'webp' : 'png'
}

/** Whether an animated source may be stored as it is: side and byte caps first, then (after reading it whole) the frame-pixel cap. */
async function animatedPassthroughBytes(file: Blob, size: ImageSize, limits: SlotLimits): Promise<Uint8Array | null> {
    if (Math.max(size.width, size.height) > limits.side || file.size > limits.animatedBytes) {
        return null
    }
    const whole = await readBytes(file)
    const frames = size.format === 'jpeg' ? null : countAnimationFrames(whole, size.format)
    return frames !== null && size.width * size.height * frames <= limits.animatedFramePixels ? whole : null
}

async function prepareAnimated(file: Blob, whole: Uint8Array, size: ImageSize, deps: AssistantImageDeps, signal: AbortSignal): Promise<PreparedImage> {
    const decoded = await deps.decode(file, signal)
    if (decoded === null) {
        return refuse(signal.aborted ? 'aborted' : 'undecodable')
    }
    try {
        const same = decoded.width === size.width && decoded.height === size.height
        const swapped = decoded.width === size.height && decoded.height === size.width
        if (!same && !swapped) {
            return refuse('undecodable')
        }
        return { ok: true, bytes: whole, ext: extOfAnimated(size.format), animated: true }
    }
    finally {
        decoded.release()
    }
}

async function prepareStill(file: Blob, limits: SlotLimits, deps: AssistantImageDeps, signal: AbortSignal): Promise<PreparedImage> {
    const decoded = await deps.decode(file, signal)
    if (decoded === null) {
        return refuse(signal.aborted ? 'aborted' : 'undecodable')
    }
    try {
        const { width, height } = decoded
        if (!(width > 0) || !(height > 0)) {
            return refuse('undecodable')
        }
        if (width * height > SOURCE_MAX_PIXELS) {
            return refuse('too-many-pixels')
        }
        const target = fitWithin(width, height, limits.side) ?? { w: width, h: height }
        for (const scale of SCALE_STEPS) {
            if (signal.aborted) {
                return refuse('aborted')
            }
            const drawn = deps.draw(decoded.source, Math.max(1, Math.round(target.w * scale)), Math.max(1, Math.round(target.h * scale)))
            if (drawn === null) {
                return refuse('undecodable')
            }
            try {
                const attempts: Array<{ type: 'image/png' | 'image/jpeg', quality?: number, ext: AssistantImageExt }> = !drawn.opaque
                    ? [{ type: 'image/png', ext: 'png' }]
                    : (scale === 1 ? JPEG_QUALITIES : JPEG_QUALITIES.slice(-1)).map((quality) => ({ type: 'image/jpeg' as const, quality, ext: 'jpg' as const }))
                for (const attempt of attempts) {
                    const bytes = drawn.encode(attempt.type, attempt.quality)
                    if (bytes !== null && bytes.length <= limits.stillBytes) {
                        return { ok: true, bytes, ext: attempt.ext, animated: false }
                    }
                }
            }
            finally {
                drawn.release()
            }
        }
        return refuse('undecodable')
    }
    finally {
        decoded.release()
    }
}

async function prepare(file: Blob, slot: AssistantImageSlot, deps: AssistantImageDeps, signal: AbortSignal): Promise<PreparedImage> {
    const limits = SLOT_LIMITS[slot]
    if (signal.aborted) {
        return refuse('aborted')
    }
    if (file.size > SOURCE_MAX_BYTES) {
        return refuse('source-too-large')
    }
    const head = await readBytes(file.slice(0, HEADER_PROBE_BYTES))
    const size = readImageSize(head)
    if (size === null) {
        return refuse('unsupported')
    }
    // A decoder may widen a GIF to its first frame's rectangle, so that rectangle is what the pixel cap must see.
    const extent = size.format === 'gif' ? gifFirstFrameExtent(head) : size
    if (extent === null) {
        return refuse('unsupported')
    }
    if (Math.max(size.width * size.height, extent.width * extent.height) > SOURCE_MAX_PIXELS) {
        return refuse('too-many-pixels')
    }
    if (classifyImage(head, head.length === file.size).kind === 'animated') {
        const whole = await animatedPassthroughBytes(file, size, limits)
        if (whole !== null) {
            return await prepareAnimated(file, whole, size, deps, signal)
        }
        if (size.format !== 'gif') {
            return refuse('animated-too-large')
        }
    }
    return await prepareStill(file, limits, deps, signal)
}

/**
 * The bytes and extension to store for `file` in `slot`, or the reason it was refused. One file is prepared at a time; a read
 * or decode that throws is a refusal (`'undecodable'`, or `'aborted'` when `signal` fired), never a stuck queue.
 */
export function prepareAssistantImage(file: Blob, slot: AssistantImageSlot, deps: AssistantImageDeps, signal: AbortSignal): Promise<PreparedImage> {
    return serialized(async () => {
        try {
            return await prepare(file, slot, deps, signal)
        }
        catch {
            return refuse(signal.aborted ? 'aborted' : 'undecodable')
        }
    })
}

export type AssistantImagePick =
    | { ok: true, id: string }
    | { ok: false, reason: AssistantImageRefusal | PrepRefusal | 'save-failed', error?: unknown }

async function pick(
    slot: AssistantImageSlot,
    file: Blob,
    deps: AssistantImageDeps,
    signal: AbortSignal,
    precheck: () => AssistantImageRefusal | null,
    record: (key: string) => AssistantImageWrite,
): Promise<AssistantImagePick> {
    const early = precheck()
    if (early !== null) {
        return { ok: false, reason: early }
    }
    const prepared = await prepareAssistantImage(file, slot, deps, signal)
    if (prepared.ok === false) {
        return { ok: false, reason: prepared.reason }
    }
    let key: string
    try {
        key = await deps.save(prepared.bytes, prepared.ext)
    }
    catch (error) {
        return { ok: false, reason: 'save-failed', error }
    }
    if (signal.aborted) {
        // The saved bytes stay for the sweep; this pick adds no reference to them.
        return { ok: false, reason: 'aborted' }
    }
    // The setter reads the live list now, after the save, so an edit made while the save ran survives and a delete refuses.
    return record(key)
}

/** Prepares `file`, stores it and records it as the assistant's icon. Nothing is written when any step before the store fails. */
export function pickAssistantIcon(id: string, file: Blob, deps: AssistantImageDeps = defaultAssistantImageDeps, signal: AbortSignal = new AbortController().signal): Promise<AssistantImagePick> {
    return pick('icon', file, deps, signal, () => precheckAssistantIcon(id), (key) => setAssistantIcon(id, key))
}

/** Prepares `file`, stores it and records it as the assistant's image for state `name`. */
export function pickAssistantStateImage(id: string, name: string, file: Blob, deps: AssistantImageDeps = defaultAssistantImageDeps, signal: AbortSignal = new AbortController().signal): Promise<AssistantImagePick> {
    return pick('state', file, deps, signal, () => precheckAssistantStateImage(id, name), (key) => setAssistantStateImage(id, name, key))
}
