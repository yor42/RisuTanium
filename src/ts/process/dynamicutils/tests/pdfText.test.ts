// @vitest-environment node
/**
 * The PDF text reader (#3057 L15) over the real pdfjs `legacy` build, injected as the engine, with the character maps read
 * from the installed package; the time limit, Stop and the text limit are driven with a fake engine. Every file is made up
 * in code.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cMapReaderFactory, cMapUrls } from '../pdfCMaps'
import { PDF_TEXT_LIMIT, PDF_TIME_LIMIT_MS, readPdfText, readPdfTextCached, type PdfEngine, type PdfOpenOptions, type PdfPageSource } from '../pdfText'
import { buildPdf } from './pdfBuilder'

const MAPS = resolve(process.cwd(), 'node_modules/pdfjs-dist/cmaps')

const loadedMaps: string[] = []
const opened: PdfOpenOptions[] = []
const terminated = { count: 0 }

const realEngine: PdfEngine = async () => {
    const CMapReaderFactory = cMapReaderFactory(async (url) => {
        const file = basename(url.split('?')[0])
        loadedMaps.push(file)
        return new Response(new Uint8Array(readFileSync(resolve(MAPS, file))))
    })
    return {
        open: (data, options) => {
            opened.push(options)
            return pdfjs.getDocument({ ...options, data, CMapReaderFactory, cMapPacked: true, verbosity: 0 }).promise
        },
        terminate: () => { terminated.count++ },
    }
}

/** A fake pdfjs whose pages are given as functions, so a page may never answer. */
function fakeEngine(pages: ReadonlyArray<() => Promise<PdfPageSource>>, stats = { terminated: 0, opened: 0 }): PdfEngine {
    return async () => ({
        open: async () => {
            stats.opened++
            return { numPages: pages.length, getPage: (number: number) => pages[number - 1]() }
        },
        terminate: () => { stats.terminated++ },
    })
}

const pageOf = (str: string) => async (): Promise<PdfPageSource> => ({ getTextContent: async () => ({ items: [{ str, hasEOL: false }] }) })
const never = () => new Promise<PdfPageSource>(() => { })

const some = new Uint8Array([1, 2, 3])

afterEach(() => {
    loadedMaps.length = 0
    opened.length = 0
    terminated.count = 0
    vi.restoreAllMocks()
    vi.useRealTimers()
})

describe('with the real pdfjs', () => {
    test('two pages give their lines under a mark for each page, and the worker is ended', async () => {
        const read = await readPdfText(buildPdf([{ lines: ['first line', 'second line'] }, { lines: ['the other page'] }]), { engine: realEngine })

        expect(read).toEqual({ ok: true, pages: 2, cut: false, text: '--- Page 1 of 2 ---\nfirst line\nsecond line\n--- Page 2 of 2 ---\nthe other page\n' })
        expect(terminated.count).toBe(1)
        expect(opened).toEqual([{ isEvalSupported: false, useWorkerFetch: false, disableFontFace: true, stopAtErrors: false }])
    })

    test('Korean text in a font that uses a predefined map is read with the maps of the package and no network', async () => {
        const fetched = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network'))

        const read = await readPdfText(buildPdf([{ korean: '한글 문서' }]), { engine: realEngine })

        expect(read).toMatchObject({ ok: true, text: '--- Page 1 of 1 ---\n한글 문서\n' })
        expect(loadedMaps).toContain('UniKS-UCS2-H.bcmap')
        expect(fetched).not.toHaveBeenCalled()
    })

    test('every map of the installed package is named, and an unknown name is refused', async () => {
        const shipped = readdirSync(MAPS).filter((file) => file.endsWith('.bcmap')).map((file) => file.slice(0, -'.bcmap'.length))

        expect(shipped.length).toBeGreaterThan(100)
        expect([...cMapUrls.keys()].sort()).toEqual(shipped.sort())
        const Factory = cMapReaderFactory(async () => new Response(''))
        await expect(new Factory().fetch({ name: '../../x' })).rejects.toThrow('No character map')
    })

    test('a cut-off file and random bytes after the header are broken', async () => {
        const whole = buildPdf([{ lines: ['text'] }])
        const noise = new Uint8Array([...new TextEncoder().encode('%PDF-1.7\n'), ...Array.from({ length: 2000 }, (_unused, index) => (index * 151 + 7) % 256)])

        expect(await readPdfText(whole.slice(0, 60), { engine: realEngine })).toEqual({ ok: false, code: 'pdf-broken' })
        expect(await readPdfText(noise, { engine: realEngine })).toEqual({ ok: false, code: 'pdf-broken' })
        expect(terminated.count).toBe(2)
    })

    test('a password-protected file says so', async () => {
        expect(await readPdfText(buildPdf([{ lines: ['secret'] }], { locked: true }), { engine: realEngine })).toEqual({ ok: false, code: 'pdf-locked' })
        expect(terminated.count).toBe(1)
    })

    test('a file with no text on any page is said to have none', async () => {
        expect(await readPdfText(buildPdf([{}, {}]), { engine: realEngine })).toEqual({ ok: false, code: 'pdf-no-text' })
    })

    test('at the text limit the pages read so far come back as cut', async () => {
        const pdf = buildPdf([{ lines: ['alpha'] }, { lines: ['bravo'] }])

        expect(await readPdfText(pdf, { engine: realEngine, textLimit: 40 })).toEqual({ ok: true, pages: 2, cut: true, text: '--- Page 1 of 2 ---\nalpha\n' })
        // A first page larger than the limit comes back cut to it.
        expect(await readPdfText(pdf, { engine: realEngine, textLimit: 22 })).toEqual({ ok: true, pages: 2, cut: true, text: '--- Page 1 of 2 ---\nal' })
    })

    test('the bytes of the caller are left whole', async () => {
        const pdf = buildPdf([{ lines: ['kept'] }])
        const before = pdf.slice()

        await readPdfText(pdf, { engine: realEngine })

        expect(pdf).toEqual(before)
    })
})

