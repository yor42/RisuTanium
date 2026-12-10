import { zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import {
    classifyZipPath, clashingNames, exportPaths, planZipImport, readZipDirectory, readZipEntry, resolveClashes, ZipEntryError, zipFiles,
    type PlannedFile, type ZipFileEntry,
} from './assetZip'

const ALLOWED = ['png', 'mp3', 'css']
const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)
const blobOf = (bytes: Uint8Array): Blob => new Blob([bytes as BlobPart])

// Built like the real producer: a ZIP written by fflate with deflated entries and directory entries.
function archive(files: Record<string, string>): Uint8Array {
    const input: Record<string, Uint8Array> = {}
    for (const [name, text] of Object.entries(files)) {
        // Incompressible filler after the marker, so an entry is long enough to be cut inside its data.
        const filler = Uint8Array.from({ length: 300 }, (_, i) => (i * 7919 + name.length * 31) % 251)
        const body = new Uint8Array(4 + filler.length)
        body.set(bytesOf(text.slice(0, 4)))
        body.set(filler, 4)
        input[name] = body
    }
    return zipSync(input)
}

async function readAll(blob: Blob, entries: readonly ZipFileEntry[]): Promise<Map<string, string | ZipEntryError>> {
    const out = new Map<string, string | ZipEntryError>()
    for (const entry of entries) {
        try {
            out.set(entry.name, new TextDecoder().decode(await readZipEntry(blob, entry, 1 << 20)).slice(0, 4))
        } catch (error) {
            out.set(entry.name, error as ZipEntryError)
        }
    }
    return out
}

describe('T6c-N1 paths', () => {
    test('a traversal or absolute name is refused and listed; directories become folders', () => {
        expect(classifyZipPath('../x.png')).toEqual({ ok: false, reason: 'unsafe-path' })
        expect(classifyZipPath('a/../../x.png')).toEqual({ ok: false, reason: 'unsafe-path' })
        expect(classifyZipPath('/etc/x.png')).toEqual({ ok: false, reason: 'unsafe-path' })
        expect(classifyZipPath('C:\\x.png')).toEqual({ ok: false, reason: 'unsafe-path' })
        expect(classifyZipPath('Faces/')).toEqual({ ok: false, reason: 'directory' })
        expect(classifyZipPath('x.png')).toEqual({ ok: true, name: 'x.png', folder: null })
        expect(classifyZipPath('Faces/Old/x.png')).toEqual({ ok: true, name: 'x.png', folder: 'Faces / Old' })
        const entry = (name: string): ZipFileEntry => ({ name, method: 0, flags: 0, crc: 0, compressedSize: 0, uncompressedSize: 0, offset: 0, unreadable: null })
        const plan = planZipImport([entry('../a.png'), entry('b.exe'), entry('__MACOSX/._c.png'), entry('F/d.png')], ALLOWED)
        expect(plan.skipped.map((item) => item.reason)).toEqual(['unsafe-path', 'type', 'type'])
        expect(plan.files.map((file) => [file.name, file.folder])).toEqual([['d.png', 'F']])
    })
})

describe('T6c-N3 damage', () => {
    test('a corrupt entry is listed and the others read', async () => {
        const bytes = archive({ 'a.png': 'aaaa', 'b.png': 'bbbb', 'c.png': 'cccc', 'd.png': 'dddd' })
        const directory = await readZipDirectory(blobOf(bytes))
        expect(directory?.recovered).toBe(false)
        const second = directory?.entries[1] as ZipFileEntry
        const damaged = bytes.slice()
        damaged[second.offset + 30 + second.name.length + 2] ^= 0xFF
        const read = await readAll(blobOf(damaged), directory?.entries ?? [])
        expect(read.get('a.png')).toBe('aaaa')
        expect(read.get('b.png')).toBeInstanceOf(ZipEntryError)
        expect(read.get('c.png')).toBe('cccc')
        expect(read.get('d.png')).toBe('dddd')
    })

    test('a truncated archive keeps the entries read before the cut and lists the cut one', async () => {
        const bytes = archive({ 'a.png': 'aaaa', 'b.png': 'bbbb', 'c.png': 'cccc' })
        const full = await readZipDirectory(blobOf(bytes))
        const third = full?.entries[2] as ZipFileEntry
        const cut = bytes.slice(0, third.offset + 40)
        const directory = await readZipDirectory(blobOf(cut))
        expect(directory?.recovered).toBe(true)
        expect(directory?.truncated).toBe(true)
        const read = await readAll(blobOf(cut), directory?.entries ?? [])
        expect(read.get('a.png')).toBe('aaaa')
        expect(read.get('b.png')).toBe('bbbb')
        expect((read.get('c.png') as ZipEntryError).reason).toBe('truncated')
    })

    test('bytes that are not an archive give no directory, and a body larger than its declared size is refused', async () => {
        expect(await readZipDirectory(blobOf(bytesOf('not a zip at all, just text')))).toBeNull()
        const bytes = archive({ 'a.png': 'aaaa' })
        const directory = await readZipDirectory(blobOf(bytes))
        const entry = directory?.entries[0] as ZipFileEntry
        await expect(readZipEntry(blobOf(bytes), entry, 10)).rejects.toMatchObject({ reason: 'too-large' })
    })
})

