// @vitest-environment node
// The built-in packs: the bundled archives, their pins, and the listing that points at them. T3B-1.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import * as builtinsModule from './builtins'
import { BUILTIN_PACKS, builtinPackById } from './builtins'
import { cr, parseHexColour, type Rgba } from './colour'
import { lightProofText } from './colourAreas'
import { decls } from './csslit'
import {
    BUILTIN_ROWS, builtinArchiveBytesForTests, builtinSheetForTests, CHAT_ONLY_DARK_SHEET, CHAT_ONLY_LIGHT_SHEET, frozenOfficeSheetForTests, NAVY_STUDIO_FROZEN,
} from './fixtures/bundledPacks'
import { judgeAreaSheet, judgePackSheets, preprocessCss, THEME_AREAS, type JudgedArea } from './index'
import { intakePackBytes, type PackJudge, type VerifiedPack } from './intake'
import { AREA_LIGHT_DECLARATIONS, wantsLightBase } from './lightBase'
import { STATE_ATTRIBUTES } from './stateAttributes'
import { deriveTileColours } from './tileColours'

const GOLDENS = new URL('./goldens/', import.meta.url)
const BUNDLED_README = readFileSync(new URL('./bundled/README.md', import.meta.url), 'utf8')
const judge: PackJudge = async (sheets) => judgePackSheets(sheets)

interface GoldenManifest { id: string; name: string; version: string; license: string; attribution: string; modes: string[] }

function golden(slug: string): { manifest: GoldenManifest } {
    const entries = unzipSync(new Uint8Array(readFileSync(new URL(`${slug}.risutheme`, GOLDENS))))
    return { manifest: JSON.parse(strFromU8(entries['manifest.json'])) as GoldenManifest }
}

async function acceptedBundled(slug: string): Promise<VerifiedPack> {
    const result = await intakePackBytes(builtinArchiveBytesForTests(slug), judge)
    if (result.ok === false) throw new Error(`bundled ${slug} refused: ${JSON.stringify(result.refusals)}`)
    return result.pack
}

const EACH_PACK = BUILTIN_PACKS.map((pack) => [pack.slug, pack] as const)

