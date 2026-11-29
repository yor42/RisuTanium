// @vitest-environment jsdom
/**
 * The light base and its eligibility (D1a). A light-only pack gets the light reference base only when "light base + the
 * pack's canonical sheet" passes the unchanged validator, the base first. REAL: lightBase.ts over chat-light-base.css, the
 * apply core, intake over `zipPack` archives, the validator (`judgePackSheets`). FAKED: the page store (an in-memory read).
 *
 * TD9 is a regression reproducer for `['light']` (before the base every pack was dark). TD5 and TD7 are new-unit guards.
 * TD8, TD10 and TD16b are compatibility guards: they pass before and after, because a pack that does not qualify keeps
 * today's dark base. TD8b and TD16 read the proof text of lightProofText: a name the pack sets on `:root` is left out of the
 * base's declarations, so a pack whose own inks fit its canvas qualifies (a mid-tone pack that sets every ink), while one that
 * leaves a base ink unset keeps the dark base (TD16b). TD18 pins the declarations-first order (it fails on the base only as a
 * by-product): a header paint that reads the muted text passes only with the base first.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { allowedTokenNames } from './appThemeNames'
import { BUILTIN_PACKS } from './builtins'
import { BUILTIN_ROWS, builtinSheetForTests, CHAT_ONLY_DARK_SHEET, CHAT_ONLY_LIGHT_SHEET } from './fixtures/bundledPacks'
import { cr, parseConcrete } from './colour'
import { judgeAreaSheet, judgePackSheets, type AreaSheetJudgement, type PackSheetsJudgement } from './index'
import type { PackJudge } from './intake'
import { judgeSessionOverForTests, type JudgeJob, type JudgeSession } from './judgeClient'
import { lightProofText } from './colourAreas'
import { AREA_LIGHT_DECLARATIONS, AREA_LIGHT_JUDGE_PREFIX, AREA_LIGHT_PINS, LIGHT_BASE_DECLARATIONS, LIGHT_BASE_JUDGE_PREFIX, POPUPS_LIGHT_TOKENS, POPUPS_OVERLAY_LIGHT_PINS, wantsLightBase } from './lightBase'
import { POPUPS_OVERLAY_ROLES, POPUPS_REGISTRY } from './registries/popups'
import { handleJudgeRequest } from './worker/judgeHandler'
import { preparePackSheet, type Prepared } from './apply'
import { manifestText, zipPack } from './fixtures/packBuilder'
import { chatElementOf } from './fixtures/packCommit'

const world = vi.hoisted(() => ({ files: new Map<string, Uint8Array>() }))

vi.mock('../storage/store/appStore', () => ({
    getAppStore: async () => ({
        read: async (key: string) => ({ bytes: world.files.get(key) ?? null, version: null }),
    }),
}))
vi.mock('../globalApi.svelte', () => ({ getFileSrc: vi.fn() }))

const realJudge: PackJudge = async (sheets) => judgePackSheets(sheets)
/** Answers a context job as the worker does, so a light pack's popups proof is judged for real. */
const realContextJudge = (job: JudgeJob & { context: 'light' }): AreaSheetJudgement => judgeAreaSheet(job.area, job.text, undefined, job.area, job.context)
const realSession = (judge: PackJudge): JudgeSession => judgeSessionOverForTests(judge, realContextJudge)

function store(modes: readonly string[], chat: string, extra: Readonly<Record<string, string>> = {}): string {
    const bytes = zipPack({ 'manifest.json': manifestText({ modes }), 'chat.css': chat, ...extra })
    const key = `assets/tp-${createHash('sha256').update(bytes).digest('hex')}.risutheme`
    world.files.set(key, bytes)
    return key
}

type Okay = Extract<Prepared, { ok: true }>

async function prepareArchive(modes: readonly string[], chat: string, judge: PackJudge = realJudge, isCurrent: () => boolean = () => true): Promise<Prepared | { ok: false; stale: true }> {
    return preparePackSheet({ kind: 'archive', key: store(modes, chat) }, realSession(judge), isCurrent)
}

async function baseOf(modes: readonly string[], chat: string, judge: PackJudge = realJudge): Promise<'light' | 'dark'> {
    const prepared = await prepareArchive(modes, chat, judge)
    expect('stale' in prepared).toBe(false)
    expect(prepared.ok).toBe(true)
    return chatElementOf(prepared as Okay).base
}

