// @vitest-environment node
// The downloadable packs in theme-packs/ are shipped bytes, first built at 1.0.0 by Agents/Tools/save-gen/themePackDownloads.harness.ts
// with the real pack builder. In #968 (MC-5392) the home.css of each was edited in place to drop its dead html[data-theme] rules, so the
// harness no longer reproduces them: the pins and the D-5 rows are the authority. The pinned size and SHA-256 are also written in
// theme-packs/README.md; the three must agree. The pack files are read with node:fs only, and nothing in src imports them.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { rangeSourceFrom } from '../drive/rtb/rangeSource'
import { judgeAreaSheet, judgePackSheets, THEME_AREAS } from './index'
import { intakePackBytes, readVerifiedFile, type IntakeResult, type PackJudge, type VerifiedPack } from './intake'
import { scopePass } from './scope'
import { PACK_SELECTOR_ATTRIBUTES } from './stateAttributes'
import { zipPack } from './fixtures/packBuilder'

const PACKS_DIR = new URL('../../../theme-packs/', import.meta.url)

const FONT = { path: 'fonts/NanumPenScript-Regular.ttf', size: 3201664, sha256: '6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43' } as const
const OFL = { path: 'fonts/OFL.txt', size: 4534, sha256: 'eeacf16032901d0ed0456876ec77b8f0fda6b3fecec7d972f8543eb602e6c30f' } as const
const FONT_LICENSE = 'SIL Open Font License, Version 1.1 (the full text is fonts/OFL.txt)'
const FONT_ATTRIBUTION = 'Nanum Pen Script. Copyright (c) 2010, NHN Corporation. Reserved Font Names include Nanum and NanumPen (see fonts/OFL.txt). The unmodified file published in google/fonts ofl/nanumpenscript.'

const PACKS = [
    {
        slug: 'scratch-white', file: 'scratch-white.risutheme', id: 'risutanium.scratch-white', name: 'Scratch White',
        size: 1316976, sha256: '7605a68cca0e29a378887e7844c880c69950eaea1de0ad22eae4e51a57f6ebef',
        fonts: [{ file: FONT.path, license: FONT_LICENSE, attribution: FONT_ATTRIBUTION }],
        entries: ['manifest.json', 'chat.css', 'studio.css', 'settings.css', 'home.css', FONT.path, OFL.path],
        fileKeys: [FONT.path],
    },
    {
        slug: 'office-sheet', file: 'office-sheet.risutheme', id: 'risutanium.office-sheet', name: 'Office Sheet',
        size: 5993, sha256: '8df345f942d23d953b11eedd79006ebe6afe95a1ba1867eea1eb4ea475000a05',
        fonts: [],
        entries: ['manifest.json', 'chat.css', 'studio.css', 'settings.css', 'home.css'],
        fileKeys: [] as string[],
    },
] as const

const judge: PackJudge = async (sheets) => judgePackSheets(sheets)

function packBytes(file: string): Uint8Array {
    return new Uint8Array(readFileSync(new URL(file, PACKS_DIR)))
}

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

function acceptedPack(result: IntakeResult): VerifiedPack {
    if (result.ok === false) throw new Error(`pack refused: ${JSON.stringify(result.refusals)}`)
    return result.pack
}

describe('D-1 the downloadable packs keep their pinned size and SHA-256, in the test and in the README', () => {
    const readme = readFileSync(new URL('README.md', PACKS_DIR), 'utf8')

    for (const pack of PACKS) {
        it(pack.file, () => {
            const bytes = packBytes(pack.file)
            expect(bytes.length).toBe(pack.size)
            expect(sha256(bytes)).toBe(pack.sha256)
            expect(readme).toContain(pack.sha256)
            expect(readme).toContain(`${pack.size} bytes`)
        })
    }

    it('the font pins are in the README too', () => {
        for (const pin of [FONT, OFL]) {
            expect(readme).toContain(pin.sha256)
            expect(readme).toContain(`${pin.size} bytes`)
        }
    })
})