describe('the limits, Stop and cleaning with a fake engine', () => {
    test('a page that never answers ends at the time limit and its worker is ended', async () => {
        const stats = { terminated: 0, opened: 0 }

        const read = await readPdfText(some, { engine: fakeEngine([never], stats), timeLimitMs: 30 })

        expect(read).toEqual({ ok: false, code: 'pdf-timeout' })
        expect(stats.terminated).toBe(1)
    })

    test('an open that never answers ends at the time limit, which is 60 seconds', async () => {
        vi.useFakeTimers()
        let ended = 0
        let settled = false
        const engine: PdfEngine = async () => ({ open: () => new Promise(() => { }), terminate: () => { ended++ } })
        const pending = readPdfText(some, { engine }).then((read) => { settled = true; return read })

        await vi.advanceTimersByTimeAsync(PDF_TIME_LIMIT_MS - 1)
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)

        expect(await pending).toEqual({ ok: false, code: 'pdf-timeout' })
        expect(PDF_TIME_LIMIT_MS).toBe(60_000)
        expect(ended).toBe(1)
    })

    test('a time limit after page 1 returns page 1 as cut', async () => {
        const stats = { terminated: 0, opened: 0 }

        const read = await readPdfText(some, { engine: fakeEngine([pageOf('one'), never], stats), timeLimitMs: 30 })

        expect(read).toEqual({ ok: true, pages: 2, cut: true, text: '--- Page 1 of 2 ---\none\n' })
        expect(stats.terminated).toBe(1)
    })

    test('Stop ends the read at once, even after a page, and ends the worker', async () => {
        const stats = { terminated: 0, opened: 0 }
        const stop = new AbortController()
        let reached = () => { }
        const secondAsked = new Promise<void>((done) => { reached = done })
        const pending = readPdfText(some, { engine: fakeEngine([pageOf('one'), () => { reached(); return never() }], stats), signal: stop.signal })

        await secondAsked
        stop.abort()

        expect(await pending).toEqual({ ok: false, code: 'pdf-stopped' })
        expect(stats.terminated).toBe(1)
    })

    test('a read already stopped opens nothing', async () => {
        const stats = { terminated: 0, opened: 0 }
        const stop = new AbortController()
        stop.abort()

        expect(await readPdfText(some, { engine: fakeEngine([pageOf('one')], stats), signal: stop.signal })).toEqual({ ok: false, code: 'pdf-stopped' })
        expect(stats.opened).toBe(0)
    })

    test('a worker that arrives after the read is over is ended at once', async () => {
        const stats = { terminated: 0, opened: 0 }
        let arrive = () => { }
        const late = new Promise<void>((done) => { arrive = done })
        const engine: PdfEngine = async (onCrash) => { await late; return fakeEngine([pageOf('one')], stats)(onCrash) }

        expect(await readPdfText(some, { engine, timeLimitMs: 10 })).toEqual({ ok: false, code: 'pdf-timeout' })
        arrive()
        await vi.waitFor(() => expect(stats.terminated).toBe(1))

        expect(stats.opened).toBe(0)
    })

    test('a worker that fails on its own is a broken read and is ended', async () => {
        let ended = 0
        const engine: PdfEngine = async (onCrash) => ({ open: () => { setTimeout(onCrash, 0); return new Promise(() => { }) }, terminate: () => { ended++ } })

        expect(await readPdfText(some, { engine })).toEqual({ ok: false, code: 'pdf-broken' })
        expect(ended).toBe(1)
    })

    test('an engine that cannot load is a broken read, not a throw', async () => {
        expect(await readPdfText(some, { engine: async () => { throw new Error('load') } })).toEqual({ ok: false, code: 'pdf-broken' })
    })

    test('NUL is removed and lone surrogates are replaced', async () => {
        const read = await readPdfText(some, { engine: fakeEngine([pageOf('a\u0000b\uD800c\uDC00d\uD83D\uDE00')]) })

        expect(read).toMatchObject({ ok: true, text: '--- Page 1 of 1 ---\nab\uFFFDc\uFFFDd\uD83D\uDE00\n' })
    })

    test('the text limit is 5 MiB and a cut never splits a surrogate pair', async () => {
        const big = 'x'.repeat(3 * 1024 * 1024)

        const read = await readPdfText(some, { engine: fakeEngine([pageOf(big), pageOf(big)]) })

        expect(PDF_TEXT_LIMIT).toBe(5 * 1024 * 1024)
        expect(read).toMatchObject({ ok: true, cut: true })
        expect(read.ok === true && read.text.length).toBeLessThanOrEqual(PDF_TEXT_LIMIT)

        const pair = await readPdfText(some, { engine: fakeEngine([pageOf('\uD83D\uDE00')]), textLimit: '--- Page 1 of 1 ---\n'.length + 1 })
        expect(pair).toMatchObject({ ok: true, cut: true, text: '--- Page 1 of 1 ---\n' })
    })
})

describe('the kept text of the last PDF', () => {
    test('a read that is already stopped is not answered from it', async () => {
        const engine = fakeEngine([pageOf('kept')])
        expect(await readPdfTextCached(some, 'kept-hash', { engine })).toMatchObject({ ok: true })

        expect(await readPdfTextCached(some, 'kept-hash', { engine, signal: AbortSignal.abort() })).toEqual({ ok: false, code: 'pdf-stopped' })
    })
})