/** A light pack whose every colour the validator accepts alone and against the light base. */
const LIGHT_SHEET = ':root { --nexus-canvas: #fafafa; --color-surface-sheet: #ffffff; --color-surface-toast: #ffffff; --nexus-text: #000000; --nexus-text-secondary: #1a1d24; --nexus-text-muted: #000000; --nexus-ring: #102a60; --nexus-accent-rgb: 16 42 96; --nexus-accent: rgb(var(--nexus-accent-rgb)); --nexus-danger-rgb: 138 0 24; --nexus-danger: rgb(var(--nexus-danger-rgb)); --danger: #6a0012; --color-on-accent: #ffffff; --color-scheme: light; }\n'
/** Passes alone; against the base it fails because its canvas sits between the base ink and the pack ink. */
const MID_TONE_SHEET = ':root { --nexus-canvas: #969fae; --color-surface-sheet: #ffffff; --color-surface-toast: #ffffff; --nexus-text: #000000; --nexus-text-secondary: #1a1d24; --nexus-text-muted: #2a2d34; --nexus-ring: #102a60; --nexus-accent-rgb: 16 42 96; --nexus-accent: rgb(var(--nexus-accent-rgb)); --nexus-danger-rgb: 138 0 24; --nexus-danger: rgb(var(--nexus-danger-rgb)); --color-on-accent: #ffffff; --danger: #6a0012; --color-scheme: light; }\n'
/** The header reads the muted text on a mid paint. With the base first the pack's own muted (#000) is the applied value. */
const ORDER_SHEET = LIGHT_SHEET + '[data-part="chat-header"] { background-color: #9aa0b0 !important; color: var(--nexus-text-muted) !important; }\n'

let secondCalls = 0

beforeEach(() => {
    world.files.clear()
    secondCalls = 0
})

afterEach(() => {
    world.files.clear()
})

describe('the judge prefix', () => {
    test('TD7: the light base, as the judge reads it, passes alone and keeps the label names out', () => {
        const alone = judgeAreaSheet('chat', LIGHT_BASE_JUDGE_PREFIX, undefined, 'chat')
        expect(alone.result.ok).toBe(true)
        expect(LIGHT_BASE_JUDGE_PREFIX).not.toContain('--pattern-')
        expect(LIGHT_BASE_JUDGE_PREFIX.startsWith(':root {')).toBe(true)
        expect(LIGHT_BASE_JUDGE_PREFIX).toContain('--nexus-warm: #7a3b12')
    })

    test('TD7: the base inks keep their planned contrast on the canvas and on the sheet', () => {
        const value = (name: string): string => new RegExp(`${name}: ([^;]+);`).exec(LIGHT_BASE_JUDGE_PREFIX)![1].trim()
        const colour = (text: string): number[] => {
            const parsed = parseConcrete(text)
            if (parsed === null) throw new Error(`unparsable ${text}`)
            return parsed
        }
        const canvas = colour(value('--nexus-canvas'))
        const sheet = colour(value('--color-surface-sheet'))
        const floors: Array<[string, string, number]> = [
            ['--nexus-text', value('--nexus-text'), 14],
            ['--nexus-text-secondary', value('--nexus-text-secondary'), 8.5],
            ['--nexus-text-muted', value('--nexus-text-muted'), 6.5],
            ['--color-placeholder', value('--color-placeholder'), 6.5],
            ['--nexus-ring', value('--nexus-ring'), 7],
            ['--nexus-danger-rgb', `rgb(${value('--nexus-danger-rgb')})`, 5.9],
            ['--nexus-warning-rgb', `rgb(${value('--nexus-warning-rgb')})`, 5.5],
        ]
        for (const [name, text, floor] of floors) {
            expect(cr(colour(text), canvas), `${name} on the canvas`).toBeGreaterThanOrEqual(floor)
            expect(cr(colour(text), sheet), `${name} on the sheet`).toBeGreaterThanOrEqual(floor)
        }
    })

    test('TD5: every light built-in passes the base-first concatenation', () => {
        const lights = BUILTIN_PACKS.filter((pack) => wantsLightBase(pack.modes))
        expect(lights.map((pack) => pack.id).sort()).toEqual(BUILTIN_ROWS.filter((row) => wantsLightBase(row.modes)).map((row) => row.id).sort())
        expect(lights.length).toBeGreaterThanOrEqual(3)
        for (const pack of lights) {
            const canonical = judgeAreaSheet('chat', builtinSheetForTests(pack.slug, 'chat'), undefined, 'chat').canonical
            const whole = judgeAreaSheet('chat', `${LIGHT_BASE_JUDGE_PREFIX}\n${canonical}`, undefined, 'chat')
            expect(whole.result.ok, pack.id).toBe(true)
        }
    })
})