describe('D-2 intake accepts each pack with its chat, studio, settings and home sheets judged and none skipped', () => {
    for (const pack of PACKS) {
        it(pack.file, async () => {
            const accepted = acceptedPack(await intakePackBytes(packBytes(pack.file), judge))
            expect(accepted.manifest).toStrictEqual({
                format: 1,
                packId: pack.id,
                name: pack.name,
                version: '1.0.0',
                license: 'GPL-3.0',
                attribution: 'RisuTanium contributors',
                modes: ['light'],
                fonts: pack.fonts,
                tile: { main: { kind: 'absent' }, secondary: { kind: 'absent' }, icon: { kind: 'absent' } },
            })
            expect(accepted.sheets.chat?.result.ok).toBe(true)
            expect(accepted.sheets.studio?.result.ok).toBe(true)
            expect(accepted.sheets.settings?.result.ok).toBe(true)
            expect(accepted.sheets.home?.result.ok, JSON.stringify(accepted.sheets.home?.result.errors)).toBe(true)
            expect(accepted.skippedAreas).toEqual([])
            expect(accepted.size.warn).toBe(false)
            expect([...accepted.files.keys()]).toEqual(pack.fileKeys)
        })
    }
})

describe('C6 the settings.css of each downloadable pack passes Rule SCOPE for settings (the pattern token file is a settings app token file)', () => {
    for (const pack of PACKS) {
        it(pack.file, () => {
            const css = strFromU8(unzipSync(packBytes(pack.file))['settings.css'])
            const judged = judgeAreaSheet('settings', css, undefined, 'settings')
            expect(judged.result.errors).toEqual([])
            expect(scopePass('settings', judged.canonical, [])).toEqual([])
        })
    }
})

describe('D-3 the Scratch White archive: the font and its licence are the pinned bytes, in the harness entry order', () => {
    const pack = PACKS[0]

    it('the font passes the second-pass read as font/ttf with the pinned size and SHA-256', async () => {
        const bytes = packBytes(pack.file)
        const accepted = acceptedPack(await intakePackBytes(bytes, judge))
        const source = rangeSourceFrom({ size: bytes.length, read: async (start, end) => bytes.subarray(start, end) })
        const read = await readVerifiedFile(source, accepted, FONT.path)
        expect(read.ok).toBe(true)
        if (read.ok) {
            expect(read.mime).toBe('font/ttf')
            expect(read.bytes.length).toBe(FONT.size)
            expect(sha256(read.bytes)).toBe(FONT.sha256)
        }
    })

    it('fonts/OFL.txt is present and pinned', () => {
        const ofl = unzipSync(packBytes(pack.file))[OFL.path]
        expect(ofl.length).toBe(OFL.size)
        expect(sha256(ofl)).toBe(OFL.sha256)
    })

    for (const each of PACKS) {
        it(`${each.file}: entry order`, () => {
            expect(Object.keys(unzipSync(packBytes(each.file)))).toEqual(each.entries)
        })
    }

    it('the chat sheet ends with the font block file and registers the one family', () => {
        const chat = strFromU8(unzipSync(packBytes(pack.file))['chat.css'])
        const block = readFileSync(new URL('scratch-white.chat-font.css', PACKS_DIR), 'utf8').replace(/\r\n/g, '\n')
        expect(chat.endsWith(block)).toBe(true)
        // The downloadable Scratch White is frozen at 1.0.0 by its archive pin; the bundled pack carries the current sheets.
    })
})

describe('D-4 every studio, settings and home entry of the pinned download is accepted and names no image', () => {
    // The downloadable Scratch White and Office Sheet are frozen at 1.0.0 by their archive pins; the bundled packs carry the current sheets.
    for (const pack of PACKS.filter((each) => each.slug !== 'scratch-white')) {
        for (const area of THEME_AREAS.filter((each) => each !== 'chat')) {
            it(`${pack.slug} / ${area}`, () => {
                const entry = strFromU8(unzipSync(packBytes(pack.file))[`${area}.css`])
                expect(entry).not.toContain('images/')
                expect(entry).not.toContain('pack-nanumpen')
                const judged = judgeAreaSheet(area, entry)
                expect(judged.result.errors).toEqual([])
                expect(judged.result.ok).toBe(true)
            })
        }
    }

    it('the Office Sheet chat entry of the pinned download is accepted and names no image', () => {
        const entry = strFromU8(unzipSync(packBytes('office-sheet.risutheme'))['chat.css'])
        expect(entry).not.toContain('images/')
        const judged = judgeAreaSheet('chat', entry, undefined, 'chat')
        expect(judged.result.errors).toEqual([])
        expect(judged.result.ok).toBe(true)
    })
})

