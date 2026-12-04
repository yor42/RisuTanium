import { zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

vi.mock(import('../../../../stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
}) as unknown as typeof import('../../../../stores.svelte'))
vi.mock(import('../../../../globalApi.svelte'), () => ({
    requestSaveNow: vi.fn(),
    saveAsset: vi.fn(),
}) as unknown as typeof import('../../../../globalApi.svelte'))
vi.mock(import('../../../../storage/store/appStore'), () => ({
    getAppStore: async () => ({ read: async () => ({ bytes: null }) }),
}) as unknown as typeof import('../../../../storage/store/appStore'))

import { bundledFor } from '../../../../skills/registry'
import { intakeLibraryZip, type LibraryIntakeRefusal, type LibraryIntakeResult } from '../libraryImport'
import { libraryContentHash } from '../libraryRead'
import { readLibraryLimits } from '../libraryLimits'

// T21 and T21+: the zip intake. Every archive is built like the real producer (fflate zipSync); bytes are patched only for
// shapes zipSync refuses to write (the encryption flag).

const encoder = new TextEncoder()
const text = (value: string): Uint8Array => encoder.encode(value)
const DEFAULTS = readLibraryLimits(undefined).limits

function skillMd(name: string, description: string, extra = ''): string {
    return `---\nname: ${name}\ndescription: ${description}\n${extra}---\nBody of ${name}.\n`
}

function zipOf(files: Record<string, string | Uint8Array>): Uint8Array {
    const entries: Record<string, Uint8Array> = {}
    for (const [path, content] of Object.entries(files)) {
        entries[path] = typeof content === 'string' ? text(content) : content
    }
    return zipSync(entries)
}

function refusalOf(result: LibraryIntakeResult): LibraryIntakeRefusal {
    expect(result.ok).toBe(false)
    if (result.ok === true) {
        throw new Error('The intake accepted the archive.')
    }
    return result.refusal
}

function entryOf(result: LibraryIntakeResult): Extract<LibraryIntakeResult, { ok: true }>['entry'] {
    if (result.ok === false) {
        throw new Error(`The intake refused: ${JSON.stringify(result.refusal)}`)
    }
    return result.entry
}

describe('what the intake accepts', () => {
    test('a root SKILL.md with a nested file reads into one entry with its totals and content hash', () => {
        const files = { 'SKILL.md': skillMd('my-skill', 'does things', "version: '1.2'\n"), 'ref/a.md': 'alpha' }
        const entry = entryOf(intakeLibraryZip(zipOf(files), DEFAULTS))
        expect(entry.name).toBe('my-skill')
        expect(entry.description).toBe('does things')
        expect(entry.version).toBe('1.2')
        expect(entry.files.map(file => file.path).sort()).toEqual(['SKILL.md', 'ref/a.md'])
        expect(entry.bytes).toBe(text(files['SKILL.md']).length + 5)
        expect(entry.hash).toBe(libraryContentHash(entry.files))
    })

    test('one top folder holding every file is stripped from every path', () => {
        const entry = entryOf(intakeLibraryZip(zipOf({ 'pack/SKILL.md': skillMd('my-skill', 'd'), 'pack/b.txt': 'x' }), DEFAULTS))
        expect(entry.files.map(file => file.path).sort()).toEqual(['SKILL.md', 'b.txt'])
    })

    test('audience and allowed-tools keys stay text in the file and decide nothing', () => {
        const source = skillMd('my-skill', 'd', 'audience: [iris]\nallowed-tools: [write_file]\n')
        const entry = entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': source }), DEFAULTS))
        expect(entry.files.find(file => file.path === 'SKILL.md')?.text).toBe(source)
        expect(Object.keys(entry).sort()).toEqual(['bytes', 'description', 'files', 'hash', 'name'])
    })

    test('T21+: quoted and folded descriptions are parsed, not copied from the raw line', () => {
        expect(entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('a-one', '"x: y"') }), DEFAULTS)).description).toBe('x: y')
        expect(entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('a-two', "'it''s'") }), DEFAULTS)).description).toBe("it's")
        expect(entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('a-three', '>-\n  first\n  second') }), DEFAULTS)).description).toBe('first second')
    })

    test('user files are hashed as stored: CRLF and LF give different hashes', () => {
        const lf = entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd') }), DEFAULTS))
        const crlf = entryOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd').replace(/\n/g, '\r\n') }), DEFAULTS))
        expect(crlf.hash).not.toBe(lf.hash)
    })
})

