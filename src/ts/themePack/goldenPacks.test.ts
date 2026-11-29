// @vitest-environment node
// Format guard: the two committed v1 packs are frozen bytes, and every later build must still accept them. The pinned
// size and SHA-256 are also written in goldens/README.md; the three must agree. The goldens are never regenerated.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { COLOUR_AREA_SPECS, lightProofText } from './colourAreas'
import { judgeAreaSheet, judgePackSheets, lintAreaPack } from './index'
import { intakePackBytes, type IntakeResult, type PackJudge } from './intake'
import { checkPackIcon, inspectIcon } from './packIcon'
import { shapeOnlySheet, shapeTokenNames } from './shapeMode'
import { handleJudgeRequest } from './worker/judgeHandler'

const GOLDENS = new URL('./goldens/', import.meta.url)

const PINNED = [
    { file: 'origin-navy.risutheme', id: 'risutanium.origin-navy', name: 'Origin Navy', modes: ['dark'], size: 7083, sha256: 'a3572fc7b4dfea788566a3bf707a806c91b4a26116470ccbc402ad62fb90a06b' },
    { file: 'banana-cocoa.risutheme', id: 'risutanium.banana-cocoa', name: 'Banana Cocoa', modes: ['light'], size: 13148, sha256: 'd8bda3ae97e300e619d13096eb6a79b56ee3d7fc1ded426080e2e04b6b9327d5' },
] as const

const judge: PackJudge = async (sheets) => judgePackSheets(sheets)

function bytesOf(file: string): Uint8Array {
    return new Uint8Array(readFileSync(new URL(file, GOLDENS)))
}

function acceptedPack(result: IntakeResult) {
    if (result.ok === false) throw new Error(`golden refused: ${JSON.stringify(result.refusals)}`)
    return result.pack
}

describe('T3-11 golden tile-v1 pack (icon and colours)', () => {
    const file = 'tile-v1.risutheme'
    const size = 2770
    const sha256 = '1c8ed6148098f26f8e58d71bcb7f21f39557f4f15d8b9300808c993f800ae3e3'

    it('keeps its pinned size and SHA-256, in the test and in the README', () => {
        const bytes = bytesOf(file)
        const readme = readFileSync(new URL('README.md', GOLDENS), 'utf8')
        expect(bytes.length).toBe(size)
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256)
        expect(readme).toContain(sha256)
        expect(readme).toContain(`${size} bytes`)
    })

    it('is accepted with its colours and icon read, and the icon passes the install-time check', async () => {
        const bytes = bytesOf(file)
        const pack = acceptedPack(await intakePackBytes(bytes, judge))
        expect(pack.manifest.tile).toStrictEqual({
            main: { kind: 'ok', value: '#3366ff' },
            secondary: { kind: 'ok', value: '#101820' },
            icon: { kind: 'ok', value: 'images/icon.png' },
        })
        expect([...pack.files.keys()]).toEqual(['images/icon.png'])

        const checked = await checkPackIcon(bytes, pack, 'images/icon.png')

        expect(checked.ok && checked.ext).toBe('png')
        expect(checked.ok && inspectIcon(checked.bytes, 'image/png')).toEqual({ width: 64, height: 64, animated: false })
    })
})

describe('T1-31 golden v1 packs', () => {
    const readme = readFileSync(new URL('README.md', GOLDENS), 'utf8')

    for (const golden of PINNED) {
        it(`${golden.file} keeps its pinned size and SHA-256, in the test and in the README`, () => {
            const bytes = bytesOf(golden.file)
            expect(bytes.length).toBe(golden.size)
            expect(createHash('sha256').update(bytes).digest('hex')).toBe(golden.sha256)
            expect(readme).toContain(golden.sha256)
            expect(readme).toContain(`${golden.size} bytes`)
        })

        // Both frozen packs are accepted whole: the plain-paint rule that refused the Banana Cocoa studio.css is removed (MC-2370, #560 PR2), and their bytes are unchanged.
        it(`${golden.file} is accepted with its chat, studio, settings and home sheets judged and none skipped`, async () => {
            const pack = acceptedPack(await intakePackBytes(bytesOf(golden.file), judge))
            expect(pack.manifest).toStrictEqual({
                format: 1,
                packId: golden.id,
                name: golden.name,
                version: '1.0.0',
                license: 'GPL-3.0',
                attribution: 'RisuTanium contributors',
                modes: [...golden.modes],
                fonts: [],
                tile: { main: { kind: 'absent' }, secondary: { kind: 'absent' }, icon: { kind: 'absent' } },
            })
            expect(pack.sheets.chat?.result.ok).toBe(true)
            expect(pack.sheets.studio?.result.ok).toBe(true)
            expect(pack.sheets.settings?.result.ok).toBe(true)
            expect(pack.sheets.home?.result.ok, JSON.stringify(pack.sheets.home?.result.errors)).toBe(true)
            // a shipped pack carries no finding at all: the notes channel is absent, not empty
            for (const sheet of [pack.sheets.chat, pack.sheets.studio, pack.sheets.settings, pack.sheets.home]) expect(sheet?.result.notes, `${golden.file}`).toBeUndefined()
            expect(pack.skippedAreas).toEqual([])
            expect(pack.files.size).toBe(0)
            expect(pack.size.warn).toBe(false)
        })
    }
})

