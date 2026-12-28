import { Buffer } from 'buffer'
import { unzipSync, zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, UtilityWorkspace } from '../../../../storage/database.svelte'

// Pictures and PDFs kept as text in an in-app workspace: import (picked files and zip), reading through the workspace client,
// instruction files, the approval judge's request and zip export. The PDF text reader is faked (pdfjs is proved by
// `dynamicutils/tests/pdfText.test.ts`), and so is the picture decoder, which needs a canvas.

vi.mock(import('../../../../stores.svelte'), () => {
    const state = { db: {} as unknown as Database }
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../../../stores.svelte')
})

const h = vi.hoisted(() => ({ pdfReads: [] as string[] }))

/** The fake reader answers by the words in the PDF body; a plain body comes back as page text. */
vi.mock('../../../dynamicutils/pdfText', () => ({
    readPdfText: async (bytes: Uint8Array) => {
        const body = new TextDecoder().decode(bytes).slice('%PDF-1.7\n'.length)
        h.pdfReads.push(body)
        if (body.startsWith('GONE')) {
            const { DBState: state } = await import('../../../../stores.svelte')
            state.db.utilityWorkspaces = []
        }
        if (body.startsWith('SCAN')) return { ok: false, code: 'pdf-no-text' }
        if (body.startsWith('LOCKED')) return { ok: false, code: 'pdf-locked' }
        if (body.startsWith('BROKEN')) return { ok: false, code: 'pdf-broken' }
        if (body.startsWith('SLOW')) return { ok: false, code: 'pdf-timeout' }
        if (body.startsWith('CUT')) return { ok: true, text: 'partial', pages: 2, cut: true }
        return { ok: true, text: `--- Page 1 of 1 ---\n${body.split('\0')[0]}\n`, pages: 1, cut: false }
    },
}))
vi.mock('../../../dynamicutils/pictureCodec', () => ({
    decodePicture: async () => ({ width: 4, height: 3, toJpeg: async () => new Uint8Array([0xff, 0xd8, 0xff]), release: () => {} }),
}))

import { DBState } from '../../../../stores.svelte'
import { importPickedFiles, planFileImport } from '../../../../../lib/Utility/workspaceFiles'
import { WorkspaceClient } from '../../../mcp/workspaceclient'
import { renderJudgeRequest } from '../../../mcp/approvalJudgeSpec'
import { newToolLoop } from '../../../request/toolLoop'
import { resultImagesOf } from '../../../request/toolResultImages'
import { buildWorkspaceInstructions } from '../instructionSources'
import { listFiles, readText, WORKSPACE_LIMITS } from '../workspaceModel.svelte'
import { PDF_SOURCE_LIMIT } from '../workspaceImport'
import { encodePicture, pictureOf } from '../workspacePictures'
import { exportWorkspaceZip, importZipIntoWorkspace, planZipImport, type CollisionChoice } from '../workspaceZip'

const encoder = new TextEncoder()
const bytes = (value: string): Uint8Array => encoder.encode(value)

/** Header bytes as the real formats write them, followed by a long body so the coded text is easy to find. */
function picture(type: 'png' | 'jpeg' | 'gif' | 'webp', tail = 300): Uint8Array {
    const head: Record<typeof type, number[]> = {
        png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 3, 8, 6, 0, 0, 0],
        jpeg: [0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 3, 0, 4, 1, 1, 0x11, 0],
        gif: [...bytes('GIF89a'), 4, 0, 3, 0, 0x80, 0, 0],
        webp: [...bytes('RIFF'), 100, 0, 0, 0, ...bytes('WEBPVP8X'), 10, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 2, 0, 0],
    }
    return new Uint8Array([...head[type], ...Array.from({ length: tail }, (_, index) => (index * 37 + 11) % 256)])
}

