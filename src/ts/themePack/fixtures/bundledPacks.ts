// Test access to the bundled built-in archives (src/ts/themePack/bundled): the sheet an archive carries for an area, read with
// node:fs the way the Vitest setup reads the archive for the apply path. Tests that once read `pack.chatCss` use this.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strFromU8, unzipSync } from 'fflate'
import type { BuiltinPack } from '../builtins'
import type { JudgedArea } from '../index'
import { manifestText, validPackFiles, zipPack } from './packBuilder'

// A path, not a URL object: a jsdom test environment replaces `URL`, and node:fs rejects its instances.
const BUNDLED = join(dirname(fileURLToPath(import.meta.url)), '..', 'bundled')
const GOLDENS = join(dirname(fileURLToPath(import.meta.url)), '..', 'goldens')
const DOWNLOADS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'theme-packs')

/** What each bundled archive carries, as data. A new bundled pack is one row here; the generic rows read it. */
export interface BuiltinRow {
    slug: string
    id: string
    modes: readonly ('light' | 'dark')[]
    /** The areas whose sheet the archive carries. */
    areas: readonly JudgedArea[]
    /** Bundled files beyond the sheets (fonts, images). */
    files: number
    /** Resources the judged sheets hold. */
    resources: number
}

export const BUILTIN_ROWS: readonly BuiltinRow[] = [
    { slug: 'origin-navy', id: 'builtin:origin-navy', modes: ['dark'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 0, resources: 0 },
    { slug: 'banana-cocoa', id: 'builtin:banana-cocoa', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 1, resources: 5 },
    { slug: 'scratch-white', id: 'builtin:scratch-white', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 2, resources: 2 },
    { slug: 'office-sheet', id: 'builtin:office-sheet', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 0, resources: 0 },
    { slug: 'terran-eclipse', id: 'builtin:terran-eclipse', modes: ['dark'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 3, resources: 10 },
    { slug: 'aqua-halo', id: 'builtin:aqua-halo', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 2, resources: 10 },
    { slug: 'elemental-ivory', id: 'builtin:elemental-ivory', modes: ['dark'], areas: ['chat', 'settings', 'studio', 'home', 'popups'], files: 5, resources: 11 },
]

/** The bundled archive's bytes. */
export function builtinArchiveBytesForTests(slug: string): Uint8Array {
    return new Uint8Array(readFileSync(join(BUNDLED, `${slug}.risutheme`)))
}

/** The archive's `<area>.css` text. Throws when the archive carries no sheet for the area. */
export function builtinSheetForTests(slug: string, area: JudgedArea): string {
    const entry = unzipSync(builtinArchiveBytesForTests(slug))[`${area}.css`]
    if (entry === undefined) {
        throw new Error(`bundled ${slug} carries no ${area}.css`)
    }
    return strFromU8(entry)
}

export interface SyntheticBuiltinOptions {
    slug?: string
    modes?: readonly ('light' | 'dark')[]
    /** Overrides the pinned size, the pinned SHA-256 or the URL, to model an archive that does not match its pins. */
    size?: number
    sha256?: string
    url?: string
}

/** A built-in listing entry over `archive`, read through a `data:` URL by the real reader and pinned to the archive's own size and hash. */
export function syntheticBuiltinForTests(archive: Uint8Array, options: SyntheticBuiltinOptions = {}): BuiltinPack {
    const slug = options.slug ?? 'synthetic'
    return {
        id: `builtin:${slug}`, slug, name: 'Synthetic', version: '1.0.0', license: 'MIT', attribution: 'x', modes: options.modes ?? ['dark'],
        mainColor: '#000000', secondaryColor: '#ffffff',
        archive: {
            url: options.url ?? `data:application/octet-stream;base64,${Buffer.from(archive).toString('base64')}`,
            size: options.size ?? archive.length,
            sha256: options.sha256 ?? createHash('sha256').update(archive).digest('hex'),
        },
    }
}

/** A built-in whose archive is a valid pack holding `chat` as its chat sheet. */
export function syntheticBuiltinOfSheetForTests(chat: string, options: SyntheticBuiltinOptions = {}): BuiltinPack {
    const modes = options.modes ?? ['dark']
    return syntheticBuiltinForTests(zipPack(validPackFiles({ 'manifest.json': manifestText({ name: 'Synthetic', modes: [...modes] }), 'chat.css': chat })), { ...options, modes })
}

/** The `<entry>` text of a frozen pack file: shipped bytes, pinned by `goldenPacks.test.ts` and `downloadPacks.test.ts`. */
function frozenEntryText(dir: string, file: string, entry: string): string {
    const bytes = unzipSync(new Uint8Array(readFileSync(join(dir, file))))[entry]
    if (bytes === undefined) {
        throw new Error(`${file} carries no ${entry}`)
    }
    return strFromU8(bytes)
}

/**
 * A chat-only dark sheet, for a test that needs "a pack that carries only chat" or a dark chat stand-in. It is the chat sheet of
 * the frozen Origin Navy golden, which is the chat sheet the built-in Origin Navy shipped before it carried five areas.
 */
export const CHAT_ONLY_DARK_SHEET = frozenEntryText(GOLDENS, 'origin-navy.risutheme', 'chat.css')

/** A chat-only light sheet: the chat sheet of the frozen Office Sheet download, which is what the built-in Office Sheet shipped before it carried five areas. */
export const CHAT_ONLY_LIGHT_SHEET = frozenEntryText(DOWNLOADS, 'office-sheet.risutheme', 'chat.css')

/** The studio sheet of the frozen Origin Navy golden: a stable dark studio sheet for tests that prepend one to hostile input. */
export const NAVY_STUDIO_FROZEN = frozenEntryText(GOLDENS, 'origin-navy.risutheme', 'studio.css')

/** The sheet of the frozen Office Sheet download for a non-chat area. */
export function frozenOfficeSheetForTests(area: Exclude<JudgedArea, 'chat' | 'popups'>): string {
    return frozenEntryText(DOWNLOADS, 'office-sheet.risutheme', `${area}.css`)
}

/** A built-in carrying only the chat sheet of the given tone, for a test that needs a chat-only built-in (no bundled pack is chat-only any more). */
export function chatOnlyBuiltinForTests(tone: 'light' | 'dark'): BuiltinPack {
    return syntheticBuiltinOfSheetForTests(tone === 'light' ? CHAT_ONLY_LIGHT_SHEET : CHAT_ONLY_DARK_SHEET, { slug: `chat-only-${tone}`, modes: [tone] })
}

/** One committed element per screen area the bundled archive carries, plus the popups overlay elements: one per variant (colour and shape), not one per area. */
export function builtinElementCountForTests(slug: string): number {
    const row = BUILTIN_ROWS.find((candidate) => candidate.slug === slug)
    if (row === undefined) {
        throw new Error(`no bundled row for ${slug}`)
    }
    const POPUPS_OVERLAY_VARIANTS = 2
    const screenAreas = row.areas.filter((area) => area !== 'popups').length
    return screenAreas + (row.areas.includes('popups') ? POPUPS_OVERLAY_VARIANTS : 0)
}