describe('LP-1: every light built-in passes the light proof of each non-chat area it carries', () => {
    const LIGHT_AREA_CASES = BUILTIN_ROWS.filter((row) => wantsLightBase(row.modes))
        .flatMap((row) => row.areas.filter((area) => area !== 'chat').map((area) => [row.slug, area] as const))

    test('the case list holds Office Sheet in home, settings, studio and popups', () => {
        for (const area of ['home', 'settings', 'studio', 'popups']) {
            expect(LIGHT_AREA_CASES).toContainEqual(['office-sheet', area])
        }
    })

    // The area's light proof is the sheet judged over the area's light base (popups: the light context); a pack value that is
    // judged on the dark reference alone but fails on the light base leaves a note here, not on the plain judgement.
    test.each(LIGHT_AREA_CASES)('%s / %s', (slug, area) => {
        const plain = judgeAreaSheet(area, builtinSheetForTests(slug, area), undefined, area)
        expect(plain.result.ok).toBe(true)
        const proof = area === 'popups'
            ? judgeAreaSheet('popups', plain.canonical, undefined, 'popups', 'light')
            : judgeAreaSheet(area, lightProofText(AREA_LIGHT_DECLARATIONS[area as 'home' | 'settings' | 'studio'], plain.canonical), undefined, area)
        expect(proof.result.errors).toEqual([])
        expect(proof.result.ok).toBe(true)
        expect(proof.result.notes).toBeUndefined()
        expect(proof.warnings).toEqual([])
    })
})

describe('LP-D (compatibility guard, passes before and after): every light download passes the light proof of the home, settings and studio sheet it carries', () => {
    // The downloads are frozen shipped bytes; with the screen areas colour-ready their sheets paint on the light base, so each
    // area's light proof must hold for them as it does for the bundled packs.
    const DOWNLOADS = ['office-sheet', 'scratch-white'] as const
    const AREA_NAMES = ['home', 'settings', 'studio'] as const
    const sheetOf = (slug: string, area: string): string | null => {
        const entry = unzipSync(new Uint8Array(readFileSync(join(process.cwd(), 'theme-packs', `${slug}.risutheme`))))[`${area}.css`]
        return entry === undefined ? null : strFromU8(entry)
    }

    test('each download carries at least one of the three sheets, so the rows below are not vacuous', () => {
        for (const slug of DOWNLOADS) {
            expect(AREA_NAMES.filter((area) => sheetOf(slug, area) !== null).length, slug).toBeGreaterThan(0)
        }
    })

    test.each(DOWNLOADS.flatMap((slug) => AREA_NAMES.map((area) => [slug, area] as const)))('%s / %s', (slug, area) => {
        const sheet = sheetOf(slug, area)
        if (sheet === null) return
        const plain = judgeAreaSheet(area, sheet, undefined, area)
        expect(plain.result.ok).toBe(true)
        const proof = judgeAreaSheet(area, lightProofText(AREA_LIGHT_DECLARATIONS[area], plain.canonical), undefined, area)
        expect(proof.result.errors).toEqual([])
        expect(proof.result.ok).toBe(true)
        expect(proof.result.notes).toBeUndefined()
    })
})

