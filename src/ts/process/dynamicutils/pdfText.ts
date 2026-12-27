/**
 * The text of one PDF, for a file a model reads. The bytes are untrusted: the pdfjs worker is made for this one read and is
 * terminated at the end, at the time limit, at Stop and on every error, so a broken or hostile file cannot keep running.
 * pdfjs is loaded on first use only.
 */

/** The longest one PDF may take. */
export const PDF_TIME_LIMIT_MS = 60_000
/** The most extracted text of one PDF, in UTF-16 units. */
export const PDF_TEXT_LIMIT = 5 * 1024 * 1024

/** How pdfjs opens an untrusted file: no code evaluation, no fetching by the worker, no font loading, and a page that fails in part still gives its text. */
const OPEN_OPTIONS = { isEvalSupported: false, useWorkerFetch: false, disableFontFace: true, stopAtErrors: false } as const

/**
 * `maxImageSize` is set only to draw pages. Drawing also needs font loading: text whose font is not in the PDF has no outlines,
 * so without it the page stays empty.
 */
export type PdfOpenOptions = Omit<typeof OPEN_OPTIONS, 'disableFontFace'> & { readonly disableFontFace: boolean, readonly maxImageSize?: number }

export interface PdfViewport {
    width: number
    height: number
}

export interface PdfRenderTask {
    promise: Promise<unknown>
    cancel(): void
}

export interface PdfPageSource {
    getTextContent(): Promise<{ items: ReadonlyArray<object> }>
    /** `getViewport` and `render` are what drawing a page needs; reading its text does not. */
    getViewport?(params: { scale: number }): PdfViewport
    render?(params: { canvasContext: CanvasRenderingContext2D, viewport: PdfViewport, intent?: string }): PdfRenderTask
}

export interface PdfDocumentSource {
    numPages: number
    getPage(pageNumber: number): Promise<PdfPageSource>
}

/** One pdfjs instance with its own worker. */
export interface PdfSession {
    open(data: Uint8Array, options: PdfOpenOptions): Promise<PdfDocumentSource>
    /** Ends the worker at once, without waiting for it to answer. */
    terminate(): void
}

/** `onCrash` is called when the worker fails on its own, which no pending pdfjs promise reports. */
export type PdfEngine = (onCrash: () => void) => Promise<PdfSession>

export type PdfFailure = 'pdf-broken' | 'pdf-locked' | 'pdf-no-text' | 'pdf-timeout' | 'pdf-stopped'

/** What the model is told when a PDF gives no text. */
export const PDF_FAILURE_TEXT: Readonly<Record<PdfFailure, string>> = {
    'pdf-broken': 'The PDF could not be read; the file may be damaged.',
    'pdf-locked': 'The PDF is protected by a password, so it cannot be read.',
    'pdf-no-text': 'The PDF has no text. It is probably a scan whose pages are pictures.',
    'pdf-timeout': 'Reading the PDF took too long, so nothing was read.',
    'pdf-stopped': 'Stopped before the PDF was read.',
}

export type PdfRead =
    | { ok: true, text: string, pages: number, cut: boolean }
    | { ok: false, code: PdfFailure }

export interface PdfReadOptions {
    signal?: AbortSignal
    engine?: PdfEngine
    timeLimitMs?: number
    textLimit?: number
}

const loadEngine: PdfEngine = async (onCrash) => {
    const [pdfjs, workerModule, cMaps, { pdfPageDocument }] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker?worker'),
        import('./pdfCMaps'),
        import('./pdfPageDocument'),
    ])
    const worker = new workerModule.default()
    try {
        worker.addEventListener('error', onCrash)
        const pdfWorker = pdfjs.PDFWorker.fromPort({ port: worker })
        const CMapReaderFactory = cMaps.cMapReaderFactory()
        const page = pdfPageDocument(document)
        return {
            open: (data, options) => pdfjs.getDocument({ ...options, data, worker: pdfWorker, CMapReaderFactory, cMapPacked: true, ownerDocument: page.ownerDocument }).promise,
            terminate: () => {
                worker.terminate()
                page.clear()
            },
        }
    } catch (error) {
        worker.terminate()
        throw error
    }
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

function pageBody(items: ReadonlyArray<object>): string {
    let text = ''
    for (const item of items) {
        if ('str' in item && typeof item.str === 'string') {
            text += item.str
            if ('hasEOL' in item && item.hasEOL === true) {
                text += '\n'
            }
        }
    }
    return text.replaceAll('\u0000', '').replace(LONE_SURROGATE, '\uFFFD')
}