describe('T6c-N5 clashes', () => {
    const file = (name: string, folder: string | null = null): PlannedFile => ({ entry: { name: `${folder ?? ''}/${name}`, method: 0, flags: 0, crc: 0, compressedSize: 0, uncompressedSize: 1, offset: 0, unreadable: null }, name, folder })

    test('a.png and A.PNG in different directories clash; so does an existing row', () => {
        const files = [file('a.png', 'X'), file('A.PNG', 'Y'), file('Hero.png')]
        const existing = [{ index: 3, name: 'hero.PNG' }]
        expect(clashingNames(files, existing)).toEqual(['A.PNG', 'Hero.png'])
    })

    test('skip keeps what is there and lists the later file; the first of two stays', () => {
        const result = resolveClashes([file('a.png', 'X'), file('A.PNG', 'Y'), file('Hero.png')], [{ index: 3, name: 'hero.png' }], 'skip')
        expect(result.inserts.map((item) => item.name)).toEqual(['a.png'])
        expect(result.skipped.map((item) => item.reason)).toEqual(['exists', 'exists'])
    })

    test('rename gives free names, replace swaps the existing row and lets a later entry win', () => {
        const renamed = resolveClashes([file('a.png'), file('A.png')], [{ index: 0, name: 'a (2).png' }], 'rename')
        expect(new Set(renamed.inserts.map((item) => item.name.toLowerCase())).size).toBe(2)
        const replaced = resolveClashes([file('Hero.png', 'X'), file('hero.png', 'Y')], [{ index: 3, name: 'hero.png' }], 'replace')
        expect(replaced.inserts).toEqual([])
        expect(replaced.replaces).toHaveLength(1)
        expect(replaced.replaces[0]).toMatchObject({ existingIndex: 3, file: { folder: 'Y' } })
        expect(replaced.skipped).toEqual([{ name: 'X/Hero.png', reason: 'replaced-later' }])
    })
})

describe('T6c-G1 round trip', () => {
    test('an exported then re-imported list has equal names, bytes and folders for names without a slash', async () => {
        const rows = [
            { name: 'hero.png', ext: 'png', folder: null },
            { name: 'smile.png', ext: 'png', folder: 'Faces' },
            { name: 'old.png', ext: 'png', folder: 'Faces / Old' },
            { name: 'theme', ext: 'css', folder: null },
        ]
        const paths = exportPaths(rows)
        expect(paths.map((item) => item.path)).toEqual(['hero.png', 'Faces/smile.png', 'Faces/Old/old.png', 'theme.css'])
        const zip = zipFiles(paths.map((item, at) => ({ path: item.path, bytes: bytesOf(`body-${at}`) })))
        const directory = await readZipDirectory(blobOf(zip))
        const plan = planZipImport(directory?.entries ?? [], ALLOWED)
        expect(plan.skipped).toEqual([])
        expect(plan.files.map((file) => [file.name, file.folder])).toEqual([['hero.png', null], ['smile.png', 'Faces'], ['old.png', 'Faces / Old'], ['theme.css', null]])
        for (const [at, file] of plan.files.entries()) {
            expect(new TextDecoder().decode(await readZipEntry(blobOf(zip), file.entry, 1000))).toBe(`body-${at}`)
        }
    })

    test('rows that share a path under the fold are numbered; a slash in a name never makes a directory', () => {
        const paths = exportPaths([{ name: 'a.png', ext: 'png', folder: null }, { name: 'A.png', ext: 'png', folder: null }, { name: 'x/y.png', ext: 'png', folder: null }])
        expect(paths.map((item) => item.path)).toEqual(['a.png', 'A (2).png', 'x_y.png'])
    })
})