describe('T3B-1 the built-in packs', () => {
    it('are exactly the BUILTIN_ROWS data rows, with the ids the settings and I2 use', () => {
        expect(BUILTIN_PACKS.map((pack) => pack.id)).toEqual(BUILTIN_ROWS.map((row) => row.id))
        expect(BUILTIN_PACKS.map((pack) => pack.slug)).toEqual(BUILTIN_ROWS.map((row) => row.slug))
        expect(BUILTIN_PACKS.map((pack) => [...pack.modes])).toEqual(BUILTIN_ROWS.map((row) => [...row.modes]))
    })

    it('the four shipped packs stay listed in order (a compatibility pin: ids are stored in settings)', () => {
        expect(BUILTIN_PACKS.slice(0, 4).map((pack) => pack.id)).toEqual(['builtin:origin-navy', 'builtin:banana-cocoa', 'builtin:scratch-white', 'builtin:office-sheet'])
    })

    // The golden packs are frozen bytes of an earlier pack layout: only the pack id is shared, so a later edit of a sheet or a
    // version never reaches back into them (MC-2540).
    it.each(['origin-navy', 'banana-cocoa'])('%s: the bundled manifest id equals the id of its golden manifest', async (slug) => {
        const bundled = await acceptedBundled(slug)
        expect(golden(slug).manifest.id).toBe(`risutanium.${slug}`)
        expect(bundled.manifest.packId).toBe(golden(slug).manifest.id)
    })

    // Build-time guard: the bytes that run are the bytes judged here, so a sheet that gains a note or a refusal fails this test
    // instead of breaking a built-in at runtime. A note is a validator defect to fix, not a reason to tone a pack down (MC-3419).
    it.each(BUILTIN_ROWS.map((row) => [row.slug, row] as const))('%s: the bundled archive passes the intake with every sheet judged ok, no note, no skipped area, and the areas, files and resources its row names', async (slug, row) => {
        const accepted = await acceptedBundled(slug)
        expect(accepted.skippedAreas).toEqual([])
        expect(Object.keys(accepted.sheets).sort()).toEqual([...row.areas].sort())
        let resources = 0
        for (const [area, sheet] of Object.entries(accepted.sheets)) {
            expect(sheet.result.errors, area).toEqual([])
            expect(sheet.result.ok, area).toBe(true)
            expect(sheet.result.notes, area).toBeUndefined()
            resources += sheet.resources.length
        }
        expect(resources).toBe(row.resources)
        expect(accepted.files.size).toBe(row.files)
    })

    it('carry a listing of the archive and its pins only: the module exports no sheet text', () => {
        expect(Object.keys(builtinsModule).sort()).toEqual(['BUILTIN_PACKS', 'builtinPackById'])
        for (const pack of BUILTIN_PACKS) {
            expect(Object.keys(pack).sort()).toEqual(['archive', 'attribution', 'id', 'license', 'mainColor', 'modes', 'name', 'secondaryColor', 'slug', 'version'])
            expect(Object.keys(pack.archive).sort()).toEqual(['sha256', 'size', 'url'])
        }
    })

    it.each(EACH_PACK)('%s: the listing equals the bundled manifest', async (slug, pack) => {
        const { manifest } = await acceptedBundled(slug)
        expect({ id: pack.id, name: pack.name, version: pack.version, license: pack.license, attribution: pack.attribution, modes: [...pack.modes] })
            .toEqual({ id: `builtin:${slug}`, name: manifest.name, version: manifest.version, license: manifest.license, attribution: manifest.attribution, modes: manifest.modes })
        expect(manifest.packId).toBe(`risutanium.${slug}`)
    })

    // The tile follows the install rule (themePackInstallFlow tileColoursOf): both manifest colours if given, else derived from the judged chat sheet.
    it.each(EACH_PACK)('%s: the tile colours follow the install rule over the bundled archive', async (slug, pack) => {
        const { manifest, sheets } = await acceptedBundled(slug)
        const given = { main: manifest.tile.main.kind === 'ok' ? manifest.tile.main.value : undefined, secondary: manifest.tile.secondary.kind === 'ok' ? manifest.tile.secondary.value : undefined }
        const derived = given.main !== undefined && given.secondary !== undefined ? {} : deriveTileColours(sheets.chat?.canonical ?? '')
        expect({ main: pack.mainColor, secondary: pack.secondaryColor }).toEqual({ main: given.main ?? derived.main, secondary: given.secondary ?? derived.secondary })
    })

    it('builtinPackById matches the id exactly and nothing else', () => {
        BUILTIN_ROWS.forEach((row, index) => expect(builtinPackById(row.id), row.id).toBe(BUILTIN_PACKS[index]))
        for (const id of ['builtin:nope', 'origin-navy', 'builtin:origin-navy ', 'BUILTIN:ORIGIN-NAVY', 'builtin:', '', 'archive:origin-navy']) {
            expect(builtinPackById(id), id).toBeNull()
        }
    })
})

describe('T2 the archive pins agree in the listing, the file and the README', () => {
    it.each(EACH_PACK)('%s: size and SHA-256', (slug, pack) => {
        const bytes = builtinArchiveBytesForTests(slug)
        expect(bytes.length).toBe(pack.archive.size)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(pack.archive.sha256)
        expect(BUNDLED_README).toContain(pack.archive.sha256)
        expect(BUNDLED_README).toContain(`${pack.archive.size} bytes`)
    })

    it.each(EACH_PACK)('%s: the listing URL names the bundled file', (slug, pack) => {
        expect(pack.archive.url).toContain(`${slug}.risutheme`)
    })
})
const NEW_BUILTINS = [
    { slug: 'scratch-white', name: 'Scratch White', index: 2, mainColor: '#1f4aa8', secondaryColor: '#fdfdfa' },
    { slug: 'office-sheet', name: 'Office Sheet', index: 3, mainColor: '#1a55ba', secondaryColor: '#f3f4f6' },
] as const

function docsSheet(area: JudgedArea, slug: string): string {
    return readFileSync(new URL(`../../../docs/design/${area}/themes/${slug}.css`, import.meta.url), 'utf8')
}

function rootValue(canonical: string, prop: string): string | undefined {
    return decls(canonical).find((d) => d.ctx.selector.trim() === ':root' && d.prop === prop)?.value.trim()
}

function hex(canonical: string, prop: string): Rgba {
    const value = rootValue(canonical, prop)
    const parsed = value === undefined ? null : parseHexColour(value)
    if (!parsed) throw new Error(`${prop} is not a hex colour in the sheet: ${value}`)
    return parsed
}

