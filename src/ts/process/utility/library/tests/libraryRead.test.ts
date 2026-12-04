import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'

const world = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), reads: [] as string[], failRead: false }))

vi.mock(import('../../../../stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
}) as unknown as typeof import('../../../../stores.svelte'))
vi.mock(import('../../../../storage/store/appStore'), () => ({
    getAppStore: async () => ({
        read: async (key: string) => {
            world.reads.push(key)
            if (world.failRead) {
                throw new Error('store down')
            }
            return { bytes: world.files.get(key) ?? null }
        },
    }),
}) as unknown as typeof import('../../../../storage/store/appStore'))

import type { LibraryRecord } from '../libraryRecord'
import { clearLibraryReadMemo, libraryContentHash, readLibraryEntry, readLibraryFile, unpackLibraryZip } from '../libraryRead'

// T24 and T24+: reading one entry back. The zip is built by zipSync, the producer the import uses.

const encoder = new TextEncoder()
const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

const FILES = [{ path: 'SKILL.md', text: '---\nname: my-skill\ndescription: d\n---\nbody\n' }, { path: 'ref/a.md', text: 'alpha\r\nbeta' }]

function zipOf(files: readonly { path: string, text: string }[], options: { corrupt?: string } = {}): Uint8Array {
    const entries: Record<string, Uint8Array> = {}
    for (const file of files) {
        entries[file.path] = encoder.encode(file.text)
    }
    const zip = zipSync(entries)
    if (options.corrupt !== undefined) {
        const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
        const name = encoder.encode(options.corrupt)
        for (let at = 0; at + 30 < zip.length; at++) {
            if (view.getUint32(at, true) === 0x04034b50 && view.getUint16(at + 26, true) === name.length
                && zip.subarray(at + 30, at + 30 + name.length).every((byte, index) => byte === name[index])) {
                const start = at + 30 + name.length + view.getUint16(at + 28, true)
                zip.fill(0xff, start, start + 4)
            }
        }
    }
    return zip
}

function recordFor(zip: Uint8Array, files: readonly { path: string, text: string }[] = FILES, over: Partial<LibraryRecord> = {}): LibraryRecord {
    return {
        v: 1, id: 'u1', kind: 'skill', name: 'my-skill', description: 'd', hash: libraryContentHash(files), bytes: 10, files: files.length,
        importedAt: 1, source: { type: 'zip', name: 'my.zip' }, asset: `assets/sk-${sha(zip)}.risuskill`, ...over,
    }
}

function store(record: LibraryRecord, bytes: Uint8Array): void {
    world.files.set(record.asset, bytes)
}

beforeEach(() => {
    world.files.clear()
    world.reads.length = 0
    world.failRead = false
    clearLibraryReadMemo()
})

describe('unpackLibraryZip', () => {
    const BOM = [0xef, 0xbb, 0xbf]

    test('a text that starts with U+FEFF, stored without the extra BOM, does not read back as the hashed text; with it, it does', () => {
        // The reader drops one BOM, so it yields U+FEFF + "hello" only when the stored bytes carry two.
        const hash = libraryContentHash([{ path: 'a.md', text: '﻿hello' }])
        const bare = zipSync({ 'a.md': new Uint8Array([...BOM, ...encoder.encode('hello')]) })
        expect(unpackLibraryZip(bare, hash)).toBeNull()
        const doubled = zipSync({ 'a.md': new Uint8Array([...BOM, ...BOM, ...encoder.encode('hello')]) })
        expect(unpackLibraryZip(doubled, hash)).toEqual([{ path: 'a.md', text: '﻿hello' }])
    })
})

describe('readLibraryEntry', () => {
    test('a good entry reads back every file as stored', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip)
        store(record, zip)
        const read = await readLibraryEntry(record)
        expect(read.ok && read.files.slice().sort((a, b) => a.path.localeCompare(b.path))).toEqual([FILES[1], FILES[0]].sort((a, b) => a.path.localeCompare(b.path)))
    })

    test('an absent asset is missing', async () => {
        const record = recordFor(zipOf(FILES))
        expect(await readLibraryEntry(record)).toEqual({ ok: false, reason: 'missing' })
    })

    test('bytes whose sha is not the stem are damaged', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip)
        const flipped = zip.slice()
        flipped[0] ^= 0xff
        store(record, flipped)
        expect(await readLibraryEntry(record)).toEqual({ ok: false, reason: 'damaged' })
    })

    test('a record hash that the files do not give is damaged even when the stem matches', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip, FILES, { hash: 'f'.repeat(64) })
        store(record, zip)
        expect(await readLibraryEntry(record)).toEqual({ ok: false, reason: 'damaged' })
    })

    test('a store that throws is a read failure, never a throw', async () => {
        world.failRead = true
        const read = await readLibraryEntry(recordFor(zipOf(FILES)))
        expect(read).toMatchObject({ ok: false, reason: 'readFailed' })
    })

    test('the memo serves the verified zip until it is cleared', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip)
        store(record, zip)
        await readLibraryEntry(record)
        await readLibraryEntry(record)
        expect(world.reads).toEqual([record.asset])
        clearLibraryReadMemo()
        await readLibraryEntry(record)
        expect(world.reads).toEqual([record.asset, record.asset])
    })
})

describe('readLibraryFile', () => {
    test('T24+: only the requested file is inflated, so a damaged other member does not matter', async () => {
        const files = [{ path: 'a.md', text: 'a'.repeat(400) }, { path: 'b.md', text: 'b'.repeat(400) }]
        const zip = zipOf(files, { corrupt: 'b.md' })
        const record = recordFor(zip, files)
        store(record, zip)
        expect(await readLibraryFile(record, 'a.md')).toEqual({ ok: true, text: 'a'.repeat(400), truncated: false })
        clearLibraryReadMemo()
        expect(await readLibraryEntry(record)).toEqual({ ok: false, reason: 'damaged' })
    })

    test('T24+: a stem mismatch is damaged before any member is read', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip)
        const flipped = zip.slice()
        flipped[flipped.length - 1] ^= 0xff
        store(record, flipped)
        expect(await readLibraryFile(record, 'SKILL.md')).toEqual({ ok: false, reason: 'damaged' })
    })

    test('an unknown path, an absent asset and invalid UTF-8 answer with their reasons', async () => {
        const zip = zipOf(FILES)
        const record = recordFor(zip)
        expect(await readLibraryFile(record, 'SKILL.md')).toEqual({ ok: false, reason: 'missing' })
        store(record, zip)
        expect(await readLibraryFile(record, 'nope.md')).toEqual({ ok: false, reason: 'no-such-file' })
        for (const inherited of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
            expect(await readLibraryFile(record, inherited)).toEqual({ ok: false, reason: 'no-such-file' })
        }
        const badZip = zipSync({ 'bin.md': new Uint8Array([0xc3, 0x28]) })
        const badRecord = recordFor(badZip)
        store(badRecord, badZip)
        expect(await readLibraryFile(badRecord, 'bin.md')).toEqual({ ok: false, reason: 'damaged' })
    })

    test('output is capped and the cut never splits a surrogate pair', async () => {
        const files = [{ path: 'long.md', text: 'x'.repeat(10) + '\u{1F600}'.repeat(5) }]
        const zip = zipOf(files)
        const record = recordFor(zip, files)
        store(record, zip)
        expect(await readLibraryFile(record, 'long.md', 5)).toEqual({ ok: true, text: 'xxxxx', truncated: true })
        const cut = await readLibraryFile(record, 'long.md', 11)
        expect(cut).toEqual({ ok: true, text: 'x'.repeat(10), truncated: true })
    })
})