/** The first `length` units of `text`, never half of a surrogate pair. */
function cutText(text: string, length: number): string {
    const cut = text.slice(0, length)
    const last = cut.charCodeAt(cut.length - 1)
    return last >= 0xD800 && last <= 0xDBFF ? cut.slice(0, -1) : cut
}

export type PdfOutcome = 'done' | 'locked' | 'broken' | 'timeout' | 'stopped' | 'crashed'

export interface PdfJobOptions {
    signal?: AbortSignal
    engine?: PdfEngine
    timeLimitMs?: number
    maxImageSize?: number
}

/**
 * Opens a PDF in a worker of its own, runs `job` on it and says how that ended. The worker is terminated at the end, at the
 * time limit, at Stop and on every error. `over` is true once the job's result no longer counts, so it stops its work.
 * Never throws.
 */
export async function runPdfJob(bytes: Uint8Array, options: PdfJobOptions, job: (document: PdfDocumentSource, over: () => boolean) => Promise<void>): Promise<PdfOutcome> {
    const { signal, engine = loadEngine, timeLimitMs = PDF_TIME_LIMIT_MS, maxImageSize } = options
    if (signal?.aborted) {
        return 'stopped'
    }
    let session: PdfSession | null = null
    let ended = false
    let interrupt: (reason: 'timeout' | 'stopped' | 'crashed') => void = () => { }
    const interrupted = new Promise<'timeout' | 'stopped' | 'crashed'>((resolve) => { interrupt = resolve })
    const timer = setTimeout(() => interrupt('timeout'), timeLimitMs)
    const onAbort = () => interrupt('stopped')
    signal?.addEventListener('abort', onAbort, { once: true })

    const extract = async (): Promise<void> => {
        const opened = await engine(() => interrupt('crashed'))
        if (ended) {
            // The read is over while pdfjs was still loading: its worker is ended on arrival.
            opened.terminate()
            return
        }
        session = opened
        // pdfjs takes the buffer it is handed, so it gets a copy.
        const document = await opened.open(new Uint8Array(bytes), maxImageSize === undefined ? OPEN_OPTIONS : { ...OPEN_OPTIONS, disableFontFace: false, maxImageSize })
        await job(document, () => ended)
    }

    try {
        return await Promise.race([
            extract().then(() => 'done' as const, (error: unknown) => error instanceof Error && error.name === 'PasswordException' ? 'locked' as const : 'broken' as const),
            interrupted,
        ])
    } finally {
        ended = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        // `session` is assigned inside `extract`, which the type checker does not follow.
        const live = session as PdfSession | null
        live?.terminate()
    }
}

/** Reads the text of a PDF, page by page with a mark before each page. Never throws. */
export async function readPdfText(bytes: Uint8Array, options: PdfReadOptions = {}): Promise<PdfRead> {
    const { textLimit = PDF_TEXT_LIMIT } = options
    const read = { parts: [] as string[], length: 0, total: 0, hasText: false, cut: false }
    const outcome = await runPdfJob(bytes, options, async (document, over) => {
        read.total = document.numPages
        for (let number = 1; number <= read.total && !over(); number++) {
            const page = await document.getPage(number)
            const body = pageBody((await page.getTextContent()).items)
            if (over()) {
                return
            }
            const block = `--- Page ${number} of ${read.total} ---\n${body === '' || body.endsWith('\n') ? body : `${body}\n`}`
            if (read.length + block.length > textLimit) {
                read.cut = true
                if (read.parts.length === 0) {
                    read.parts.push(cutText(block, textLimit))
                    read.hasText = body.trim() !== ''
                }
                return
            }
            read.parts.push(block)
            read.length += block.length
            read.hasText ||= body.trim() !== ''
        }
    })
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
        return read.parts.length === 0
            ? { ok: false, code: 'pdf-timeout' }
            : { ok: true, text: read.parts.join(''), pages: read.total, cut: true }
    }
    if (!read.hasText && !read.cut) {
        return { ok: false, code: 'pdf-no-text' }
    }
    return { ok: true, text: read.parts.join(''), pages: read.total, cut: read.cut }
}

/** The last PDF read whole, so reading it page by page does not parse it again. */
let lastWhole: { sha256: string, text: string, pages: number } | null = null

/** `readPdfText`, answered from memory for the same content; a failed or cut read is not kept. */
export async function readPdfTextCached(bytes: Uint8Array, sha256: string, options: PdfReadOptions = {}): Promise<PdfRead> {
    if (lastWhole?.sha256 === sha256 && !options.signal?.aborted) {
        return { ok: true, text: lastWhole.text, pages: lastWhole.pages, cut: false }
    }
    const read = await readPdfText(bytes, options)
    if (read.ok === true && !read.cut) {
        lastWhole = { sha256, text: read.text, pages: read.pages }
    }
    return read
}
