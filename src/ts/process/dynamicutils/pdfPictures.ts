/**
 * Pages of a PDF as pictures, for a scanned PDF or a page a model asks to see. It runs under the rules of the text read
 * (`runPdfJob`): a worker of its own, the time limit and Stop. A page's size is capped before its canvas is made.
 */
import { base64Of, PICTURE_SEND_BYTES } from './pictureFile'
import type { PageSurface, PageSurfaceMaker } from './pictureCodec'
import { runPdfJob, type PdfEngine, type PdfFailure, type PdfRenderTask } from './pdfText'

/** The most pages one read shows. */
export const PDF_PICTURE_PAGES = 3
/** The most pixels of one page picture, also when the setting keeps pictures as they are. */
const PAGE_PIXEL_LIMIT = 2048 * 2048
/** The longest side of one page picture. */
const PAGE_SIDE_LIMIT = 8000
/** A small page is scaled up at most this much. */
const PAGE_SCALE_LIMIT = 4
/** pdfjs leaves out a picture inside a page that claims more pixels than this. */
const PDF_IMAGE_PIXEL_LIMIT = 64 * 1000 * 1000

export interface PdfPagePicture { number: number, mimeType: 'image/jpeg', data: string }

export type PdfPictures =
    | { ok: true, pages: PdfPagePicture[], total: number }
    | { ok: false, code: 'pdf-no-page', total: number }
    | { ok: false, code: Exclude<PdfFailure, 'pdf-no-text'> }

export interface PdfPictureOptions {
    maxPixels: number
    surface: PageSurfaceMaker
    signal?: AbortSignal
    engine?: PdfEngine
    timeLimitMs?: number
}

/** Renders up to `PDF_PICTURE_PAGES` pages from page `first` (1 or more). Never throws. */
export async function renderPdfPages(bytes: Uint8Array, first: number, options: PdfPictureOptions): Promise<PdfPictures> {
    const { surface: makeSurface, signal, engine, timeLimitMs } = options
    const maxPixels = Math.min(options.maxPixels, PAGE_PIXEL_LIMIT)
    const pages: PdfPagePicture[] = []
    let total = 0
    const live: { task: PdfRenderTask | null, surface: PageSurface | null } = { task: null, surface: null }
    const outcome = await runPdfJob(bytes, { signal, engine, timeLimitMs, maxImageSize: PDF_IMAGE_PIXEL_LIMIT }, async (document, over) => {
        total = document.numPages
        for (let number = first; number <= total && number < first + PDF_PICTURE_PAGES && !over(); number++) {
            const page = await document.getPage(number)
            if (over()) {
                return
            }
            if (!page.getViewport || !page.render) {
                throw new Error('This page cannot be drawn.')
            }
            const size = page.getViewport({ scale: 1 })
            const scale = Math.min(PAGE_SCALE_LIMIT, Math.sqrt(maxPixels / (size.width * size.height)), PAGE_SIDE_LIMIT / Math.max(size.width, size.height))
            if (!(scale > 0 && Number.isFinite(scale))) {
                throw new Error('The page has no size.')
            }
            const viewport = page.getViewport({ scale })
            const surface = makeSurface(Math.max(1, Math.floor(viewport.width)), Math.max(1, Math.floor(viewport.height)))
            if (surface === null) {
                throw new Error('No canvas for the page.')
            }
            live.surface = surface
            // `print` draws without waiting for animation frames, which a hidden page does not give.
            live.task = page.render({ canvasContext: surface.context, viewport, intent: 'print' })
            await live.task.promise
            live.task = null
            const jpeg = await surface.toJpeg()
            surface.release()
            live.surface = null
            if (jpeg === null || jpeg.length > PICTURE_SEND_BYTES) {
                throw new Error('The page could not be made into a picture.')
            }
            if (over()) {
                return
            }
            pages.push({ number, mimeType: 'image/jpeg', data: base64Of(jpeg) })
        }
    })
    // A read that ended early leaves a page half drawn.
    live.task?.cancel()
    live.surface?.release()
    if (outcome === 'stopped') {
        return { ok: false, code: 'pdf-stopped' }
    }
    if (outcome === 'locked') {
        return { ok: false, code: 'pdf-locked' }
    }
    if (outcome === 'broken' || outcome === 'crashed') {
        return { ok: false, code: 'pdf-broken' }
    }
    if (outcome === 'timeout') {
        return pages.length === 0 ? { ok: false, code: 'pdf-timeout' } : { ok: true, pages, total }
    }
    return first > total ? { ok: false, code: 'pdf-no-page', total } : { ok: true, pages, total }
}