const MIME = { png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as const
const coded = (type: keyof typeof MIME, content: Uint8Array): string => `data:${MIME[type]};base64,${Buffer.from(content).toString('base64')}`
const pdf = (body: string): Uint8Array => bytes(`%PDF-1.7\n${body}`)

function seed(files: Record<string, string> = {}): void {
    const workspace: UtilityWorkspace = {
        id: 'w1',
        name: 'W',
        createdAt: 1,
        files: Object.entries(files).map(([path, text], index) => ({ id: `f${index}`, path, text, size: bytes(text).length, mtime: 1 })),
    }
    DBState.db = { utilityWorkspaces: [workspace] } as unknown as Database
}

const textOf = (path: string): string => {
    const read = readText('w1', path)
    if (read.state !== 'ok') {
        throw new Error(`no ${path}`)
    }
    return read.text
}
const paths = (): string[] => listFiles('w1').map(file => file.path).sort()
const replace = async (): Promise<CollisionChoice> => 'replace'

async function call(name: string, args: unknown, showsImages = false) {
    const toolLoop = newToolLoop(null)
    toolLoop.workspace = { id: 'w1' }
    const content = await new WorkspaceClient().callTool(name, args, { toolLoop, ...(showsImages ? { showsImages: true } : {}) })
    const first = content[0]
    const raw = first.type === 'text' ? first.text : ''
    return { raw, result: JSON.parse(raw) as Record<string, unknown>, images: resultImagesOf(content) }
}

beforeEach(() => {
    h.pdfReads.length = 0
    seed()
})

describe('the kept form of a picture', () => {
    test.each(['png', 'jpeg', 'gif', 'webp'] as const)('%s is told by its bytes and comes back byte for byte', (type) => {
        const content = picture(type)
        const text = encodePicture(content)
        expect(text).toBe(coded(type, content))
        expect(pictureOf(text as string)).toEqual({ type: MIME[type], bytes: expect.any(Uint8Array) })
        expect(Array.from(pictureOf(text as string)!.bytes)).toEqual(Array.from(content))
    })

    test('a text that only contains or starts like a kept picture is not one', () => {
        const good = coded('png', picture('png'))
        for (const text of [
            `${good}\nmore text`,
            `see ${good}`,
            `${good} `,
            good.replace('data:image/png', 'data:image/gif'),
            good.slice(0, -1),
            `data:image/png;base64,${Buffer.from('not a picture').toString('base64')}`,
            'data:image/png;base64,',
            `${good.slice(0, 80)} \n -${good.slice(84)}`,
        ]) {
            expect(pictureOf(text)).toBeNull()
        }
    })
})

describe('picked files', () => {
    test('a picture is kept coded at its own path, and counts its coded text to the exact edge', () => {
        const content = picture('png')
        const size = coded('png', content).length
        const at = planFileImport([{ name: 'p.png', bytes: content }], [], { ...WORKSPACE_LIMITS, fileBytes: size }, { media: true })
        expect(at.accepted).toEqual([{ path: 'p.png', text: coded('png', content) }])
        const over = planFileImport([{ name: 'p.png', bytes: content }], [], { ...WORKSPACE_LIMITS, fileBytes: size - 1 }, { media: true })
        expect(over.accepted).toEqual([])
        expect(over.refused.map(entry => entry.reason)).toEqual(['picture-too-large'])
        // Far over the limit in raw bytes, too.
        const huge = planFileImport([{ name: 'p.png', bytes: picture('png', 500) }], [], { ...WORKSPACE_LIMITS, fileBytes: 100 }, { media: true })
        expect(huge.refused.map(entry => entry.reason)).toEqual(['picture-too-large'])
    })

    test('without the choice of media, pictures and PDFs are handled as before', () => {
        const plan = planFileImport([{ name: 'p.png', bytes: picture('png') }, { name: 'r.pdf', bytes: pdf('words') }], [])
        expect(plan.accepted).toEqual([{ path: 'r.pdf', text: '%PDF-1.7\nwords' }])
        expect(plan.refused.map(entry => [entry.name, entry.reason])).toEqual([['p.png', 'binary']])
    })

    test('a skill copy (no media) never reads a PDF', async () => {
        await importPickedFiles('w1', [{ name: 'skills/x/SKILL.md', bytes: pdf('words') }], replace)
        expect(textOf('skills/x/SKILL.md')).toBe('%PDF-1.7\nwords')
        expect(h.pdfReads).toEqual([])
    })

    test('a text file that starts with a data URL stays text', async () => {
        const body = `${coded('png', picture('png'))}\nand a note`
        await importPickedFiles('w1', [{ name: 'note.txt', bytes: bytes(body) }], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(textOf('note.txt')).toBe(body)
    })

    test('a PDF is kept as its text at <path>.txt, and only the text counts to the limit', async () => {
        const source = pdf(`hello\0${'x'.repeat(5000)}`)
        const kept = '--- Page 1 of 1 ---\nhello\n'
        const result = await importPickedFiles('w1', [{ name: 'report.pdf', bytes: source }], replace, undefined, { ...WORKSPACE_LIMITS, fileBytes: kept.length }, { media: true })
        expect(result).toMatchObject({ ok: true, written: ['report.pdf.txt'], refused: [] })
        expect(textOf('report.pdf.txt')).toBe(kept)
        seed()
        const over = await importPickedFiles('w1', [{ name: 'report.pdf', bytes: source }], replace, undefined, { ...WORKSPACE_LIMITS, fileBytes: kept.length - 1 }, { media: true })
        expect(over).toMatchObject({ ok: true, written: [], refused: [{ name: 'report.pdf', reason: 'too-large' }] })
    })

    test('every PDF refusal has its own reason, and nothing partial is kept', async () => {
        const files = [['SCAN', 'pdf-no-text'], ['LOCKED', 'pdf-locked'], ['BROKEN', 'pdf-broken'], ['SLOW', 'pdf-timeout'], ['CUT', 'pdf-cut']]
        const result = await importPickedFiles('w1', files.map(([body]) => ({ name: `${body}.pdf`, bytes: pdf(body) })), replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(result.ok === true && result.refused.map(entry => [entry.name, entry.reason])).toEqual(files.map(([body, reason]) => [`${body}.pdf`, reason]))
        expect(paths()).toEqual([])
    })

    test('a PDF that is not kept leaves its .txt name to a text file, but not to another PDF', async () => {
        const result = await importPickedFiles('w1', [
            { name: 'scan.pdf', bytes: pdf('SCAN') }, { name: 'scan.pdf', bytes: pdf('words') },
            { name: 'scan.pdf.txt', bytes: bytes('typed') }, { name: 'scan.pdf.txt', bytes: bytes('again') },
        ], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(result).toMatchObject({ ok: true, written: ['scan.pdf.txt'] })
        expect(result.ok === true && result.refused.map(entry => [entry.name, entry.reason])).toEqual([['scan.pdf', 'pdf-no-text'], ['scan.pdf', 'duplicate'], ['scan.pdf.txt', 'duplicate']])
        expect(textOf('scan.pdf.txt')).toBe('typed')
    })

    test('a PDF past 16 MiB is refused without being opened, and one of exactly 16 MiB is opened', async () => {
        const at = new Uint8Array(PDF_SOURCE_LIMIT)
        at.set(pdf('words\0'))
        const over = new Uint8Array(PDF_SOURCE_LIMIT + 1)
        over.set(pdf('words\0'))
        const result = await importPickedFiles('w1', [{ name: 'a.pdf', bytes: at }, { name: 'b.pdf', bytes: over }], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(result).toMatchObject({ ok: true, written: ['a.pdf.txt'], refused: [{ name: 'b.pdf', reason: 'pdf-too-large' }] })
        expect(h.pdfReads).toHaveLength(1)
    })

    test('the renamed path meets the same collision and duplicate rules, and no PDF is read twice', async () => {
        seed({ 'report.pdf.txt': 'old' })
        const ask = vi.fn(async (_paths: readonly string[]) => 'replace' as const)
        await importPickedFiles('w1', [{ name: 'report.pdf', bytes: pdf('new') }], ask, undefined, WORKSPACE_LIMITS, { media: true })
        expect(ask).toHaveBeenCalledWith(['report.pdf.txt'])
        expect(textOf('report.pdf.txt')).toBe('--- Page 1 of 1 ---\nnew\n')
        expect(h.pdfReads).toHaveLength(1)

        seed()
        const both = await importPickedFiles('w1', [{ name: 'report.pdf', bytes: pdf('from pdf') }, { name: 'report.pdf.txt', bytes: bytes('plain') }], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(both).toMatchObject({ ok: true, written: ['report.pdf.txt'], refused: [{ name: 'report.pdf.txt', reason: 'duplicate' }] })

        seed({ 'Report.pdf.txt': 'old' })
        const cased = await importPickedFiles('w1', [{ name: 'report.pdf', bytes: pdf('new') }], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(cased).toMatchObject({ ok: true, written: [], refused: [{ name: 'report.pdf', reason: 'collides-with-existing' }] })
    })
})

describe('zip import and export', () => {
    test.each(['png', 'jpeg', 'gif', 'webp'] as const)('%s: import, export, import gives the same bytes and the same text', async (type) => {
        const content = picture(type)
        await importZipIntoWorkspace('w1', zipSync({ [`p.${type}`]: content, 'note.txt': bytes('hi') }), replace)
        const stored = textOf(`p.${type}`)
        expect(stored).toBe(coded(type, content))
        const exported = exportWorkspaceZip('w1')
        expect(exported.ok).toBe(true)
        const members = unzipSync((exported as { bytes: Uint8Array }).bytes)
        expect(Array.from(members[`p.${type}`])).toEqual(Array.from(content))
        expect(new TextDecoder().decode(members['note.txt'])).toBe('hi')
        seed()
        await importZipIntoWorkspace('w1', (exported as { bytes: Uint8Array }).bytes, replace)
        expect(textOf(`p.${type}`)).toBe(stored)
    })

    test('a zip PDF becomes <path>.txt, also past the per-file limit, and exports as its text', async () => {
        const source = pdf(`body\0${'y'.repeat(3000)}`)
        const result = await importZipIntoWorkspace('w1', zipSync({ 'docs/r.pdf': source }), replace, undefined, { ...WORKSPACE_LIMITS, fileBytes: 200 })
        expect(result).toMatchObject({ ok: true, written: ['docs/r.pdf.txt'], refused: [] })
        const exported = exportWorkspaceZip('w1') as { ok: true, bytes: Uint8Array }
        expect(new TextDecoder().decode(unzipSync(exported.bytes)['docs/r.pdf.txt'])).toBe('--- Page 1 of 1 ---\nbody\n')
    })

    test.each([['deflated', 6], ['stored', 0]] as const)('a %s zip picture and text keep their reasons and edges', async (_name, level) => {
        const content = picture('png')
        const size = coded('png', content).length
        const zip = zipSync({ 'p.png': content, 'big.txt': bytes('z'.repeat(size + 1)), 'huge.png': picture('png', 2000) }, { level })
        const result = await importZipIntoWorkspace('w1', zip, replace, undefined, { ...WORKSPACE_LIMITS, fileBytes: size })
        expect(result).toMatchObject({ ok: true, written: ['p.png'] })
        expect(result.ok === true && result.refused.map(entry => [entry.name, entry.reason])).toEqual([['big.txt', 'too-large'], ['huge.png', 'picture-too-large']])
        seed()
        const under = await importZipIntoWorkspace('w1', zipSync({ 'p.png': content }, { level }), replace, undefined, { ...WORKSPACE_LIMITS, fileBytes: size - 1 })
        expect(under).toMatchObject({ ok: true, written: [], refused: [{ name: 'p.png', reason: 'picture-too-large' }] })
    })

    test('a zip PDF past 16 MiB and each PDF refusal are listed by reason', async () => {
        const over = new Uint8Array(PDF_SOURCE_LIMIT + 1)
        over.set(pdf('words\0'))
        const result = await importZipIntoWorkspace('w1', zipSync({ 'over.pdf': over, 's.pdf': pdf('SCAN'), 'x.bin': new Uint8Array([0, 1, 2]) }), replace)
        expect(result.ok === true && result.refused.map(entry => [entry.name, entry.reason])).toEqual([['over.pdf', 'pdf-too-large'], ['s.pdf', 'pdf-no-text'], ['x.bin', 'binary']])
        expect(h.pdfReads).toEqual(['SCAN'])
    })

    test('a zip PDF that is not kept leaves its .txt name to a text file', async () => {
        const result = await importZipIntoWorkspace('w1', zipSync({ 'scan.pdf': pdf('SCAN'), 'scan.pdf.txt': bytes('typed') }), replace)
        expect(result).toMatchObject({ ok: true, written: ['scan.pdf.txt'], refused: [{ name: 'scan.pdf', reason: 'pdf-no-text' }] })
        expect(textOf('scan.pdf.txt')).toBe('typed')
        expect(h.pdfReads).toEqual(['SCAN'])
    })

    test('a PDF or picture whose data does not compress is told by its first bytes too', () => {
        const noise = new Uint8Array(150000)
        for (let index = 0, value = 7; index < noise.length; index++) {
            value ^= value << 13
            value ^= value >>> 17
            value ^= value << 5
            noise[index] = value & 0xff
        }
        for (const level of [1, 6, 9] as const) {
            const png = new Uint8Array([...picture('png'), ...noise])
            const source = new Uint8Array([...pdf(''), ...noise])
            const plan = planZipImport(zipSync({ 'a.png': png, 'b.pdf': source }, { level }), [], 100000, undefined, { pdfs: new Map() })
            expect(plan.ok === true && [plan.refused.map(entry => entry.reason), plan.unreadPdfs.map(entry => entry.index)]).toEqual([['picture-too-large'], [1]])
        }
    })

    test('a PDF or picture is told by its first bytes at every compression level, also after a long block header', async () => {
        const noise = new Uint8Array(40000)
        for (let index = 0, value = 7; index < noise.length; index++) {
            value = (value * 1103515245 + 12345) & 0x7fffffff
            // Skewed, so the packer uses codes of its own with a long table.
            noise[index] = Math.floor(256 * (((value >> 8) & 0xffff) / 65536) ** 3)
        }
        for (const level of [0, 1, 6, 9] as const) {
            const png = new Uint8Array([...picture('png'), ...noise])
            const source = new Uint8Array([...pdf('words\0'), ...noise])
            const plan = planZipImport(zipSync({ 'a.png': png, 'b.pdf': source }, { level }), [], undefined, undefined, { pdfs: new Map() })
            expect(plan.ok === true && [plan.accepted.map(file => file.path), plan.unreadPdfs.map(entry => entry.index)]).toEqual([['a.png'], [1]])
        }
    })

    test('report.pdf and report.pdf.txt in one zip: the second is a duplicate; an existing one asks, with one read', async () => {
        const both = await importZipIntoWorkspace('w1', zipSync({ 'report.pdf.txt': bytes('plain'), 'report.pdf': pdf('from pdf') }), replace)
        expect(both).toMatchObject({ ok: true, written: ['report.pdf.txt'], refused: [{ name: 'report.pdf', reason: 'duplicate' }] })
        expect(textOf('report.pdf.txt')).toBe('plain')

        seed({ 'report.pdf.txt': 'old' })
        h.pdfReads.length = 0
        const ask = vi.fn(async (_paths: readonly string[]) => 'keep' as const)
        const kept = await importZipIntoWorkspace('w1', zipSync({ 'report.pdf': pdf('new') }), ask)
        expect(ask).toHaveBeenCalledWith(['report.pdf.txt'])
        expect(kept).toMatchObject({ ok: true, written: [], keptExisting: ['report.pdf.txt'] })
        expect(textOf('report.pdf.txt')).toBe('old')
        expect(h.pdfReads).toHaveLength(1)
    })

    test('the zip reader without media (the skill library) takes text only, as before', () => {
        const zip = zipSync({ 'p.png': picture('png'), 'r.pdf': pdf('words'), 'big.pdf': pdf('a'.repeat(500)) })
        const plan = planZipImport(zip, [], 100)
        expect(plan.ok === true && plan.accepted.map(file => [file.path, file.text])).toEqual([['r.pdf', '%PDF-1.7\nwords']])
        expect(plan.ok === true && plan.refused.map(entry => [entry.name, entry.reason])).toEqual([['p.png', 'too-large'], ['big.pdf', 'too-large']])
        expect(planZipImport(zipSync({ 'p.png': picture('png') }), [])).toMatchObject({ ok: true, refused: [{ reason: 'binary' }] })
        expect(h.pdfReads).toEqual([])
    })
})

describe('a workspace deleted while a PDF is read', () => {
    test('both imports say the workspace is gone', async () => {
        const picked = await importPickedFiles('w1', [{ name: 'r.pdf', bytes: pdf('GONE') }], replace, undefined, WORKSPACE_LIMITS, { media: true })
        expect(picked).toEqual({ ok: false, reason: 'no-workspace' })
        seed()
        const zipped = await importZipIntoWorkspace('w1', zipSync({ 'r.pdf': pdf('GONE') }), replace)
        expect(zipped).toMatchObject({ ok: false, reason: 'no-workspace' })
    })
})

describe('reading', () => {
    const content = picture('png')
    const stored = coded('png', content)
    const run = stored.slice(40, 90)

    beforeEach(() => {
        seed({ 'p.png': stored, 'AGENTS.md': stored, 'skills/a/SKILL.md': stored, 'n.txt': 'plain words' })
    })

    test('read_file shows the picture to a model that sees pictures, whatever range is asked', async () => {
        const seen = await call('read_file', { path: 'p.png', offset: 2, limit: 1 }, true)
        expect(seen.result).toMatchObject({ path: 'p.png', type: 'image/png', size: content.length, width: 4, height: 3 })
        expect(seen.result.note).toContain('only in the reply')
        expect(seen.images).toEqual([{ label: 'p.png', mimeType: 'image/png', data: Buffer.from(content).toString('base64') }])
        expect(seen.raw).not.toContain(run)
    })

    test('a model that cannot see gets the name, type and size, and no picture', async () => {
        const blind = await call('read_file', { path: 'p.png', offset: 1 })
        expect(blind.result).toMatchObject({ path: 'p.png', type: 'image/png', size: content.length })
        expect(blind.result.note).toContain('cannot be shown')
        expect(blind.images).toEqual([])
    })

    test('list_files says the type, search_files skips the picture, edit_file refuses it, write and move still work', async () => {
        const listed = await call('list_files', {})
        const files = listed.result.files as Array<{ path: string, type?: string }>
        expect(files.find(file => file.path === 'p.png')?.type).toBe('image/png')
        expect(files.find(file => file.path === 'n.txt')?.type).toBeUndefined()
        expect((await call('search_files', { query: run })).result.matches).toEqual([])
        const edit = await call('edit_file', { path: 'p.png', old_text: run, new_text: 'x' })
        expect(edit.result.code).toBe('picture')
        expect(textOf('p.png')).toBe(stored)
        expect((await call('move_file', { from: 'p.png', to: 'q.png' })).result.to).toBe('q.png')
        expect(textOf('q.png')).toBe(stored)
        expect((await call('write_file', { path: 'q.png', text: 'now text' })).result.created).toBe(false)
    })

    test('no tool answer, instruction text or judge request holds a run of the coded text', async () => {
        const answers = [
            await call('list_files', {}),
            await call('read_file', { path: 'p.png' }),
            await call('read_file', { path: 'p.png' }, true),
            await call('search_files', { query: 'data:image' }),
            await call('edit_file', { path: 'p.png', old_text: 'data:', new_text: '' }),
        ]
        for (const answer of answers) {
            expect(answer.raw).not.toContain(run)
        }
        const built = await buildWorkspaceInstructions('w1')
        expect(built.text).not.toContain(run)
        expect(built.agentsPaths).toEqual([])
        expect(built.skills).toEqual([])
        const rendered = renderJudgeRequest({ task: 'save the picture', tool: 'write_file', args: { path: 'copy.png', text: stored } }, { model: 'm' })
        expect('body' in rendered).toBe(true)
        const prompt = 'body' in rendered ? rendered.body.messages[0].content : ''
        expect(prompt).toContain('(a picture, not shown)')
        expect(prompt).not.toContain(run)
    })
})
