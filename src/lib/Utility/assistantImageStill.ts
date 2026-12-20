/**
 * Draws the still frame of an image into a canvas. An animated source (GIF, APNG, animated WebP) draws its default frame, so
 * a still view never runs the animation. Decodes run one at a time so at most one full decode is in memory at once, and the
 * decoder's source is dropped as soon as the frame is drawn.
 */

let queue: Promise<unknown> = Promise.resolve()

/** The size, in canvas pixels, of `natural` contained in a `box` CSS-pixel square at `dpr`, never above the natural size. */
export function stillCanvasSize(natural: { width: number, height: number }, box: number, dpr: number): { width: number, height: number } {
    const side = Math.max(1, box * Math.max(1, dpr))
    const scale = Math.min(1, side / Math.max(natural.width, natural.height, 1))
    return {
        width: Math.max(1, Math.round(natural.width * scale)),
        height: Math.max(1, Math.round(natural.height * scale)),
    }
}

async function drawNow(src: string, canvas: HTMLCanvasElement, boxCss: number, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) {
        return false
    }
    const image = new Image()
    try {
        image.src = src
        await image.decode()
        if (signal.aborted) {
            return false
        }
        const natural = { width: image.naturalWidth, height: image.naturalHeight }
        if (natural.width <= 0 || natural.height <= 0) {
            return false
        }
        const size = stillCanvasSize(natural, boxCss, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1)
        const context = canvas.getContext('2d')
        if (context === null) {
            return false
        }
        canvas.width = size.width
        canvas.height = size.height
        context.drawImage(image, 0, 0, size.width, size.height)
        return true
    }
    catch {
        return false
    }
    finally {
        image.src = ''
    }
}

/** Draws `src`'s still frame into `canvas`, fitted inside a `boxCss` square; false on any failure, abort or a missing 2d context. */
export function drawStillFrame(src: string, canvas: HTMLCanvasElement, boxCss: number, signal: AbortSignal): Promise<boolean> {
    const run = queue.then(() => drawNow(src, canvas, boxCss, signal))
    queue = run.catch(() => false)
    return run
}