// The frozen Banana Cocoa home.css sets scroll-snap-type, which Rule SCOPE allows since MC-4146, so the sheet is accepted whole.
describe('the frozen Banana Cocoa home sheet (MC-4146)', () => {
    const homeSheet = (): string => strFromU8(unzipSync(bytesOf('banana-cocoa.risutheme'))['home.css'])

    it('GP-1: names scroll-snap-type and is accepted by the home judge with no refusal', () => {
        expect(homeSheet()).toMatch(/scroll-snap-type/)
        const result = lintAreaPack('home', homeSheet(), 'banana-cocoa')
        expect(result.errors, JSON.stringify(result.errors)).toEqual([])
        expect(result.ok).toBe(true)
    })
})

// The app defines the names the frozen Banana Cocoa home sheet reads (MC-5119). The sheet goes through the worker entry with the
// jobs apply.ts builds: the plain sheet, the light proof (no context, the area's proof declarations before the canonical text)
// and the shape subset. A Home job never carries a context, so each is judged over the dark-base entries.
describe('the frozen Banana Cocoa home sheet through the judge worker (MC-5119)', () => {
    it('GL1: the plain sheet, its light proof and its shape variant are accepted with no notes', () => {
        const home = strFromU8(unzipSync(bytesOf('banana-cocoa.risutheme'))['home.css'])
        const canonical = judgeAreaSheet('home', home, undefined, 'home').canonical
        const response = handleJudgeRequest({
            id: 1,
            jobs: [
                { label: 'home#dark', area: 'home', text: home },
                { label: 'home#light', area: 'home', text: lightProofText(COLOUR_AREA_SPECS.home.lightProofDeclarations!, canonical) },
                { label: 'home#shape', area: 'home', text: shapeOnlySheet(canonical, shapeTokenNames('home')) },
            ],
        })
        if (response.ok === false) throw new Error(`judge request refused: ${response.error}`)
        for (const label of ['home#dark', 'home#light', 'home#shape']) {
            const verdict = response.results[label].result
            expect(verdict.ok, `${label}: ${JSON.stringify(verdict.errors)}`).toBe(true)
            expect(verdict.notes, label).toBeUndefined()
        }
    })
})

// Intake judges studio.css whole at install (MC-3121). The frozen Banana Cocoa studio.css holds plain colours and fills on reach parts; MC-2370 refused them, and since #560 PR2 the rule is removed, so the frozen bytes install whole.
describe('the frozen Studio sheets after the plain-paint rule is removed', () => {
    it('RG3: intake accepts the frozen Banana Cocoa archive whole, studio.css included', async () => {
        const result = await intakePackBytes(bytesOf('banana-cocoa.risutheme'), judge)
        if (result.ok === false) throw new Error(`expected the frozen Banana Cocoa archive to be accepted: ${JSON.stringify(result.refusals)}`)
        expect(result.pack.sheets.studio?.result.ok).toBe(true)
    })

    const PLAIN_PAINT = /\(MC-2313, MC-2370\)/
    const studioSheet = (file: string): string => strFromU8(unzipSync(bytesOf(file))['studio.css'])

    it('RG1 (REPRO): the Banana Cocoa Studio sheet is accepted and no plain-paint reason is given', () => {
        const result = lintAreaPack('studio', studioSheet('banana-cocoa.risutheme'), 'banana-cocoa')
        expect(result.errors, JSON.stringify(result.errors)).toEqual([])
        expect(result.ok).toBe(true)
        expect([...result.errors, ...(result.notes ?? [])].filter((e) => PLAIN_PAINT.test(e.why))).toEqual([])
    })

    it('RG2 (GUARD, accepted before and after): the Origin Navy Studio sheet is accepted', () => {
        const result = lintAreaPack('studio', studioSheet('origin-navy.risutheme'), 'origin-navy')
        expect(result.ok, JSON.stringify(result.errors)).toBe(true)
    })
})