describe('MC-2521 the reference-free built-ins', () => {
    it.each(NEW_BUILTINS)('$slug: present, appended in order, with the planned metadata and tile colours', ({ slug, name, index, mainColor, secondaryColor }) => {
        const pack = builtinPackById(`builtin:${slug}`)
        expect(pack).not.toBeNull()
        expect(pack).toBe(BUILTIN_PACKS[index])
        expect({ name: pack?.name, version: pack?.version, license: pack?.license, attribution: pack?.attribution, modes: [...(pack?.modes ?? [])], mainColor: pack?.mainColor, secondaryColor: pack?.secondaryColor })
            .toEqual({ name, version: '1.0.0', license: 'GPL-3.0', attribution: 'RisuTanium contributors', modes: ['light'], mainColor, secondaryColor })
    })

    it('office-sheet: the chat sheet is the docs sheet, registers no font and names no message font', () => {
        expect(builtinSheetForTests('office-sheet', 'chat')).toBe(preprocessCss(docsSheet('chat', 'office-sheet')))
        const judged = judgeAreaSheet('chat', builtinSheetForTests('office-sheet', 'chat'))
        expect(judged.fontFaceBlocks).toHaveLength(0)
        expect(judged.resources).toHaveLength(0)
    })

    it('scratch-white: the chat sheet is the docs sheet and the pack carries its font and texture', () => {
        expect(builtinSheetForTests('scratch-white', 'chat')).toBe(preprocessCss(docsSheet('chat', 'scratch-white')))
        const judged = judgeAreaSheet('chat', builtinSheetForTests('scratch-white', 'chat'))
        expect(judged.fontFaceBlocks).toHaveLength(1)
        expect(judged.resources).toHaveLength(2)
    })

    // The font and its licence are the unmodified upstream files, pinned apart from the archive pin, so a font swapped in
    // together with regenerated archive pins still fails here.
    it('scratch-white: the bundled font, its OFL text and the texture are the pinned bytes', () => {
        const entries = unzipSync(builtinArchiveBytesForTests('scratch-white'))
        const pinOf = (name: string) => {
            const bytes = entries[name]
            expect(bytes, name).toBeDefined()
            return { size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
        }
        expect(pinOf('fonts/NanumPenScript-Regular.ttf')).toEqual({ size: 3201664, sha256: '6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43' })
        expect(pinOf('fonts/OFL.txt')).toEqual({ size: 4534, sha256: 'eeacf16032901d0ed0456876ec77b8f0fda6b3fecec7d972f8543eb602e6c30f' })
        expect(pinOf('images/paper-fibre.png')).toEqual({ size: 11454, sha256: 'bbef5c9da146640065bfbd97a2cdc345eed555f209af971146fc237dd57bbc4d' })
    })

    it('Scratch White sets its handwriting as the message font', () => {
        const css = builtinSheetForTests('scratch-white', 'chat')
        expect(decls(css).filter((d) => d.prop === '--chat-message-font').map((d) => d.value.trim())).toEqual(['"pack-nanumpen", sans-serif'])
    })
})

describe('MC-2524 the docs sheets of the new packs are accepted in every area', () => {
    const cases = NEW_BUILTINS.flatMap(({ slug }) => THEME_AREAS.map((area) => [slug, area] as const))
    it.each(cases)('%s / %s', (slug, area) => {
        const judged = judgeAreaSheet(area, docsSheet(area, slug))
        expect(judged.result.errors).toEqual([])
        expect(judged.result.ok).toBe(true)
        expect(judged.result.notes).toBeUndefined()
    })
})

describe('MC-2522/MC-2523 the designed palette and contrast of the new chat sheets', () => {
    const canonicalOf = (slug: string): string => judgeAreaSheet('chat', docsSheet('chat', slug)).canonical

    it('Scratch White pins its palette', () => {
        const scratch = canonicalOf('scratch-white')
        expect(rootValue(scratch, '--pack-paper')).toBe('#fdfdfa')
        expect(rootValue(scratch, '--nexus-canvas')).toBe('#fdfdfa')
        expect(rootValue(scratch, '--nexus-text')).toBe('#3b3e44')
        expect(rootValue(scratch, '--nexus-text-secondary')).toBe('#50545c')
        expect(rootValue(scratch, '--nexus-text-muted')).toBe('#5c6068')
        expect(rootValue(scratch, '--nexus-accent-rgb')).toBe('31 74 168')
        expect(rootValue(scratch, '--nexus-danger-rgb')).toBe('163 35 28')
        expect(rootValue(scratch, '--color-surface-sheet')).toBe('#ffffff')
        expect(rootValue(scratch, '--color-surface-toast')).toBe('#e6edf8')
    })

    it('Scratch White text meets 4.5:1 on its paper, sheet and toast', () => {
        const scratch = canonicalOf('scratch-white')
        for (const surface of ['--pack-paper', '--color-surface-sheet', '--color-surface-toast', '--color-surface-bar']) {
            for (const text of ['--nexus-text', '--nexus-text-secondary', '--nexus-text-muted', '--nexus-ring', '--color-warning']) {
                expect(cr(hex(scratch, text), hex(scratch, surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5)
            }
        }
    })

    it('Office Sheet carries light-only, non-branded chat tokens', () => {
        const office = canonicalOf('office-sheet')
        expect(rootValue(office, '--color-scheme')).toBe('light')
        expect(rootValue(office, '--nexus-canvas')).toBe('#f3f4f6')
        expect(rootValue(office, '--nexus-ring')).toBe('#1a55ba')
    })

    it('Office Sheet text meets 4.5:1 on its bar, page and desk', () => {
        const office = canonicalOf('office-sheet')
        for (const surface of ['--nexus-canvas', '--pack-page', '--pack-desk']) {
            for (const text of ['--nexus-text', '--nexus-text-secondary', '--nexus-text-muted', '--nexus-ring']) {
                expect(cr(hex(office, text), hex(office, surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5)
            }
        }
    })
})

describe('T8 each bundled sheet is the docs sheet, and the downloadable pack manifests match the built-in metadata (the Scratch White pack adds the font block)', () => {
    const packEntries = (slug: string): Record<string, Uint8Array> => unzipSync(new Uint8Array(readFileSync(new URL(`../../../theme-packs/${slug}.risutheme`, import.meta.url))))

    const SHEET_CASES = BUILTIN_ROWS.flatMap((row) => row.areas.map((area) => [row.slug, area] as const))
    it.each(SHEET_CASES)('%s: the bundled %s sheet is the preprocessed docs sheet', (slug, area) => {
        expect(builtinSheetForTests(slug, area)).toBe(preprocessCss(docsSheet(area, slug)))
    })

    it.each(NEW_BUILTINS)('$slug: the pack manifest equals the built-in metadata', ({ slug }) => {
        const pack = builtinPackById(`builtin:${slug}`)
        const manifest = JSON.parse(strFromU8(packEntries(slug)['manifest.json'])) as GoldenManifest
        expect(manifest.id).toBe(`risutanium.${slug}`)
        expect({ name: manifest.name, version: manifest.version, license: manifest.license, attribution: manifest.attribution, modes: manifest.modes })
            .toEqual({ name: pack?.name, version: pack?.version, license: pack?.license, attribution: pack?.attribution, modes: [...(pack?.modes ?? [])] })
    })

    // The downloadable Scratch White is frozen at 1.0.0 by its archive pin; the bundled pack carries the current sheets.
    it('scratch-white: the pack chat.css ends with exactly the font block', () => {
        const block = readFileSync(new URL('../../../theme-packs/scratch-white.chat-font.css', import.meta.url), 'utf8')
        expect(strFromU8(packEntries('scratch-white')['chat.css']).endsWith(preprocessCss(block))).toBe(true)
    })
})

describe('FX-1 the frozen sheet fixtures are the 1.0 sheets of Origin Navy and Office Sheet', () => {
    // Tests that need "a chat-only pack" or an unchanging prefix read these instead of the shipped sheets, so they hold their
    // bytes when a shipped sheet is edited. A fixture that read a shipped sheet would pass every test that uses it and fail here.
    const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

    it.each([
        ['CHAT_ONLY_DARK_SHEET', CHAT_ONLY_DARK_SHEET, 'f287f2f8f24654e903af4091e5cea1e2298f322b30bd868ac52c69726bc0b7e8'],
        ['NAVY_STUDIO_FROZEN', NAVY_STUDIO_FROZEN, '1fad229323a24d2aae0a5c517c5cfffe68c8e2ee6ae06b86f7b1c79f22025932'],
        ['CHAT_ONLY_LIGHT_SHEET', CHAT_ONLY_LIGHT_SHEET, '692f7b95ae1bef5ae0340c54b7b7794c17ff0d83dff6ce347891e3a402a71ea4'],
        ['frozen Office home', frozenOfficeSheetForTests('home'), '319cb9b7c6f19152a23c3b0f5aef70bf7d361cd8accb9ec129f95094691104bd'],
        ['frozen Office settings', frozenOfficeSheetForTests('settings'), 'df36cce790e6e16ac2114b10f590d9f527d0c202be1ca57cae14345ece473c5c'],
        ['frozen Office studio', frozenOfficeSheetForTests('studio'), '28afab8704dac0ae0bd94b2c04671a7e5a7de1146751628d042183b0ece634b9'],
    ] as const)('%s', (_name, text, digest) => {
        expect(sha(text)).toBe(digest)
    })
})

describe('K1-C Origin Navy and Office Sheet: the current-item pairs and the Settings switch knob', () => {
    const canonicalOf = (slug: string, area: 'home' | 'settings' | 'studio'): string => judgeAreaSheet(area, builtinSheetForTests(slug, area), undefined, area).canonical

    it.each([
        ['office-sheet', '#1a55ba', '#ffffff'],
        ['origin-navy', '#44475a', '#f8f8f2'],
    ] as const)('%s: the drawer and tree-row current-item pairs are the pack pair and meet 4.5:1', (slug, fill, ink) => {
        for (const [area, fillRole, inkRole] of [['home', '--home-drawer-current', '--home-on-drawer-current'], ['studio', '--studio-row-current', '--studio-on-row-current']] as const) {
            const canonical = canonicalOf(slug, area)
            expect(hex(canonical, fillRole), `${area} ${fillRole}`).toEqual(parseHexColour(fill))
            expect(hex(canonical, inkRole), `${area} ${inkRole}`).toEqual(parseHexColour(ink))
            expect(cr(hex(canonical, inkRole), hex(canonical, fillRole)), `${area} pair`).toBeGreaterThanOrEqual(4.5)
        }
    })

    // The knob against the fills it sits on, as they paint: for a light pack, the area's light base under the pack's own :root
    // values (the light proof text, where the last unconditional :root declaration wins); for a dark pack, the pack's own values.
    it.each([['office-sheet'], ['origin-navy']] as const)('%s: the switch knob is 3:1 on the on track and on the off-row fills', (slug) => {
        const canonical = canonicalOf(slug, 'settings')
        const text = wantsLightBase(BUILTIN_ROWS.find((row) => row.slug === slug)!.modes) ? lightProofText(AREA_LIGHT_DECLARATIONS.settings, canonical) : canonical
        const effective = (prop: string): Rgba => {
            const value = decls(text).filter((d) => d.ctx.selector.trim() === ':root' && d.ctx.at.length === 0 && d.prop === prop).at(-1)?.value.trim()
            const parsed = value === undefined ? null : parseHexColour(value)
            if (!parsed) throw new Error(`${prop} does not resolve to a hex colour: ${value}`)
            return parsed
        }
        const knob = effective('--settings-swatch')
        for (const fill of ['--settings-selected', '--settings-raised', '--settings-panel']) {
            expect(cr(knob, effective(fill)), `--settings-swatch on ${fill}`).toBeGreaterThanOrEqual(3)
        }
    })
})

describe('B1 Origin Navy and Office Sheet mark every listed state pair in the sheet of the area that owns the part', () => {
    const PAIRS = STATE_ATTRIBUTES.map((site) => [site.part, site.attribute] as const)
    it.each(['origin-navy', 'office-sheet'].flatMap((slug) => PAIRS.map(([part, attribute]) => [slug, part, attribute] as const)))('%s: [data-part="%s"][%s] has exactly one rule', (slug, part, attribute) => {
        const row = BUILTIN_ROWS.find((candidate) => candidate.slug === slug)!
        const compound = `[data-part="${part}"][${attribute}]`
        const hits = row.areas.filter((area) => decls(judgeAreaSheet(area, builtinSheetForTests(slug, area), undefined, area).canonical)
            .some((d) => d.ctx.selector.split(',').some((selector) => selector.trim() === compound)))
        expect(hits).toHaveLength(1)
    })
})