describe('the area light bases (J2a)', () => {
    const AREAS = ['home', 'settings', 'studio'] as const
    const entriesOf = (text: string): string[] => [...text.matchAll(/^\s*(--[\w-]+:[^;\n]+);?\s*$/gm)].map((m) => m[1].trim())
    const nameOf = (entry: string): string => entry.slice(0, entry.indexOf(':'))
    const baseEntries = entriesOf(LIGHT_BASE_JUDGE_PREFIX)

    test.each(AREAS)('T39 (new pin): %s declarations are the chat base names the area reads, then the pins; the css holds the pins', (area) => {
        const pins = AREA_LIGHT_PINS[area]
        const allowed = allowedTokenNames(area)
        const expected = [...baseEntries.filter((entry) => allowed.has(nameOf(entry))), ...pins]
        const actual = [...AREA_LIGHT_DECLARATIONS[area]]
        expect(actual, `AREA_LIGHT_DECLARATIONS.${area} must be:\n${JSON.stringify(expected, null, 4)}`).toEqual(expected)
        expect(entriesOf(AREA_LIGHT_JUDGE_PREFIX[area])).toEqual(expected)
        for (const pin of pins) {
            expect(allowed.has(nameOf(pin)), `${nameOf(pin)} is settable in ${area}`).toBe(true)
            expect(pin, 'an opaque hex, or a channel triplet for an -rgb token').toMatch(/^--[\w-]+: (#[0-9a-f]{6}|\d{1,3} \d{1,3} \d{1,3})$/)
        }
        const css = readFileSync(`src/styles/${area}-light-base.css`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
        expect(entriesOf(css)).toEqual([...pins])
        expect(css).toContain(`:root:where([data-theme-pack-base="light"][data-theme-pack-area="${area}"])`)
    })

    test.each(AREAS)('T38 (guard): the %s prefix alone is accepted by that area with no note', (area) => {
        const alone = judgeAreaSheet(area, AREA_LIGHT_JUDGE_PREFIX[area], undefined, area)
        expect(alone.result.errors).toEqual([])
        expect(alone.result.ok).toBe(true)
        expect(alone.result.notes).toBeUndefined()
    })
})

describe('the popups light tokens (J2b)', () => {
    const entriesOf = (text: string): string[] => [...text.matchAll(/^\s*(--[\w-]+:[^;\n]+);?\s*$/gm)].map((m) => m[1].trim())
    const pairOf = (entry: string): [string, string] => [entry.slice(0, entry.indexOf(':')), entry.slice(entry.indexOf(':') + 1).trim()]
    const baseEntries = entriesOf(LIGHT_BASE_JUDGE_PREFIX)
    const stripped = (path: string): string => readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

    test('T39p (new pin): the tokens are the chat base names the popups validator reads, then the nine overlay pins', () => {
        const allowed = allowedTokenNames('popups')
        const expected = [...baseEntries.filter((entry) => allowed.has(pairOf(entry)[0])).map(pairOf), ...POPUPS_OVERLAY_LIGHT_PINS]
        expect([...POPUPS_LIGHT_TOKENS], `POPUPS_LIGHT_TOKENS must be:\n${JSON.stringify(expected.slice(0, expected.length - POPUPS_OVERLAY_LIGHT_PINS.length), null, 4)}`).toEqual(expected)
        expect(POPUPS_OVERLAY_LIGHT_PINS.map(([name]) => name)).toEqual([...POPUPS_OVERLAY_ROLES])
    })

    test('T30L (new pin): the css light block holds the nine pins, opaque hexes, and every pair passes on them', () => {
        const css = stripped('src/styles/overlay-pack-base.css')
        const light = /:root:where\(\[data-theme-pack-base="light"\]\)\s*\{([^}]*)\}/.exec(css)
        expect(light).not.toBeNull()
        expect(entriesOf(light![1]).map(pairOf)).toEqual([...POPUPS_OVERLAY_LIGHT_PINS])
        for (const [name, value] of POPUPS_OVERLAY_LIGHT_PINS) expect(value, name).toMatch(/^#[0-9a-f]{6}$/)
        const value = (name: string): number[] => parseConcrete(POPUPS_OVERLAY_LIGHT_PINS.find(([n]) => n === name)![1])!
        for (const [fg, bg, ratio] of POPUPS_REGISTRY.pairs ?? []) expect(cr(value(fg), value(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(ratio)
    })

    test('T30L: a light context with an empty sheet is accepted with no note; the dark default for a light-surface sheet gives a note', () => {
        const light = handleJudgeRequest({ id: 1, jobs: [{ label: 'popups#light', area: 'popups', text: '', context: 'light' }] })
        expect(light.ok && light.results['popups#light'].result.ok).toBe(true)
        expect(light.ok && light.results['popups#light'].result.notes).toBeUndefined()
    })

    test('T30Lc (new rule): a light surface under the dark defaults is a contrast note; with the light context it is none', () => {
        const sheet = ':root{--overlay-surface:#ffffff}'
        const notesOf = (context: 'light' | undefined): string[] => {
            const judged = judgeAreaSheet('popups', sheet, undefined, 'popups', context)
            expect(judged.result.ok).toBe(true)
            return (judged.result.notes ?? []).filter((note) => note.rule === 'contrast').map((note) => note.prop)
        }
        expect(notesOf(undefined)).toContain('--overlay-fg')
        expect(notesOf('light')).toEqual([])
    })
})

describe('wantsLightBase', () => {
    test('exactly the single label light', () => {
        expect(wantsLightBase(['light'])).toBe(true)
        expect(wantsLightBase(['light', 'dark'])).toBe(false)
        expect(wantsLightBase(['dark', 'light'])).toBe(false)
        expect(wantsLightBase(['dark'])).toBe(false)
        expect(wantsLightBase([])).toBe(false)
    })
})

describe('TD9: the base follows the pack modes', () => {
    test.each([
        ['builtin:scratch-white', 'light'],
        ['builtin:office-sheet', 'light'],
        ['builtin:banana-cocoa', 'light'],
        ['builtin:origin-navy', 'dark'],
        ['builtin:terran-eclipse', 'dark'],
        ['builtin:aqua-halo', 'light'],
        ['builtin:elemental-ivory', 'dark'],
    ] as const)('built-in %s gets the %s base', async (id, expected) => {
        const pack = BUILTIN_PACKS.find((candidate) => candidate.id === id)!
        const prepared = await preparePackSheet({ kind: 'builtin', pack }, realSession(realJudge), () => true)
        expect(prepared.ok && chatElementOf(prepared as Okay).base).toBe(expected)
    })

    test('an archive labelled exactly light gets the light base; any other label keeps the dark one', async () => {
        const scratch = CHAT_ONLY_LIGHT_SHEET
        expect(await baseOf(['light'], scratch)).toBe('light')
        expect(await baseOf(['light', 'dark'], scratch)).toBe('dark')
        expect(await baseOf(['dark', 'light'], scratch)).toBe('dark')
        expect(await baseOf(['dark'], scratch)).toBe('dark')
    })

    test('a light archive carrying a chat sheet and a popups sheet gets the light base through the real judge', async () => {
        const popups = '[data-part="toast-text"]{background-color:#ffffff;border-radius:6px}'
        const prepared = await preparePackSheet({ kind: 'archive', key: store(['light'], CHAT_ONLY_LIGHT_SHEET, { 'popups.css': popups }) }, realSession(realJudge), () => true)
        expect(prepared.ok).toBe(true)
        expect(chatElementOf(prepared as Okay).base).toBe('light')
    })

    test('the second judgement runs only for a pack labelled exactly light', async () => {
        const counting: PackJudge = async (sheets) => {
            secondCalls += 1
            return judgePackSheets(sheets)
        }
        const scratch = CHAT_ONLY_LIGHT_SHEET
        await baseOf(['dark'], scratch, counting)
        const darkCalls = secondCalls
        secondCalls = 0
        await baseOf(['light'], scratch, counting)
        expect(secondCalls).toBe(darkCalls + 1)
    })
})

describe('the second judgement is the eligibility proof', () => {
    test('TD8: a dark sheet labelled light, with the sheet and toast unset, keeps the dark base', async () => {
        const dark = ':root { --nexus-canvas: #101018; --nexus-text: #f0f0f0; --color-scheme: dark; }\n'
        expect(await baseOf(['light'], dark)).toBe('dark')
        expect(await baseOf(['light'], CHAT_ONLY_DARK_SHEET)).toBe('dark')
    })

    test('TD8b: Origin Navy with a pinned on-accent, labelled light, takes the base its own proof reaches: every name it sets is its own value there', async () => {
        const sheet = `${CHAT_ONLY_DARK_SHEET}\n:root { --color-on-accent: #001018; }\n`
        const alone = judgeAreaSheet('chat', sheet, undefined, 'chat')
        expect(alone.result.ok).toBe(true)
        const proof = judgeAreaSheet('chat', lightProofText(LIGHT_BASE_DECLARATIONS, alone.canonical), undefined, 'chat').result
        const reached = proof.ok && !(proof.notes ?? []).some((note) => note.rule === 'contrast') ? 'light' : 'dark'
        expect(reached).toBe('light')
        expect(await baseOf(['light'], sheet)).toBe(reached)
    })

    test('TD16: a mid-tone light pack that sets every ink passes alone and takes the light base, its own inks being the values the proof reads', async () => {
        expect(judgeAreaSheet('chat', MID_TONE_SHEET, undefined, 'chat').result.ok).toBe(true)
        const prepared = await prepareArchive(['light'], MID_TONE_SHEET)
        expect(prepared.ok && chatElementOf(prepared as Okay).text).toContain('--nexus-canvas')
        expect(chatElementOf(prepared as Okay).base).toBe('light')
    })

    test('TD16b (guard, kills M2): the same pack without its own secondary text keeps the dark base: the base ink it leaves unset is judged on its canvas, and still applies', async () => {
        const sheet = MID_TONE_SHEET.replace('--nexus-text-secondary: #1a1d24; ', '')
        expect(sheet).not.toBe(MID_TONE_SHEET)
        expect(judgeAreaSheet('chat', sheet, undefined, 'chat').result.ok).toBe(true)
        const prepared = await prepareArchive(['light'], sheet)
        expect(prepared.ok && chatElementOf(prepared as Okay).text).toContain('--nexus-canvas')
        expect(chatElementOf(prepared as Okay).base).toBe('dark')
    })

    test('TD18: the base goes first, so a pack that sets its own muted text for a header paint is eligible', async () => {
        expect(judgeAreaSheet('chat', ORDER_SHEET, undefined, 'chat').result.ok).toBe(true)
        expect(await baseOf(['light'], ORDER_SHEET)).toBe('light')
        const canonical = judgeAreaSheet('chat', ORDER_SHEET, undefined, 'chat').canonical
        // the pack first, the base after it: the base's own muted text wins and the pair no longer reads, which is a contrast note since #560 PR2 (the eligibility proof reads contrast notes, not only refusals)
        const reversed = judgeAreaSheet('chat', `${canonical}\n${LIGHT_BASE_JUDGE_PREFIX}`, undefined, 'chat').result
        expect((reversed.notes ?? []).some((note) => note.rule === 'contrast')).toBe(true)
    })

    test('the applied text is the first judgement text; the prefix never reaches it', async () => {
        const prepared = await prepareArchive(['light'], CHAT_ONLY_LIGHT_SHEET)
        const text = chatElementOf(prepared as Okay).text!
        expect(text).not.toContain('--nexus-warm: #7a3b12')
        expect(text).toBe(judgeAreaSheet('chat', CHAT_ONLY_LIGHT_SHEET, undefined, 'chat').canonical)
    })
})

describe('TD10: a second judgement that does not answer keeps the dark base', () => {
    const scratch = (): string => CHAT_ONLY_LIGHT_SHEET

    function secondOnly(second: () => Promise<PackSheetsJudgement>): PackJudge {
        let calls = 0
        return async (sheets) => {
            calls += 1
            if (calls === 1) return judgePackSheets(sheets)
            return second()
        }
    }

    test('it throws', async () => {
        expect(await baseOf(['light'], scratch(), secondOnly(async () => { throw new Error('worker lost') }))).toBe('dark')
    })

    test('it answers a refusal or no area', async () => {
        const refused: PackSheetsJudgement = { ok: false, areas: { chat: { result: { ok: false, errors: [], name: 'chat' }, canonical: '', resources: [], fontFaceBlocks: [], warnings: [] } } }
        expect(await baseOf(['light'], scratch(), secondOnly(async () => refused))).toBe('dark')
        expect(await baseOf(['light'], scratch(), secondOnly(async () => ({ ok: false, areas: {} })))).toBe('dark')
    })

    test('it answers after the call went stale: the result is stale, not light', async () => {
        let current = true
        const judge = secondOnly(async () => {
            current = false
            return judgePackSheets({ chat: LIGHT_BASE_JUDGE_PREFIX })
        })
        const prepared = await prepareArchive(['light'], scratch(), judge, () => current)
        expect(prepared).toEqual({ ok: false, stale: true })
    })
})