// D-5 (#968, MC-5392): the shipped downloads differ from their 1.0.0 build only by the dead html[data-theme] rules removed from home.css.
const ENTRY_PINS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    'scratch-white.risutheme': {
        'manifest.json': '6b5474afd87272433bb98971bcb64dfd8a9cd20693d9480e5a2b35f724b10383',
        'chat.css': '88d699a7c30659fd7f60c69e36ba3bf5bf6ad2172fe17c101eab3ad9dd166415',
        'studio.css': '1faef053d87966d1b6b0d4f5e805dbdd19fa73dca94ede28d7b1e7c4ff73e921',
        'settings.css': 'a016d57af0a17657fcf50c9bac870371663c17a45135908a2b4c62e5d5a00996',
        'home.css': 'd37b2647518e904a7c6cd3577a266d8cd5885a81edb36e6da03ecc45a902670c',
        [FONT.path]: FONT.sha256,
        [OFL.path]: OFL.sha256,
    },
    'office-sheet.risutheme': {
        'manifest.json': '1ecd1c7e82b511fb20ee8b093a596fae7d354618aee6f5cec3c67b58901b5158',
        'chat.css': '692f7b95ae1bef5ae0340c54b7b7794c17ff0d83dff6ce347891e3a402a71ea4',
        'studio.css': '28afab8704dac0ae0bd94b2c04671a7e5a7de1146751628d042183b0ece634b9',
        'settings.css': 'df36cce790e6e16ac2114b10f590d9f527d0c202be1ca57cae14345ece473c5c',
        'home.css': '23e79c16bf6533231d697921f6b3fec9b762750cce5fa9796d1b884051e0ce33',
    },
}

describe('D-5a the home.css of each download names no attribute a pack selector may not name', () => {
    // The scan is the structure pass's own name regex over the sheet with strings and comments removed.
    const EXEMPT = ['data-part-critical', 'data-own-scheme']
    for (const pack of PACKS) {
        it(pack.file, () => {
            const home = strFromU8(unzipSync(packBytes(pack.file))['home.css'])
            expect(home).not.toContain('data-theme')
            const flat = home.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '""')
            const names = [...flat.matchAll(/\[\s*([^\]=~|^$*\s"']*)/g)].map((match) => match[1].toLowerCase()).filter((name) => name.startsWith('data-'))
            const allowed: readonly string[] = [...PACK_SELECTOR_ATTRIBUTES, ...EXEMPT]
            expect(names.filter((name) => !allowed.includes(name))).toEqual([])
        })
    }
})

describe('D-5b every entry of each download has its pinned uncompressed SHA-256 (only home.css differs from the 1.0.0 build)', () => {
    for (const pack of PACKS) {
        it(pack.file, () => {
            const entries = unzipSync(packBytes(pack.file))
            const pins = ENTRY_PINS[pack.file]
            expect(Object.keys(entries)).toEqual(Object.keys(pins))
            for (const [name, bytes] of Object.entries(entries)) expect(sha256(bytes), name).toBe(pins[name])
        })
    }
})

describe('D-5c each download is a canonical pack-builder product: re-zipping its entries gives the archive byte for byte', () => {
    for (const pack of PACKS) {
        it(pack.file, () => {
            const bytes = packBytes(pack.file)
            const rezipped = zipPack(Object.fromEntries(Object.entries(unzipSync(bytes))))
            expect(sha256(rezipped)).toBe(sha256(bytes))
            expect(rezipped.length).toBe(bytes.length)
        })
    }
})
