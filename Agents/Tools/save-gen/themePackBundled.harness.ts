/**
 * Generator of the bundled built-in theme packs `src/ts/themePack/bundled/<slug>.risutheme` for Origin Navy, Banana Cocoa,
 * Scratch White, Office Sheet and Terran Eclipse: each archive holds a manifest and, for each area its SPECS row names, the docs sheet of
 * docs/design/<area>/themes (preprocessed to LF, as preprocessCss does), plus the fonts and extra files that row names. Built with the shared builder src/ts/themePack/fixtures/packBuilder.ts (fflate
 * zipSync, deflate level 9, a local-field DOS time so the bytes are the same in every time zone, fixed entry order).
 * A spec may also name a popups sheet (docs/design/popups/themes/<slug>.css, written last among the sheets) but never alone: a pack
 * with no screen area is refused at intake (MC-3123), so such a spec throws.
 *
 * Extra files (spec.files) come from one of two sources. A repository-relative string is read from the checkout, as it always was,
 * and must stay inside it (a `..` escape throws). A file outside the checkout is an absolute path and must carry a pin,
 * `{ path, size, sha256 }`: the harness reads the bytes and throws unless the byte length and the SHA-256 both match, so a swapped
 * or truncated file never reaches an archive. An absolute string with no pin, or a pin whose path is not absolute, throws.
 *
 * Writes only through `writeGoldenFile` (exclusive create, refused under any repository) and only when
 * THEMEPACK_BUNDLED_GENERATE=1, so a run of the whole save-gen folder generates nothing. The run has two phases: every spec is built
 * and checked first (reads, pins, determinism), and only then is the output directory chosen and the files written, so a failure in
 * the first phase writes no file and creates no directory. Before the first write the harness also checks that no target file
 * already exists in the output directory; if one does it throws and writes nothing. The archives are copied into
 * src/ts/themePack/bundled/ by hand, and the size and SHA-256 this harness prints are written by hand into
 * src/ts/themePack/builtins.ts and src/ts/themePack/bundled/README.md.
 *
 * Run (repository root; RTB_GOLDENS_OUT names an output directory outside every repository, else a fresh temp one is used):
 *   $env:THEMEPACK_BUNDLED_GENERATE = '1'
 *   node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/themePackBundled.harness.ts
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { goldenOutDir, writeGoldenFile } from 'src/ts/drive/tests/rtb/goldenOut'
import { zipPack } from 'src/ts/themePack/fixtures/packBuilder'

const GENERATE = process.env.THEMEPACK_BUNDLED_GENERATE === '1'
/** The repository root: the run command starts there. */
const ROOT = `${process.cwd().replace(/\\/g, '/')}/`

/** A file outside the checkout, by absolute path, with the size and SHA-256 its bytes must have. */
interface PinnedSource {
    readonly path: string
    readonly size: number
    readonly sha256: string
}
/** A repository-relative path (read from the checkout), or an absolute path with its pin. */
type FileSource = string | PinnedSource

interface BundledSpec {
    readonly slug: string
    readonly name: string
    readonly modes: readonly ('light' | 'dark')[]
    /** The areas whose docs sheet (docs/design/<area>/themes/<slug>.css) the archive carries. */
    readonly areas: readonly BundledArea[]
    /** Manifest tile colours; without them the install derives the tile from the chat sheet. */
    readonly colors?: { readonly main: string; readonly secondary: string }
    /** Manifest `fonts` entries, as data. */
    readonly fonts?: readonly Record<string, unknown>[]
    /** Extra archive entries (fonts, images) keyed by archive path, written after the sheets. */
    readonly files?: Readonly<Record<string, FileSource>>
}

/** The area sheets in archive entry order; popups goes last and cannot stand alone. */
const AREA_ORDER = ['chat', 'settings', 'studio', 'home', 'popups'] as const
type BundledArea = (typeof AREA_ORDER)[number]

