// @vitest-environment node
/** PDF pages as pictures (#3057 L15), with a fake pdfjs and a fake canvas. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { PageSurface, PageSurfaceMaker } from '../pictureCodec'
import { renderPdfPages } from '../pdfPictures'
import type { PdfEngine, PdfOpenOptions, PdfPageSource } from '../pdfText'

const MP = 1024 * 1024
const some = new Uint8Array([1, 2, 3])

function fakes(pageCount: number, options: { size?: [number, number], render?: (page: number) => Promise<unknown> } = {}) {
    const seen = {
        opened: [] as PdfOpenOptions[], terminated: 0, canvases: [] as Array<[number, number]>, released: 0, cancelled: 0,
        rendered: [] as number[], intents: [] as string[],
    }
    const [w, h] = options.size ?? [612, 792]
    const engine: PdfEngine = async () => ({
        open: async (_data, open) => {
            seen.opened.push(open)
            return {
                numPages: pageCount,
                getPage: async (number: number): Promise<PdfPageSource> => ({
                    getTextContent: async () => ({ items: [] }),
                    getViewport: ({ scale }) => ({ width: w * scale, height: h * scale }),
                    render: ({ intent }) => {
                        seen.rendered.push(number)
                        seen.intents.push(intent)
                        return { promise: options.render?.(number) ?? Promise.resolve(), cancel: () => { seen.cancelled++ } }
                    },
                }),
            }
        },
        terminate: () => { seen.terminated++ },
    })
    const surface: PageSurfaceMaker = (width, height) => {
        seen.canvases.push([width, height])
        return {
            context: {} as CanvasRenderingContext2D,
            toJpeg: async () => new Uint8Array([seen.canvases.length]),
            release: () => { seen.released++ },
        } satisfies PageSurface
    }
    return { seen, engine, surface }
}

const never = () => new Promise<unknown>(() => { })

afterEach(() => { vi.useRealTimers() })

describe('a scan of seven pages', () => {
    test('is shown three pages at a time, to the end', async () => {
        const { seen, engine, surface } = fakes(7)

        const first = await renderPdfPages(some, 1, { maxPixels: MP, surface, engine })
        const second = await renderPdfPages(some, 4, { maxPixels: MP, surface, engine })
        const last = await renderPdfPages(some, 7, { maxPixels: MP, surface, engine })

        expect(first).toMatchObject({ ok: true, total: 7, pages: [{ number: 1 }, { number: 2 }, { number: 3 }] })
        expect(second).toMatchObject({ ok: true, pages: [{ number: 4 }, { number: 5 }, { number: 6 }] })
        expect(last).toMatchObject({ ok: true, pages: [{ number: 7 }] })
        expect(seen.released).toBe(seen.canvases.length)
        expect(seen.terminated).toBe(3)
        expect(seen.intents.every((intent) => intent === 'print')).toBe(true)
        expect(seen.opened[0]).toMatchObject({ maxImageSize: 64000000, isEvalSupported: false, useWorkerFetch: false, disableFontFace: false })
    })

    test('a page past the end is refused, with the page count', async () => {
        const { engine, surface } = fakes(7)

        expect(await renderPdfPages(some, 8, { maxPixels: MP, surface, engine })).toEqual({ ok: false, code: 'pdf-no-page', total: 7 })
    })

    test('the canvas is capped before it is made, also for a huge page and the original setting', async () => {
        const { seen, engine, surface } = fakes(1, { size: [200000, 1000] })

        await renderPdfPages(some, 1, { maxPixels: Infinity, surface, engine })

        const [[width, height]] = seen.canvases
        expect(width * height).toBeLessThanOrEqual(2048 * 2048)
        expect(Math.max(width, height)).toBeLessThanOrEqual(8000)

        const letter = fakes(1)
        await renderPdfPages(some, 1, { maxPixels: Infinity, surface: letter.surface, engine: letter.engine })
        const [[pageWidth, pageHeight]] = letter.seen.canvases
        expect(pageWidth * pageHeight).toBeLessThanOrEqual(2048 * 2048)
    })
})

describe('ending early', () => {
    test('a stop while a page is drawn cancels it, releases its canvas and ends the worker', async () => {
        const stop = new AbortController()
        const { seen, engine, surface } = fakes(3, { render: () => { setTimeout(() => stop.abort(), 0); return never() } })

        expect(await renderPdfPages(some, 1, { maxPixels: MP, surface, engine, signal: stop.signal })).toEqual({ ok: false, code: 'pdf-stopped' })
        expect(seen).toMatchObject({ cancelled: 1, released: 1, terminated: 1 })
    })

    test('the time limit keeps the pages already drawn', async () => {
        const { seen, engine, surface } = fakes(3, { render: (page) => page === 1 ? Promise.resolve() : never() })

        expect(await renderPdfPages(some, 1, { maxPixels: MP, surface, engine, timeLimitMs: 20 })).toMatchObject({ ok: true, total: 3, pages: [{ number: 1 }] })
        expect(seen).toMatchObject({ cancelled: 1, released: 2, terminated: 1 })
    })

    test('the time limit with no page drawn is a timeout', async () => {
        const { engine, surface } = fakes(3, { render: never })

        expect(await renderPdfPages(some, 1, { maxPixels: MP, surface, engine, timeLimitMs: 20 })).toEqual({ ok: false, code: 'pdf-timeout' })
    })

    test('a page that fails to draw is broken, and its canvas is released', async () => {
        const { seen, engine, surface } = fakes(3, { render: () => Promise.reject(new Error('bad page')) })

        expect(await renderPdfPages(some, 1, { maxPixels: MP, surface, engine })).toEqual({ ok: false, code: 'pdf-broken' })
        expect(seen).toMatchObject({ released: 1, terminated: 1 })
    })
})
