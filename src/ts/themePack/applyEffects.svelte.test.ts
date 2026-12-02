// @vitest-environment jsdom
/**
 * The fallback tail of an applied pack (effectsFallback.ts, apply.ts withFallbackTails). REAL: apply.ts, intake, the validator
 * (through judgePackSheets), the surface gate and the packs `zipPack` builds. FAKED: the page store (an in-memory read).
 * F4 and F7 are syntax guards: jsdom's CSSOM does not model the cascade, so they prove the text parses and its order, not that it wins.
 * D2 survey note: under OS reduce-motion an app animationend/transitionend handler on or above a pack-animated part fires at the first
 * style application (the toast div has no timer fallback).
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { judgeSessionOverForTests } from './judgeClient'
import { judgePackSheets } from './index'
import { POPUPS_SAFE } from './registries/popups'
import { commitPackSheet, preparePackSheet, resetPackSheetForTests, type Prepared } from './apply'
import { resetThemePackGateForTests } from './surfaceGate.svelte'
import { manifestText, PLAIN_CHAT_SHEET, validPackFiles, zipPack, type PackFile } from './fixtures/packBuilder'

const world = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), tailThrows: false }))

vi.mock('../storage/store/appStore', () => ({
    getAppStore: async () => ({ read: async (key: string) => ({ bytes: world.files.get(key) ?? null, version: null }) }),
}))
vi.mock('../globalApi.svelte', () => ({ getFileSrc: vi.fn() }))
vi.mock('./effectsFallback', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./effectsFallback')>()
    return { ...actual, fallbackTail: (text: string) => { if (world.tailThrows) throw new Error('tail failed'); return actual.fallbackTail(text) } }
})

const A = '[data-part="chat-message-avatar"]'
const NAME = '[data-part="chat-message-name"]'
const HEADER = '[data-part="chat-header"]'
const ANIM_DECL = 'animation-duration:.01ms!important;animation-iteration-count:1!important;animation-delay:0s!important'
const TRANS_DECL = 'transition-duration:.01ms!important;transition-delay:0s!important'
const MOTION = (rules: string): string => `@media (prefers-reduced-motion: reduce){${rules}}`
const TRANSPARENCY = (rules: string): string => `@media (prefers-reduced-transparency: reduce){${rules}}`
const ROOT_LOW_POWER_START = 'html.nexus-low-power '
const ROOT_MOTION = (entry: string, declarations: string): string => `html.rm ${entry}{${declarations}}`
const ROOT_LOW_POWER = (entry: string, declarations: string): string => `html.nexus-low-power ${entry},html[data-low-power] ${entry}{${declarations}}`
type Area = 'chat' | 'studio' | 'settings' | 'home' | 'popups'
const SAFE_PART: Readonly<Record<Area, string>> = {
    chat: 'chat-message-avatar', studio: 'studio-asset-row', settings: 'settings-section-heading', home: 'home-brand', popups: POPUPS_SAFE[0],
}
const K = '@keyframes pack-chat-pulse{from{opacity:.6}to{opacity:1}}'
const PULSE = 'animation:pack-chat-pulse 1.2s infinite alternate'

function zip(files: Readonly<Record<string, PackFile>>): Uint8Array {
    return zipPack(validPackFiles({ 'manifest.json': manifestText({ name: 'Effects Pack' }), ...files }))
}

async function prepare(files: Readonly<Record<string, PackFile>>): Promise<Awaited<ReturnType<typeof preparePackSheet>>> {
    const bytes = zip(files)
    const key = `assets/tp-${createHash('sha256').update(bytes).digest('hex')}.risutheme`
    world.files.set(key, bytes.slice())
    return preparePackSheet({ kind: 'archive', key }, judgeSessionOverForTests(async (sheets) => judgePackSheets(sheets)), () => true)
}

async function accepted(files: Readonly<Record<string, PackFile>>): Promise<Extract<Prepared, { ok: true }>> {
    const prepared = await prepare(files)
    if (prepared.ok !== true) throw new Error(`expected an accepted pack, got ${JSON.stringify(prepared)}`)
    return prepared
}

const chatOf = (prepared: Extract<Prepared, { ok: true }>) => {
    const chat = prepared.elements.find((element) => element.area === 'chat')
    if (!chat) throw new Error('no chat element')
    return chat
}
const tailPart = (text: string | null): string => (text ?? '').slice((text ?? '').indexOf('\n@media') + 1)

beforeEach(() => {
    world.files.clear()
    world.tailThrows = false
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    const custom = document.createElement('style')
    custom.id = 'customcss'
    document.body.appendChild(custom)
})
afterEach(() => {
    resetPackSheetForTests()
    resetThemePackGateForTests()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
})

describe('F1 the motion tail of a chat pack (REPRO)', () => {
    it('F1 an animated entry gets the reduce-motion group with the 0.01ms durations, and the colour and shape texts both carry it', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `${K}${A}{${PULSE};color:#ffffff}` }))
        const expected = `\n${MOTION(`${A}{${ANIM_DECL}}`)}${TRANSPARENCY(`${A}{filter:none!important}`)}${ROOT_MOTION(A, ANIM_DECL)}${ROOT_LOW_POWER(A, 'filter:none!important')}`
        expect(chat.text?.endsWith(expected)).toBe(true)
        expect(chat.shapeText?.endsWith(expected)).toBe(true)
        expect(chat.text).not.toContain('animation:none')
    })
    it('F1b only the families an entry sets are emitted, per entry', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `${K}${A}{${PULSE}}${NAME}{transition:opacity 1s}` }))
        expect(tailPart(chat.text)).toBe(`${MOTION(`${A}{${ANIM_DECL}}${NAME}{${TRANS_DECL}}`)}${TRANSPARENCY(`${A}{filter:none!important}`)}${ROOT_MOTION(A, ANIM_DECL)}${ROOT_MOTION(NAME, TRANS_DECL)}${ROOT_LOW_POWER(A, 'filter:none!important')}`)
    })
    it('F1c a root-attribute entry is copied verbatim and the OS rules copy it verbatim (exact text)', async () => {
        const entry = `[data-layout="phone"] ${A}`
        const chat = chatOf(await accepted({ 'chat.css': `${K}${entry}{${PULSE}}` }))
        expect(tailPart(chat.text)).toBe(`${MOTION(`${entry}{${ANIM_DECL}}`)}${TRANSPARENCY(`${entry}{filter:none!important}`)}${ROOT_MOTION(entry, ANIM_DECL)}${ROOT_LOW_POWER(entry, 'filter:none!important')}`)
    })
})

describe('F2 the transparency tail (REPRO)', () => {
    it('F2 a filter-only entry gets filter:none and a backdrop-only entry gets backdrop-filter:none, and neither is in the motion group', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `${A}{filter:blur(4px)}${HEADER}{backdrop-filter:blur(12px)}` }))
        expect(tailPart(chat.text)).toBe(`${TRANSPARENCY(`${A}{filter:none!important}${HEADER}{backdrop-filter:none!important}`)}${ROOT_LOW_POWER(A, 'filter:none!important')}${ROOT_LOW_POWER(HEADER, 'backdrop-filter:none!important')}`)
    })
    it('F2b an animation whose keyframes carry a filter is in the transparency group', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `@keyframes pack-chat-glow{to{filter:blur(8px)}}${A}{animation:pack-chat-glow 2s infinite}` }))
        expect(chat.text).toContain(TRANSPARENCY(`${A}{filter:none!important}`))
    })
    it('F2c every animated entry is in the transparency group, whatever its keyframes hold', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `${K}${A}{${PULSE}}` }))
        expect(chat.text).toContain(TRANSPARENCY(`${A}{filter:none!important}`))
    })
})

describe('F12 the app root marks reduce a pack effect (REPRO: no app-state rule exists before the tail reads the marks)', () => {
    it('F12a motion is reduced by the root rm class and blur and filters by the low-power marks, each in its own group only', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${K}${A}{${PULSE}}${HEADER}{backdrop-filter:blur(12px)}${NAME}{transition:opacity 1s}` })).text ?? ''
        const app = text.slice(text.indexOf('html.rm'))
        expect(app).toBe(`${ROOT_MOTION(A, ANIM_DECL)}${ROOT_MOTION(NAME, TRANS_DECL)}${ROOT_LOW_POWER(A, 'filter:none!important')}${ROOT_LOW_POWER(HEADER, 'backdrop-filter:none!important')}`)
        expect(app).not.toMatch(/html\.rm [^{]*\{[^}]*filter/)
        expect(app).not.toMatch(/low-power[^{]*\{[^}]*(?:transition|animation)/)
    })
    it('F12b (GUARD, passes before the change) the OS rules carry no root-mark guard, so an explicit app "Reduced motion: off" never lifts the OS answer', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${K}${A}{${PULSE}}` })).text ?? ''
        expect(text).not.toContain('rm-off')
        expect(text).not.toContain(':not(')
        expect(text).toContain(MOTION(`${A}{${ANIM_DECL}}`))
        expect(text).toContain(TRANSPARENCY(`${A}{filter:none!important}`))
    })
    it('F12c the app rules parse and are not nested in a media query, so they apply whatever the OS answers', async () => {
        const prepared = await accepted({ 'chat.css': `${K}${A}{${PULSE}}${HEADER}{backdrop-filter:blur(12px)}` })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs })).toEqual({ ok: true })
        const rules = [...(document.querySelector<HTMLStyleElement>('style[data-theme-pack="chat"]')?.sheet?.cssRules ?? [])]
        const selectors = rules.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule).map((rule) => rule.selectorText)
        expect(selectors.some((selector) => selector.startsWith('html.rm '))).toBe(true)
        expect(selectors.some((selector) => selector.startsWith('html.nexus-low-power ') && selector.includes('html[data-low-power] '))).toBe(true)
    })
    it('F12d an entry list is split per entry and each entry gets its own root-mark rule', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${A},${HEADER}{backdrop-filter:blur(12px)}` })).text ?? ''
        expect(text).toContain(ROOT_LOW_POWER(A, 'backdrop-filter:none!important'))
        expect(text).toContain(ROOT_LOW_POWER(HEADER, 'backdrop-filter:none!important'))
    })
})

describe('F14 an entry with a root compound merges the mark into it (REPRO: a descendant prefix never matches the root)', () => {
    const ROOTED = `:root[data-layout="phone"] ${HEADER}`
    it('F14a the app rules for a :root entry join the mark to the root compound and keep the rest', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${ROOTED}{backdrop-filter:blur(12px)}${K}html[data-input="hover"] ${A}:hover{${PULSE}}` })).text ?? ''
        expect(text).toContain(`html.nexus-low-power[data-layout="phone"] ${HEADER},html[data-low-power][data-layout="phone"] ${HEADER}{backdrop-filter:none!important}`)
        expect(text).toContain(`html.rm[data-input="hover"] ${A}:hover{${ANIM_DECL}}`)
        expect(text).not.toMatch(/html\.(?:rm|nexus-low-power) (?::root|html)/)
        expect(text).not.toMatch(/\[data-low-power\] (?::root|html)/)
    })
    it('F14b the merged selectors match the root and the part in a document', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${ROOTED}{backdrop-filter:blur(12px)}` })).text ?? ''
        document.documentElement.setAttribute('data-layout', 'phone')
        document.documentElement.classList.add('nexus-low-power')
        document.body.innerHTML = `<div data-part="chat-header"></div>`
        const selectors = [...text.matchAll(/(html\.nexus-low-power\[[^{]*?|html\[data-low-power\]\[[^{]*?)\{backdrop-filter:none!important\}/g)].flatMap((m) => m[1].split(','))
        expect(selectors.length).toBeGreaterThan(0)
        document.documentElement.setAttribute('data-low-power', '')
        for (const selector of selectors) expect(document.querySelectorAll(selector).length, selector).toBe(1)
        document.documentElement.removeAttribute('data-layout')
        document.documentElement.removeAttribute('data-low-power')
        document.documentElement.classList.remove('nexus-low-power')
    })
})

describe('F4 and F7 the tail parses and follows the rule (GUARD, syntax only)', () => {
    it('F4 the committed element holds the two media groups and the app root-mark rules after the pack rules', async () => {
        const prepared = await accepted({ 'chat.css': `${K}${A}{${PULSE}}${HEADER}{backdrop-filter:blur(12px)}` })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs })).toEqual({ ok: true })
        const element = document.querySelector<HTMLStyleElement>('style[data-theme-pack="chat"]')
        const rules = [...(element?.sheet?.cssRules ?? [])]
        expect(rules.filter((rule) => rule instanceof CSSMediaRule)).toHaveLength(2)
        expect(rules[rules.length - 1]).toBeInstanceOf(CSSStyleRule)
    })
    it('F7 the tail comes after the pack rule and every tail declaration is important', async () => {
        const text = chatOf(await accepted({ 'chat.css': `${A}{transition:color 1s !important}` })).text ?? ''
        expect(text.indexOf('@media (prefers-reduced-motion')).toBeGreaterThan(text.indexOf('transition:color'))
        const declarations = tailPart(text).replace(/@media[^{]*\{/g, '').split(/[{};]/).filter((piece) => piece.includes(':'))
        expect(declarations.length).toBeGreaterThan(0)
        for (const declaration of declarations) expect(declaration, declaration).toContain('!important')
    })
})

describe('F5 shape mode and the shape-only areas keep motion and the tail, and drop blur', () => {
    const sheetOf = (area: Area): string => {
        const part = `[data-part="${SAFE_PART[area]}"]`
        return `@keyframes pack-${area}-pulse{from{opacity:.6;animation-timing-function:ease-in;filter:blur(2px)}to{opacity:1}}${part}{animation:pack-${area}-pulse 1.2s infinite alternate;filter:blur(4px);color:#ffffff}`
    }
    for (const area of ['chat', 'studio', 'settings', 'home'] as const) {
        it(`F5 ${area} the shape text carries the motion, the frame opacity and easing and the tail, and no blur`, async () => {
            const files: Record<string, PackFile> = area === 'chat' ? { 'chat.css': sheetOf('chat') } : { 'chat.css': PLAIN_CHAT_SHEET, [`${area}.css`]: sheetOf(area) }
            const prepared = await accepted(files)
            const element = prepared.elements.find((candidate) => candidate.area === area)
            expect(element, area).toBeDefined()
            const text = element?.shapeText
            const part = `[data-part="${SAFE_PART[area]}"]`
            expect(text, area).toContain(`animation:pack-${area}-pulse 1.2s infinite alternate`)
            expect(text, area).toContain('opacity:.6;animation-timing-function:ease-in')
            expect(text, area).toContain(MOTION(`${part}{${ANIM_DECL}}`))
            expect(text, area).toContain(TRANSPARENCY(`${part}{filter:none!important}`))
            expect(text, area).toContain(ROOT_MOTION(part, ANIM_DECL))
            expect(text, area).toContain(ROOT_LOW_POWER(part, 'filter:none!important'))
            expect((text ?? '').replace(/filter:none!important/g, ''), area).not.toContain('filter:')
        })
    }
    it('F5b an emptied keyframes block still applies: a filter-only block in studio keeps its frames, emptied, in the element', async () => {
        const css = `@keyframes pack-studio-x{from{filter:blur(2px)}to{filter:blur(4px)}}[data-part="${SAFE_PART.studio}"]{animation:pack-studio-x 1s infinite}`
        const studio = (await accepted({ 'studio.css': css })).elements.find((element) => element.area === 'studio')
        expect(studio, 'studio').toBeDefined()
        expect(studio?.shapeText).toContain('@keyframes pack-studio-x{from{}to{}}')
    })
    it('F6 compatibility guard: blur is dropped in chat shape text, in the rule and in the frames', async () => {
        const chat = chatOf(await accepted({ 'chat.css': `@keyframes pack-chat-glow{to{filter:blur(8px)}}${A}{filter:blur(4px);animation:pack-chat-glow 2s infinite;color:#ffffff}` }))
        expect((chat.shapeText ?? '').replace(/filter:none!important/g, '')).not.toContain('filter:')
    })
})

describe('F8 the popups texts carry the tail (REPRO)', () => {
    it('F8 both the colour and the shape popups text end with the tail of their own effects', async () => {
        const part = `[data-part="${SAFE_PART.popups}"]`
        const popups = `@keyframes pack-popups-pulse{from{opacity:.6}to{opacity:1}}${part}{animation:pack-popups-pulse 1.2s infinite alternate;background-color:#7a1f5c}`
        const prepared = await accepted({ 'chat.css': `${A}{opacity:.9}`, 'popups.css': popups })
        const tail = `\n${MOTION(`${part}{${ANIM_DECL}}`)}${TRANSPARENCY(`${part}{filter:none!important}`)}${ROOT_MOTION(part, ANIM_DECL)}${ROOT_LOW_POWER(part, 'filter:none!important')}`
        expect(prepared.popups?.colourText?.endsWith(tail)).toBe(true)
        expect(prepared.popups?.shapeText?.endsWith(tail)).toBe(true)
    })
})

describe('F9 turn-off leaves nothing behind (GUARD, vacuous before the tail existed)', () => {
    it('F9 commit(null) removes every pack element and the tail with them, and the apply path adds no root attribute', async () => {
        const rootBefore = [...document.documentElement.attributes].map((attribute) => `${attribute.name}=${attribute.value}`)
        const prepared = await accepted({ 'chat.css': `${K}${A}{${PULSE}}` })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs })).toEqual({ ok: true })
        expect(document.querySelectorAll('style[data-theme-pack]').length).toBeGreaterThan(0)
        expect(commitPackSheet(null)).toEqual({ ok: true })
        expect(document.querySelectorAll('style[data-theme-pack]').length).toBe(0)
        expect(document.documentElement.outerHTML).not.toContain('prefers-reduced')
        expect([...document.documentElement.attributes].map((attribute) => `${attribute.name}=${attribute.value}`)).toEqual(rootBefore)
    })
})

describe('F10b a tail failure applies no sheet (GUARD: no pre-change seam exists)', () => {
    it('F10b a throwing tail gives couldNotCheck and nothing is committed', async () => {
        world.tailThrows = true
        expect(await prepare({ 'chat.css': `${K}${A}{${PULSE}}` })).toEqual({ ok: false, reason: 'couldNotCheck' })
        expect(document.querySelectorAll('style[data-theme-pack]').length).toBe(0)
    })
})

describe('F11 a pack with no effects gets no tail (GUARD)', () => {
    it('F11 the plain chat sheet is applied exactly as judged', async () => {
        const chat = chatOf(await accepted({ 'chat.css': PLAIN_CHAT_SHEET }))
        expect(chat.text).not.toContain('@media')
        expect(chat.shapeText ?? '').not.toContain('prefers-reduced')
    })
})

describe('F13 the shipped packs keep their blur and switch it off under Low power and the OS preference', () => {
    const dir = join(process.cwd(), 'src/ts/themePack/bundled')
    const SHIPPED_BLUR = ['chat-header', 'home-topbar', 'studio-header']
    it('F13 every bundled archive entry that blurs the backdrop has the OS rule and the low-power rule, and the three shipped parts are among them', async () => {
        const blurred = new Set<string>()
        for (const name of readdirSync(dir).filter((file) => file.endsWith('.risutheme'))) {
            const bytes = new Uint8Array(readFileSync(join(dir, name)))
            const key = `assets/tp-${createHash('sha256').update(bytes).digest('hex')}.risutheme`
            world.files.set(key, bytes.slice())
            const prepared = await preparePackSheet({ kind: 'archive', key }, judgeSessionOverForTests(async (sheets) => judgePackSheets(sheets), async (job) => { const verdict = (await judgePackSheets({ popups: job.text }))?.areas?.popups; if (verdict === undefined) throw new Error('no popups verdict'); return verdict }), () => true)
            expect(prepared.ok, name).toBe(true)
            if (prepared.ok !== true) continue
            for (const element of prepared.elements) {
                const text = element.text ?? ''
                for (const match of text.matchAll(/(\[data-part="([^"]+)"\])\s*\{[^{}]*backdrop-filter:\s*blur\(/g)) {
                    blurred.add(match[2])
                    expect(text, `${name} ${match[2]}`).toContain(ROOT_LOW_POWER(match[1], 'backdrop-filter:none!important'))
                    const media = text.slice(text.indexOf('@media (prefers-reduced-transparency: reduce){'), text.indexOf(ROOT_LOW_POWER_START))
                    expect(media, `${name} ${match[2]}`).toContain(`${match[1]}{`)
                    expect(media, `${name} ${match[2]}`).toContain('backdrop-filter:none!important')
                }
            }
        }
        for (const part of SHIPPED_BLUR) expect([...blurred], part).toContain(part)
    })
})