const SPECS: readonly BundledSpec[] = [
    { slug: 'origin-navy', name: 'Origin Navy', modes: ['dark'], areas: ['chat', 'settings', 'studio', 'home', 'popups'] },
    {
        slug: 'banana-cocoa',
        name: 'Banana Cocoa',
        modes: ['light'],
        areas: ['chat', 'settings', 'studio', 'home', 'popups'],
        colors: { main: '#FFE14D', secondary: '#BCCEDD' },
        fonts: [
            {
                file: 'fonts/GowunDodum-Regular-subset.woff2',
                license: 'SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
                attribution:
                    'Gowun Dodum, modified (subset) version: reduced to the 2,350 KS X 1001 Hangul syllables plus Basic Latin, Latin-1 Supplement, General Punctuation, CJK Symbols and Punctuation, Halfwidth and Fullwidth Forms and Hangul Compatibility Jamo, and converted to WOFF2. Copyright 2021 The Gowun Dodum Project Authors (https://github.com/yangheeryu/Gowun-Dodum). No Reserved Font Name is declared in its licence. Original: google/fonts ofl/gowundodum.',
            },
        ],
        files: {
            'fonts/GowunDodum-Regular-subset.woff2': 'theme-packs/sources/banana-cocoa/GowunDodum-Subset.woff2',
            'fonts/OFL.txt': 'theme-packs/sources/banana-cocoa/OFL.txt',
        },
    },
    {
        slug: 'scratch-white', name: 'Scratch White', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'],
        fonts: [{
            file: 'fonts/NanumPenScript-Regular.ttf',
            license: 'SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
            attribution: 'Nanum Pen Script. Copyright (c) 2010, NHN Corporation. Reserved Font Names include Nanum and NanumPen (see fonts/OFL.txt). The unmodified file published in google/fonts ofl/nanumpenscript.',
        }],
        files: {
            'fonts/NanumPenScript-Regular.ttf': 'theme-packs/sources/scratch-white/NanumPenScript-Regular.ttf',
            'fonts/OFL.txt': 'theme-packs/sources/scratch-white/OFL.txt',
            'images/paper-fibre.png': 'theme-packs/sources/scratch-white/paper-fibre.png',
            'images/NOTICE.txt': 'theme-packs/sources/scratch-white/NOTICE.txt',
        },
    },
    { slug: 'office-sheet', name: 'Office Sheet', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'] },
    {
        slug: 'terran-eclipse',
        name: 'Terran Eclipse',
        modes: ['dark'],
        areas: ['chat', 'settings', 'studio', 'home', 'popups'],
        fonts: [
            {
                file: 'fonts/BarlowCondensed-Medium.woff2',
                license: 'SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
                attribution:
                    'Barlow Condensed Medium. Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow). The unmodified file published in jpt/barlow fonts/woff2.',
            },
            {
                file: 'fonts/BarlowCondensed-SemiBold.woff2',
                license: 'SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
                attribution:
                    'Barlow Condensed SemiBold. Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow). The unmodified file published in jpt/barlow fonts/woff2.',
            },
        ],
        files: {
            'fonts/BarlowCondensed-Medium.woff2': 'theme-packs/sources/terran-eclipse/BarlowCondensed-Medium.woff2',
            'fonts/BarlowCondensed-SemiBold.woff2': 'theme-packs/sources/terran-eclipse/BarlowCondensed-SemiBold.woff2',
            'fonts/OFL.txt': 'theme-packs/sources/terran-eclipse/OFL.txt',
            'images/scanline.png': 'theme-packs/sources/terran-eclipse/scanline.png',
        },
    },
    {
        slug: 'aqua-halo', name: 'Aqua Halo', modes: ['light'], areas: ['chat', 'settings', 'studio', 'home', 'popups'],
        fonts: [
            {
                file: 'fonts/SUIT-Regular.woff2',
                license: 'SIL Open Font License, Version 1.1 (OFL-1.1; the full text is fonts/SUIT-OFL.txt)',
                attribution: 'SUIT Regular, version 2.0.5 (name table Version 2.040). Copyright (c) 2022, SUNN (http://sun.fo/suit), with Reserved Font Name SUIT. The unmodified file from https://github.com/sun-typeface/SUIT/tree/v2.0.5/fonts/static/woff2 (SHA-256 7a1971b4e54d6d797f105f2d8ad2fc5f5d6fd532195f582d74f4403177e83185).',
            },
            {
                file: 'fonts/SUIT-Bold.woff2',
                license: 'SIL Open Font License, Version 1.1 (OFL-1.1; the full text is fonts/SUIT-OFL.txt)',
                attribution: 'SUIT Bold, version 2.0.5 (name table Version 2.040). Copyright (c) 2022, SUNN (http://sun.fo/suit), with Reserved Font Name SUIT. The unmodified file from https://github.com/sun-typeface/SUIT/tree/v2.0.5/fonts/static/woff2 (SHA-256 044e7df5d44e38ea371e9d808165fdec8d05257589bdad21da8f3b79ad4000de).',
            },
        ],
        files: {
            'fonts/SUIT-Regular.woff2': 'theme-packs/sources/aqua-halo/SUIT-Regular.woff2',
            'fonts/SUIT-Bold.woff2': 'theme-packs/sources/aqua-halo/SUIT-Bold.woff2',
            'fonts/SUIT-OFL.txt': 'theme-packs/sources/aqua-halo/OFL.txt',
        },
    },
    {
        slug: 'elemental-ivory', name: 'Elemental Ivory', modes: ['dark'], areas: ['chat', 'settings', 'studio', 'home', 'popups'],
        fonts: [
            {
                file: 'fonts/Philosopher-Regular.ttf',
                license: 'OFL-1.1: SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
                attribution: 'Philosopher Regular, version 2.001. Copyright 2011 The Philosopher Project Authors (https://github.com/alexeiva/philosopher). The unmodified file published in google/fonts ofl/philosopher at commit 8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5 (https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/philosopher). SHA-256 e1cba0b5003b5694f1d6cc0fbe629f78362ad38a9ffd4d0cb7abfd9698a575ed, 111676 bytes.',
            },
            {
                file: 'fonts/Philosopher-Bold.ttf',
                license: 'OFL-1.1: SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)',
                attribution: 'Philosopher Bold, version 2.001. Copyright 2011 The Philosopher Project Authors (https://github.com/alexeiva/philosopher). The unmodified file published in google/fonts ofl/philosopher at commit 8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5 (https://github.com/google/fonts/tree/8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5/ofl/philosopher). SHA-256 2277c78b95657274b949f40b64b58d18fe7bbe0ec968c104d38906ec700024ea, 110068 bytes.',
            },
        ],
        files: {
            'fonts/Philosopher-Regular.ttf': 'theme-packs/sources/elemental-ivory/Philosopher-Regular.ttf',
            'fonts/Philosopher-Bold.ttf': 'theme-packs/sources/elemental-ivory/Philosopher-Bold.ttf',
            'fonts/OFL.txt': 'theme-packs/sources/elemental-ivory/OFL.txt',
            'images/starfield.png': 'theme-packs/sources/elemental-ivory/starfield.png',
            'images/corner-tl.png': 'theme-packs/sources/elemental-ivory/corner-tl.png',
            'images/corner-br.png': 'theme-packs/sources/elemental-ivory/corner-br.png',
        },
    },
]

/** The same input-stream preprocessing as preprocessCss in src/ts/themePack/index.ts, kept local so the harness does not load the validator. */
function preprocess(css: string): string {
    return css.replace(/\r\n|\r|\f/g, '\n').replace(/\u0000/g, '\ufffd')
}

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

/** The bytes of one extra file: a relative string from inside the checkout, or a pinned absolute path whose size and SHA-256 must match. */
function readSource(archivePath: string, source: FileSource): Uint8Array {
    if (typeof source === 'string') {
        if (path.isAbsolute(source)) {
            throw new Error(`${archivePath}: the absolute source ${source} needs a pin { path, size, sha256 }`)
        }
        const resolved = path.resolve(ROOT, source)
        const inside = path.relative(path.resolve(ROOT), resolved)
        if (inside === '' || /^\.\.(?:[\\/]|$)/.test(inside) || path.isAbsolute(inside)) {
            throw new Error(`${archivePath}: the source ${source} resolves outside the checkout; name a file outside it by an absolute pinned path`)
        }
        return new Uint8Array(readFileSync(`${ROOT}${source}`))
    }
    if (!path.isAbsolute(source.path)) {
        throw new Error(`${archivePath}: the pin's path ${source.path} is not absolute`)
    }
    const bytes = new Uint8Array(readFileSync(source.path))
    if (bytes.length !== source.size) {
        throw new Error(`${archivePath}: ${source.path} is ${bytes.length} bytes, the pin says ${source.size}`)
    }
    const actual = sha256(bytes)
    if (actual !== source.sha256) {
        throw new Error(`${archivePath}: ${source.path} has sha256 ${actual}, the pin says ${source.sha256}`)
    }
    return bytes
}

/** Entry order: manifest.json, the area sheets in AREA_ORDER, then the extra files. Each sheet is the preprocessed docs sheet, so the working tree's CRLF never reaches the pack. */
function buildPack(spec: BundledSpec): Uint8Array {
    if (!spec.areas.some((area) => area !== 'popups')) {
        throw new Error(`${spec.slug}: a pack with no screen area is refused at intake (a popups sheet cannot stand alone)`)
    }
    const manifest = {
        kind: 'risutheme',
        format: 1,
        id: `risutanium.${spec.slug}`,
        name: spec.name,
        version: '1.0.0',
        license: 'GPL-3.0',
        attribution: 'RisuTanium contributors',
        modes: spec.modes,
        ...(spec.colors === undefined ? {} : { colors: spec.colors }),
        fonts: spec.fonts ?? [],
    }
    const entries: Record<string, string | Uint8Array> = { 'manifest.json': `${JSON.stringify(manifest, null, 2)}\n` }
    for (const area of AREA_ORDER.filter((a) => spec.areas.includes(a))) {
        const sheet = preprocess(readFileSync(`${ROOT}docs/design/${area}/themes/${spec.slug}.css`, 'utf8'))
        expect(sheet.includes('\r'), `${spec.slug} ${area} still holds a CR`).toBe(false)
        entries[`${area}.css`] = sheet
    }
    for (const [archivePath, source] of Object.entries(spec.files ?? {})) entries[archivePath] = readSource(archivePath, source)
    return zipPack(entries)
}

describe.skipIf(!GENERATE)('bundled built-in theme pack generation (THEMEPACK_BUNDLED_GENERATE=1)', () => {
    test('writes one .risutheme archive per SPECS row', () => {
        // Phase 1: build and check every spec; a throw here has written nothing and created no directory.
        const built = SPECS.map((spec) => {
            const bytes = buildPack(spec)
            expect(buildPack(spec), `${spec.slug} is not deterministic`).toEqual(bytes)
            return { spec, bytes }
        })
        const slugs = new Set(built.map(({ spec }) => spec.slug))
        if (slugs.size !== built.length) throw new Error('two SPECS rows share a slug; nothing was written')
        // Phase 2: choose the directory, refuse an existing target before the first write, then write.
        const dir = goldenOutDir()
        for (const { spec } of built) {
            const target = path.join(dir, `${spec.slug}.risutheme`)
            if (existsSync(target)) {
                throw new Error(`${target} already exists; nothing was written`)
            }
        }
        for (const { spec, bytes } of built) {
            const file = writeGoldenFile(dir, `${spec.slug}.risutheme`, bytes)
            process.stdout.write(`pack file: ${file}\n`)
            process.stdout.write(`pack ${spec.slug} size: ${bytes.length} bytes\n`)
            process.stdout.write(`pack ${spec.slug} sha256: ${sha256(bytes)}\n`)
        }
    }, 120_000)
})