describe('what the intake refuses, and why', () => {
    test('a binary member refuses the whole entry and names the member', () => {
        const refusal = refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd'), 'img.png': new Uint8Array([0xff, 0xfe, 0x00, 0x01]) }), DEFAULTS))
        expect(refusal).toMatchObject({ reason: 'files-refused', refused: [{ name: 'img.png', reason: 'binary' }] })
    })

    test('an encrypted member is refused', () => {
        const zip = zipOf({ 'SKILL.md': skillMd('my-skill', 'd') }).slice()
        const view = new DataView(zip.buffer)
        let end = zip.length - 22
        while (view.getUint32(end, true) !== 0x06054b50) {
            end--
        }
        const central = view.getUint32(end + 16, true)
        view.setUint16(central + 8, view.getUint16(central + 8, true) | 1, true)
        expect(refusalOf(intakeLibraryZip(zip, DEFAULTS))).toMatchObject({ reason: 'files-refused', refused: [{ reason: 'encrypted' }] })
    })

    test('a file over the file limit is refused with the limit in the detail', () => {
        const limits = readLibraryLimits({ fileBytes: 1024 }).limits
        const refusal = refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd'), 'big.md': 'x'.repeat(2048) }), limits))
        expect(refusal).toMatchObject({ reason: 'files-refused', refused: [{ name: 'big.md', reason: 'too-large' }] })
        expect(JSON.stringify(refusal)).toContain('1024')
    })

    test('no SKILL.md, two SKILL.md, a SKILL.md too deep and a file outside the one top folder', () => {
        expect(refusalOf(intakeLibraryZip(zipOf({ 'a.md': 'x' }), DEFAULTS))).toEqual({ reason: 'no-skill-md' })
        expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd'), 'sub/SKILL.md': skillMd('other', 'd') }), DEFAULTS)))
            .toMatchObject({ reason: 'multiple-skill-md' })
        expect(refusalOf(intakeLibraryZip(zipOf({ 'a/b/SKILL.md': skillMd('my-skill', 'd') }), DEFAULTS))).toEqual({ reason: 'no-skill-md' })
        expect(refusalOf(intakeLibraryZip(zipOf({ 'pack/SKILL.md': skillMd('my-skill', 'd'), 'stray.md': 'x' }), DEFAULTS))).toEqual({ reason: 'bad-layout' })
    })

    test('frontmatter refusals keep their named reasons', () => {
        expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('Bad_Name', 'd') }), DEFAULTS))).toEqual({ reason: 'frontmatter', refusal: 'bad-name' })
        expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': 'no header\n' }), DEFAULTS))).toEqual({ reason: 'frontmatter', refusal: 'no-frontmatter' })
        expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', '123') }), DEFAULTS))).toEqual({ reason: 'frontmatter', refusal: 'frontmatter-field-type' })
    })

    test('every bundled name, the Iris skills included, is refused', () => {
        const bundled = [...bundledFor('iris'), ...bundledFor('workspace')]
        expect(bundled.length).toBeGreaterThan(0)
        for (const skill of bundled) {
            expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd(skill.name, 'd') }), DEFAULTS))).toEqual({ reason: 'bundled-name', name: skill.name })
        }
    })

    test('the entry file count and entry byte limits refuse', () => {
        const files = { 'SKILL.md': skillMd('my-skill', 'd'), 'a.md': 'x', 'b.md': 'y' }
        expect(refusalOf(intakeLibraryZip(zipOf(files), readLibraryLimits({ entryFiles: 2 }).limits))).toEqual({ reason: 'too-many-files', files: 3, limit: 2 })
        const limits = readLibraryLimits({ entryBytes: 1024 }).limits
        expect(refusalOf(intakeLibraryZip(zipOf({ 'SKILL.md': skillMd('my-skill', 'd'), 'a.md': 'x'.repeat(1000), 'b.md': 'y'.repeat(1000) }), limits)))
            .toMatchObject({ reason: 'entry-too-large', limit: 1024 })
    })

    test('not a zip is an archive refusal', () => {
        expect(refusalOf(intakeLibraryZip(text('plainly not a zip archive at all'), DEFAULTS))).toMatchObject({ reason: 'archive', archive: 'not-a-zip' })
    })
})
