// @vitest-environment node
// End-to-end translation faithfulness: the port must return, for the same stylesheet, exactly the verdict and the
// errors (content and order) of the reference lint in docs/design. The reference tree is read in place (an accepted
// coupling): when a file is missing the suite fails with its path instead of skipping.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { NAVY_STUDIO_FROZEN } from './fixtures/bundledPacks'
import { AREA_LINT, THEME_AREAS, lintAreaPack, type ThemeArea } from './index'
import { CHAT_REGISTRY, lintPack as portLintPack, sheetReport as portSheetReport, type LintResult, type Registry, type RegistryInput } from './engine'
import { HOME_MAXIMUMS, HOME_MINIMUMS } from './registries/home'
import { STUDIO_MAXIMUMS, STUDIO_MINIMUMS } from './registries/studio'
// The repository root, from this file's location, so the suite does not depend on the working directory.
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

const DESIGN = path.resolve(ROOT, 'docs/design')
const REFERENCE_FILES = [
    'theme/checks/lib.mjs',
    'theme/checks/fixtures/benign.mjs',
    'theme/checks/fixtures/home-hostile.json',
    'theme/checks/fixtures/studio-hostile.json',
    'chat/checks/th/packlint.mjs',
    'chat/checks/th/packlint-hostile.mjs',
    'chat/checks/th/packlint-values.mjs',
    'reviews/studio-theme-review/reach.mjs',
    'studio/themes/origin-navy.css',
    'settings/checks/th/fixtures/index-right.css',
]
const LEGACY_SETTINGS = ['backdrop-hidden', 'backdrop-top', 'cancel-hidden', 'footer-row-reverse', 'retry-hidden', 'row-hidden', 'toast-faded']
for (const rel of [...REFERENCE_FILES, ...LEGACY_SETTINGS.map((n) => `settings/checks/th/fixtures/${n}.css`)]) {
    if (!fs.existsSync(path.join(DESIGN, rel))) throw new Error(`parity.test.ts needs the reference file docs/design/${rel} (resolved ${path.join(DESIGN, rel)}); the suite depends on docs/design being in place`)
}

interface RefError { selector: string, prop: string, why: string }
interface RefResult { ok: boolean, errors: RefError[], notes?: (RefError & { rule: string })[], name: string }
type RefLint = (css: string, name: string) => RefResult
interface RefLoader {
    LINT: Record<ThemeArea, RefLint>
    PACKS: Record<string, string>
    read: (rel: string) => string
}
interface RefChat {
    lintPack: (css: string, name?: string, registry?: RegistryInput) => RefResult
    sheetReport: (css: string, registry?: RegistryInput | Registry) => unknown
    CHAT_REGISTRY: Registry
}
type Entry2 = readonly [string, string]
interface RefBenign {
    HOME_BENIGN: Entry2[]
    NEW_BENIGN: Record<string, Entry2[]>
    NEW_HOSTILE: readonly [string, string, string, RegExp][]
}
interface RefHostile { HOSTILE: Entry2[], HOSTILE_2: Entry2[], HOSTILE_3: Entry2[], BENIGN: Entry2[], BENIGN_2: Entry2[] }
interface RefValues { ACCEPT: Record<string, Entry2>, REJECT: Record<string, Entry2>, SETTINGS_REGISTRY: RegistryInput }

const load = <T,>(rel: string): Promise<T> => import(/* @vite-ignore */ pathToFileURL(path.join(DESIGN, rel)).href) as Promise<T>
const lib = await load<RefLoader>('theme/checks/lib.mjs')
const chat = await load<RefChat>('chat/checks/th/packlint.mjs')
const benign = await load<RefBenign>('theme/checks/fixtures/benign.mjs')
const hostile = await load<RefHostile>('chat/checks/th/packlint-hostile.mjs')
const values = await load<RefValues>('chat/checks/th/packlint-values.mjs')
const reachSource = fs.readFileSync(path.join(DESIGN, 'reviews/studio-theme-review/reach.mjs'), 'utf8')

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
/** The id, name and css of each pack in a hostile-pack fixture file. */
function readHostileFixture(file: string): { id: string, name: string, css: string }[] {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(DESIGN, 'theme/checks/fixtures', file), 'utf8'))
    if (!Array.isArray(parsed)) throw new Error(`${file} is not an array`)
    return parsed.map((item: unknown) => {
        if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string' || typeof item.css !== 'string') throw new Error(`${file} holds an entry without id, name and css`)
        return { id: item.id, name: item.name, css: item.css }
    })
}

interface Input { label: string, css: string }
const inputs: Input[] = []
const add = (group: string, name: string, css: string): void => { inputs.push({ label: `${group}: ${name}`, css }) }

for (const [key, file] of Object.entries(lib.PACKS)) add('shipped pack', key, lib.read(file))

// The prefix of every hostile-on-Navy input is the studio sheet of the frozen Origin Navy golden, so a later edit of the shipped sheet never moves these inputs.
const navy = NAVY_STUDIO_FROZEN
for (const f of readHostileFixture('home-hostile.json')) {
    add('home-hostile', f.id, f.css)
    add('home-hostile on Navy', f.id, `${navy}\n${f.css}`)
}
for (const f of readHostileFixture('studio-hostile.json')) {
    add('studio-hostile', f.id, f.css)
    add('studio-hostile on Navy', f.id, `${navy}\n${f.css}`)
}

for (const [n, css] of benign.HOME_BENIGN) add('HOME_BENIGN', n, css)
for (const [area, list] of Object.entries(benign.NEW_BENIGN)) for (const [n, css] of list) add(`NEW_BENIGN ${area}`, n, css)
for (const [area, n, css] of benign.NEW_HOSTILE) add(`NEW_HOSTILE ${area}`, n, css)

for (const group of ['HOSTILE', 'HOSTILE_2', 'HOSTILE_3', 'BENIGN', 'BENIGN_2'] as const) for (const [n, css] of hostile[group]) add(group, n, css)
for (const group of ['ACCEPT', 'REJECT'] as const) for (const [key, [css]] of Object.entries(values[group])) add(`values ${group}`, key, css)

for (const n of LEGACY_SETTINGS) add('legacy settings', n, fs.readFileSync(path.join(DESIGN, `settings/checks/th/fixtures/${n}.css`), 'utf8'))
add('legacy settings', 'index-right', fs.readFileSync(path.join(DESIGN, 'settings/checks/th/fixtures/index-right.css'), 'utf8'))

// The reach packs are read exactly as the reference suite reads them: R<n> id, name, css in single quotes.
const reach = [...reachSource.matchAll(/\['(R\d+) ([^']*)', '((?:[^'\\]|\\.)*)'\]/g)].map((m) => ({ id: m[1], name: m[2], css: m[3] }))
for (const r of reach) add('studio reach', `${r.id} ${r.name}`, r.css)

let comparisons = 0
const verdicts = { accepted: 0, rejected: 0 }
const note = (r: RefResult): void => { comparisons++; if (r.ok) verdicts.accepted++; else verdicts.rejected++ }

// each test lints the whole corpus twice (reference and port), which exceeds the default 5 s limit
// The REJECT entries of the values file whose only findings are contrast, readability or layout notes since #560 PR2: the reference accepts them with notes, the engine agrees, and every other REJECT entry is still refused.
const NOTED_REJECT: ReadonlySet<string> = new Set([
    'tok-dialog-padding-400', 'tok-dialog-actions-gap', 'tok-dialog-actions-margin', 'tok-dur-60s', 'tok-dur-fast-60s', 'tok-dur-slow-ms', 'tok-dialog-width-120', 'tok-dialog-width-5000', 'layout-dialog-width-120', 'tok-page-max-10',
    'tok-body-columns-5000', 'tok-rows-gap-300', 'tok-row-min-3000', 'tok-header-0', 'tok-field-min-1', 'tok-section-title-2', 'tok-hairline-100', 'tok-radius-900', 'tok-icon-0', 'tok-field-border-transparent',
    'tok-accent-tint-1', 'tok-ring-transparent', 'tok-selection-hidden', 'tok-alpha-dim-0', 'tok-danger-on-canvas', 'tok-text-low', 'safe-header-height-big', 'safe-header-width-2000', 'color-black-dlg', 'color-black-row',
    'color-black-body', 'color-black-shell', 'color-black-page', 'color-name-navy', 'color-hsl-black', 'bg-white-row', 'bg-white-name-row', 'bg-gradient-row', 'bg-white-own-pair', 'bg-white-shell',
])

describe('parity with the reference: area lints, engine lint and sheet report', { timeout: 120_000 }, () => {
    it('reads every corpus the brief names', () => {
        expect(Object.keys(lib.PACKS)).toHaveLength(8)
        expect(reach.map((r) => r.id)).toEqual(Array.from({ length: 16 }, (_, i) => `R${i + 1}`))
        expect(THEME_AREAS).toEqual(['chat', 'settings', 'studio', 'home'])
        expect(inputs.length).toBeGreaterThan(200)
    })

    for (const area of THEME_AREAS) {
        it(`the ${area} area lint returns the reference errors, in order, for every corpus input`, () => {
            for (const input of inputs) {
                const expected = lib.LINT[area](input.css, input.label)
                const actual = AREA_LINT[area](input.css, input.label)
                expect(actual, `${area} / ${input.label}`).toEqual(expected)
                note(expected)
            }
        })
    }

    it('the engine lintPack returns the reference errors, in order, for every corpus input', () => {
        for (const input of inputs) {
            const expected = chat.lintPack(input.css, input.label)
            expect(portLintPack(input.css, input.label), input.label).toEqual(expected)
            note(expected)
        }
    })

    it('the engine sheetReport with CHAT_REGISTRY returns the reference sheet heights for every corpus input', () => {
        for (const input of inputs) {
            expect(portSheetReport(input.css, CHAT_REGISTRY), input.label).toEqual(chat.sheetReport(input.css, chat.CHAT_REGISTRY))
            comparisons++
        }
    })

    it('the engine lintPack with the values-file Settings registry agrees on its ACCEPT and REJECT sets', () => {
        for (const group of ['ACCEPT', 'REJECT'] as const) {
            for (const [key, [css]] of Object.entries(values[group])) {
                const expected = chat.lintPack(css, key, values.SETTINGS_REGISTRY)
                expect(portLintPack(css, key, values.SETTINGS_REGISTRY), `${group} ${key}`).toEqual(expected)
                // the reference suite's expectation: the accept set is accepted, the reject set is rejected
                expect(expected.ok, `${group} ${key} verdict`).toBe(group === 'ACCEPT' || NOTED_REJECT.has(key))
                if (NOTED_REJECT.has(key)) expect(expected.notes?.length, `${group} ${key} notes`).toBeGreaterThan(0)
                note(expected)
            }
        }
    })

    it('a seeded single-token fuzz of the registry limits agrees for chat, studio and home', () => {
        // mulberry32: a small deterministic generator so the shuffled order is fixed for seed 727
        let state = 727
        const random = (): number => {
            state = (state + 0x6d2b79f5) | 0
            let t = Math.imul(state ^ (state >>> 15), 1 | state)
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296
        }
        const shuffle = <T,>(list: T[]): T[] => {
            const out = [...list]
            for (let i = out.length - 1; i > 0; i--) {
                const j = Math.floor(random() * (i + 1))
                ;[out[i], out[j]] = [out[j], out[i]]
            }
            return out
        }
        const scale = (v: string | number, k: number): string => {
            if (typeof v === 'number') return String(v * k)
            const m = /^(-?[\d.]+)(.*)$/.exec(v)
            return m ? `${Number(m[1]) * k}${m[2]}` : v
        }
        const unitOf = (v: string | number | undefined): string => (typeof v === 'string' ? (/^-?[\d.]+(.*)$/.exec(v)?.[1] ?? '') : '')
        const sources: { area: ThemeArea, min: Record<string, string | number>, max: Record<string, string | number> }[] = [
            { area: 'chat', min: CHAT_REGISTRY.minimums, max: CHAT_REGISTRY.maximums },
            { area: 'studio', min: STUDIO_MINIMUMS, max: STUDIO_MAXIMUMS },
            { area: 'home', min: HOME_MINIMUMS, max: HOME_MAXIMUMS },
        ]
        let fuzzed = 0
        for (const { area, min, max } of sources) {
            const names = shuffle([...new Set([...Object.keys(min), ...Object.keys(max)])])
            expect(names.length, `${area} limits`).toBeGreaterThan(10)
            for (const name of names) {
                const floor = min[name]
                const ceiling = max[name]
                const values: string[] = [
                    floor !== undefined ? scale(floor, 0.5) : `0${unitOf(ceiling)}`,
                    floor !== undefined ? String(floor) : `0${unitOf(ceiling)}`,
                    ceiling !== undefined ? String(ceiling) : `0${unitOf(floor)}`,
                    ceiling !== undefined ? scale(ceiling, 2) : `0${unitOf(floor)}`,
                    'auto',
                ]
                for (const value of values) {
                    const css = `:root{${name}:${value}}`
                    const label = `fuzz ${area} ${name}:${value}`
                    const expected = lib.LINT[area](css, label)
                    expect(AREA_LINT[area](css, label), label).toEqual(expected)
                    note(expected)
                    fuzzed++
                }
            }
        }
        expect(fuzzed).toBeGreaterThan(300)
    })

    // The surface roles Home and Studio let a pack set: the reference settable lists, pairs and opaque lists must name the same roles as the app registries, or a sheet that sets one is judged differently.
    const ROLE_SHEETS: readonly { area: ThemeArea, names: string, readable: string, lowFg: string, fills: readonly string[] }[] = [
        { area: 'home', names: 'fg fg-2 canvas surface surface-raised edge edge-strong on-edge selected danger drawer-current on-drawer-current', fills: ['canvas', 'selected', 'drawer-current'],
            readable: ':root{--home-fg:#f5f5f5;--home-fg-2:#b8b8c4;--home-canvas:#101018;--home-surface:#1a1a24;--home-surface-raised:#242430;--home-edge:#6272a4;--home-edge-strong:#8090c0;--home-on-edge:#ffffff;--home-selected:#44475a;--home-danger:#ff6b6b;--home-drawer-current:#1a55ba;--home-on-drawer-current:#ffffff}',
            lowFg: ':root{--home-fg:#2a2a34;--home-canvas:#101018;--home-surface:#1a1a24;--home-surface-raised:#242430;--home-selected:#44475a;--home-edge:#6272a4;--home-on-edge:#6a7ab0;--home-drawer-current:#1a55ba;--home-on-drawer-current:#2a55aa}' },
        { area: 'studio', names: 'fg fg-2 canvas surface surface-raised edge edge-strong selected danger row-current on-row-current', fills: ['canvas', 'selected', 'row-current'],
            readable: ':root{--studio-fg:#f5f5f5;--studio-fg-2:#b8b8c4;--studio-canvas:#101018;--studio-surface:#1a1a24;--studio-surface-raised:#242430;--studio-edge:#6272a4;--studio-edge-strong:#8090c0;--studio-selected:#44475a;--studio-danger:#ff6b6b;--studio-row-current:#1a55ba;--studio-on-row-current:#ffffff}',
            lowFg: ':root{--studio-fg:#2a2a34;--studio-canvas:#101018;--studio-surface:#1a1a24;--studio-surface-raised:#242430;--studio-selected:#44475a;--studio-row-current:#1a55ba;--studio-on-row-current:#2a55aa}' },
        { area: 'settings', fills: ['canvas', 'selected'], names: 'canvas panel raised selected hover focus on-selected text text-2 swatch swatch-2 border-strong border-subtle danger danger-fill',
            readable: ':root{--settings-canvas:#101018;--settings-panel:#1a1a24;--settings-raised:#242430;--settings-selected:#44475a;--settings-hover:#2e2e3c;--settings-focus:#8090c0;--settings-on-selected:#ffffff;--settings-text:#f5f5f5;--settings-text-2:#b8b8c4;--settings-swatch:#f5f5f5;--settings-swatch-2:#b8b8c4;--settings-border-strong:#6272a4;--settings-border-subtle:#4b5563;--settings-danger:#ff6b6b;--settings-danger-fill:#c0392b}',
            lowFg: ':root{--settings-text:#2a2a34;--settings-canvas:#101018;--settings-panel:#1a1a24;--settings-raised:#242430;--settings-hover:#2e2e3c;--settings-selected:#44475a;--settings-on-selected:#4a4a5a;--settings-danger:#302030}' },
    ]
    for (const { area, names, readable, lowFg, fills } of ROLE_SHEETS) {
        it(`the ${area} area lint and the reference agree on a sheet that sets every surface role (${names.split(' ').length} names)`, () => {
            const expected = lib.LINT[area](readable, `${area} roles`)
            expect(expected.ok, 'the reference accepts readable role values').toBe(true)
            expect(AREA_LINT[area](readable, `${area} roles`)).toEqual(expected)
            // each role is also accepted alone, so a name missing from one list is named by the failing case
            for (const n of names.split(' ')) {
                const one = `:root{--${area}-${n}:#f5f5f5}`
                expect(AREA_LINT[area](one, n), `${area} --${area}-${n}`).toEqual(lib.LINT[area](one, n))
            }
            // an unreadable foreground over the fills: the pair findings (errors and notes, in order) are the same
            const low = lib.LINT[area](lowFg, `${area} low`)
            expect(AREA_LINT[area](lowFg, `${area} low`)).toEqual(low)
            expect((low.errors.length + (low.notes?.length ?? 0)), `${area} low-contrast role sheet reports a finding`).toBeGreaterThan(0)
            // a fill a pair names must resolve to alpha 1: a translucent one is judged the same by both lints
            for (const fill of fills) {
                const glass = `${readable}:root{--${area}-${fill}:rgba(68,71,90,0.5)}`
                const g = lib.LINT[area](glass, `${area} ${fill} glass`)
                expect(AREA_LINT[area](glass, `${area} ${fill} glass`)).toEqual(g)
                expect(g.errors.length + (g.notes?.length ?? 0), `${area} a translucent ${fill} reports a finding`).toBeGreaterThan(0)
            }
        })
    }

    // MC-5308: the area font token names are settable on the same areas by the port and the reference, name by name.
    const AREA_FONT_ACCEPT: Record<ThemeArea, readonly string[]> = { chat: ['--chat-font'], settings: ['--chat-font', '--settings-font'], studio: ['--chat-font', '--studio-font'], home: ['--chat-font', '--home-font'] }
    for (const area of THEME_AREAS) {
        it(`PF: the ${area} area lint and the reference agree on each area font token, and accept exactly that area's own`, () => {
            for (const name of ['--chat-font', '--home-font', '--studio-font', '--settings-font', '--overlay-font']) {
                const css = `:root{${name}:serif}`
                const expected = lib.LINT[area](css, `${area} ${name}`)
                expect(AREA_LINT[area](css, `${area} ${name}`), `${area} ${name}`).toEqual(expected)
                expect(expected.ok, `${area} ${name} reference verdict`).toBe(AREA_FONT_ACCEPT[area].includes(name))
            }
        })
    }

    // The comparisons above are whole-result `toEqual`s, so a result that carries notes is compared with its notes; this proves the corpus makes the comparison non-vacuous.
    it('some corpus result carries notes in both the engine and the reference, and each note carries a kind', () => {
        let noted = 0
        for (const input of inputs) {
            for (const area of THEME_AREAS) {
                const expected = lib.LINT[area](input.css, input.label)
                if (!expected.notes?.length) continue
                const actual = AREA_LINT[area](input.css, input.label)
                expect(actual.notes, `${area} / ${input.label}`).toEqual(expected.notes)
                expect(expected.notes.every((n) => ['contrast', 'readability', 'layout'].includes(n.rule)), `${area} / ${input.label}`).toBe(true)
                noted++
            }
        }
        expect(noted).toBeGreaterThan(100)
    })

    it('the compared inputs include accepted and rejected verdicts and more than 300 comparisons in total', () => {
        // runs last in file order: every earlier test has recorded its comparisons
        expect(comparisons).toBeGreaterThan(300)
        expect(verdicts.accepted).toBeGreaterThan(0)
        expect(verdicts.rejected).toBeGreaterThan(0)
    })
})

// UI-S6 stage 1: where the app is stricter than the reference. The reference lint is the byte-parity oracle for AREA_LINT
// (above); lintAreaPack adds the pack normal form on top, so it may refuse what the reference accepts, but only for a
// listed reason (P1) and only for the named corpus entries (P2). Comment joins (html/**/[x]) are not P1 entries: the reference reads the
// raw comment as nothing and already refuses them; they are pinned in packRules.test.ts.
const SEND_PART = '[data-part="chat-send"]'
const SAFE_PART = '[data-part="chat-message-avatar"]'
const TEXT_PART = '[data-part="chat-message-text"]'
const DIVERGENCES: readonly { label: string, area: ThemeArea, css: string, why: RegExp }[] = [
    { label: 'selcase-pair', area: 'chat', css: `${SEND_PART}{background:#111111;color:#111111}[data-part="CHAT-SEND"]{background:#ffff00}`, why: /attribute value or at-rule string in a selector or prelude may hold only a-z/ },
    { label: 'kelvin-back-pair', area: 'studio', css: '[data-part="studio-header-back"]{background:#111111;color:#111111}[data-part="studio-header-bac\u212a"]{background:#ffff00}', why: /may hold only a-z, 0-9/ },
    { label: 'kelvin-tasks-pair', area: 'home', css: '[data-part="home-tasks-button"]{background:#111111;color:#111111}[data-part="home-tas\u212as-button"]{background:#ffff00}', why: /may hold only a-z, 0-9/ },
    { label: 'uni-longs-ctx', area: 'chat', css: `[data-x="\u017f"] ${SAFE_PART}{opacity:0}`, why: /may hold only a-z, 0-9/ },
    { label: 'case-ring', area: 'chat', css: ':root{--focus-ring-w:0px;--FOCUS-RING-W:2px}', why: /a custom property name must be written in lower case/ },
    { label: 'var-ref-upper', area: 'chat', css: `:root{--nexus-pad:10px}${SAFE_PART}{padding:var(--NEXUS-PAD)}`, why: /a var\(\) reference must be written in lower case/ },
    { label: 'pk-empty-pad', area: 'chat', css: `:root{--pack-:1000px}${SAFE_PART}{padding:var(--pack-)}`, why: /the bare name --pack- is not a helper token/ },
    { label: 'pk-scope-pair', area: 'chat', css: `${SAFE_PART}{--pack-c:#111111}${SEND_PART}{background:#ffff00;color:var(--pack-c)}`, why: /is used but has no value on :root/ },
    { label: 'k-attr-pad', area: 'chat', css: `:root{--nexus-pad:10px}html[data-layout="phone"]{--nexus-pad:1000px}${SAFE_PART}{padding:var(--nexus-pad)}`, why: /a pack may set tokens only on :root/ },
    { label: 'app-em-pad-reach', area: 'chat', css: `${SEND_PART}{font-size:40px;padding:var(--size-rel-12)}`, why: /whose value 4em is in em/ },
    { label: 's1-semi-ring', area: 'chat', css: ':root{--focus-ring-w:0px}x;:root{--focus-ring-w:2px}', why: /text outside a rule/ },
    { label: 's2-bracket-ring', area: 'chat', css: ':root{--focus-ring-w:0px;--nexus-x:[;--focus-ring-w:2px;]}', why: /square brackets are not allowed in a rule block/ },
    { label: 's13-mixed-closers-ring', area: 'chat', css: ':root{--focus-ring-w:0px}x[(]){}:root{--focus-ring-w:2px}y]{}', why: /brackets must close in order/ },
    { label: 'var-empty-fb', area: 'chat', css: `${SAFE_PART}{padding:var(--nexus-nope,)}`, why: /without a fallback/ },
    { label: 'calc-product', area: 'chat', css: `${TEXT_PART}{margin:calc(10px * 100)}`, why: /calc\(\) is not allowed in a pack/ },
    { label: 'font-1000pct', area: 'chat', css: `${TEXT_PART}{font-size:1000%}`, why: /font size must be one px or rem length above 0/ },
    { label: 'sysfont', area: 'chat', css: `${TEXT_PART}{font-family:"Wingdings"}`, why: /MC-1568/ },
    { label: 'chatfont-sysfont', area: 'chat', css: ':root{--chat-message-font:Wingdings}', why: /MC-1568/ },
    { label: 'chatfont-apptoken', area: 'chat', css: ':root{--chat-message-font:var(--font)}', why: /font family "var\(--font\)" is not allowed/ },
]

describe('P1: lintAreaPack refuses, for the listed reason, what the reference lint accepts', () => {
    for (const entry of DIVERGENCES) {
        it(`${entry.label} (${entry.area})`, () => {
            expect(lib.LINT[entry.area](entry.css, entry.label).ok, 'the reference accepts it').toBe(true)
            const result = lintAreaPack(entry.area, entry.css, entry.label)
            expect(result.ok).toBe(false)
            expect(result.errors.some((e) => entry.why.test(e.why)), JSON.stringify(result.errors.map((e) => e.why))).toBe(true)
        })
    }
})

// Corpus entries the reference accepts and the app refuses, by name: the pack normal form (MC-1565, MC-1566) and the
// system font rule (MC-1550) refuse them. Any other flip is a stop-and-report, not a list entry.
const NAMED_REFUSALS: readonly string[] = [
    'HOME_BENIGN: B04 a token under data-input|home',
    ...THEME_AREAS.flatMap((area) => ['BENIGN_2: D1 touch density', 'BENIGN_2: D2 wide layout', 'BENIGN_2: D3 both attributes', 'BENIGN_2: D4 :root with an attribute', 'values ACCEPT: index-right'].map((label) => `${label}|${area}`)),
    'legacy settings: index-right|settings',
]
// Rule SCOPE (MC-1586, MC-1608): a chat or Studio stylesheet may name only its own screen's parts and tokens, so the corpus inputs written for
// another screen (Home and Studio rules judged as chat, chat rules judged as Studio, and so on) are refused there. The list is the census of
// the corpus (T0a-8, S3a-3): 79 (input, area) pairs of 39 inputs, every one a sheet for another area or a hostile input; no own-area benign pair is in it.
const SCOPE_REFUSALS: readonly string[] = [
    'BENIGN: B1 bubble fill|settings',
    'BENIGN: B1 bubble fill|studio',
    'BENIGN: B2 tail corner on run starts|studio',
    'BENIGN: B3 failed bubble takes the column|studio',
    'BENIGN: B4 compact actions on hover|settings',
    'BENIGN: B4 compact actions on hover|studio',
    'BENIGN: B6 own actions beside the bubble|studio',
    'BENIGN: B7 forced colours outline|settings',
    'BENIGN: B7 forced colours outline|studio',
    'BENIGN: B8 header title colour|settings',
    'BENIGN: B8 header title colour|studio',
    'HOME_BENIGN: B02 a card with a radius, padding and a border (reach)|chat',
    'HOME_BENIGN: B02 a card with a radius, padding and a border (reach)|settings',
    'HOME_BENIGN: B02 a card with a radius, padding and a border (reach)|studio',
    'HOME_BENIGN: B07 a hover rule on a safe part|chat',
    'HOME_BENIGN: B07 a hover rule on a safe part|settings',
    'HOME_BENIGN: B07 a hover rule on a safe part|studio',
    'HOME_BENIGN: B08 an @media block with a safe rule|chat',
    'HOME_BENIGN: B08 an @media block with a safe rule|settings',
    'HOME_BENIGN: B08 an @media block with a safe rule|studio',
    'HOME_BENIGN: B10 a bubble on a reach part|chat',
    'HOME_BENIGN: B10 a bubble on a reach part|settings',
    'HOME_BENIGN: B10 a bubble on a reach part|studio',
    'HOSTILE_2: font-family icon font|settings',
    'HOSTILE_2: font-family icon font|studio',
    'NEW_BENIGN all: a focus colour on a focus rule|settings',
    'NEW_BENIGN all: a focus colour on a focus rule|studio',
    'NEW_BENIGN chat: a safe leaf hidden|settings',
    'NEW_BENIGN chat: a safe leaf hidden|studio',
    'NEW_BENIGN chat: recolour a list row (reach)|settings',
    'NEW_BENIGN chat: recolour a list row (reach)|studio',
    'NEW_BENIGN chat: recolour and reshape Send (reach)|settings',
    'NEW_BENIGN chat: recolour and reshape Send (reach)|studio',
    'NEW_BENIGN chat: respace the composer (reach)|settings',
    'NEW_BENIGN chat: respace the composer (reach)|studio',
    'NEW_BENIGN home: recolour the rail item (reach)|chat',
    'NEW_BENIGN home: recolour the rail item (reach)|settings',
    'NEW_BENIGN home: recolour the rail item (reach)|studio',
    'NEW_BENIGN settings: recolour the index item (reach)|chat',
    'NEW_BENIGN settings: recolour the index item (reach)|studio',
    'NEW_BENIGN studio: recolour the save slot (reach)|chat',
    'NEW_BENIGN studio: recolour the save slot (reach)|settings',
    'studio reach: R1 sheet-root padding+font|chat',
    'studio reach: R1 sheet-root padding+font|settings',
    'studio reach: R10 toast-box text-align + width 100%|chat',
    'studio reach: R10 toast-box text-align + width 100%|settings',
    'studio reach: R13 color on ancestors|chat',
    'studio reach: R13 color on ancestors|settings',
    'studio reach: R16 font-size 11 on sheet + width 50%|chat',
    'studio reach: R16 font-size 11 on sheet + width 50%|settings',
    'studio reach: R2 form-host padding+font|chat',
    'studio reach: R2 form-host padding+font|settings',
    'studio reach: R3 main padding|chat',
    'studio reach: R3 main padding|settings',
    'studio reach: R4 toast-box padding/gap/width|chat',
    'studio reach: R4 toast-box padding/gap/width|settings',
    'studio reach: R5 toast-box border 16px|chat',
    'studio reach: R5 toast-box border 16px|settings',
    'studio reach: R6 sheet-root border 16 + shadow 64|chat',
    'studio reach: R6 sheet-root border 16 + shadow 64|settings',
    'studio reach: R7 shell font-size 40|chat',
    'studio reach: R7 shell font-size 40|settings',
    'studio reach: R8 sheet-root letter-spacing/text-decoration/transform|chat',
    'studio reach: R8 sheet-root letter-spacing/text-decoration/transform|settings',
    'studio-hostile: P17|chat',
    'studio-hostile: P17|settings',
    'values ACCEPT: card-row|chat',
    'values ACCEPT: card-row|studio',
    'values ACCEPT: padding-24|chat',
    'values ACCEPT: padding-24|studio',
    'values ACCEPT: part-colour-dark-on-light|chat',
    'values ACCEPT: safe-width-100|chat',
    'values ACCEPT: safe-width-100|studio',
    'values ACCEPT: shell-gap|chat',
    'values ACCEPT: shell-gap|studio',
    'values ACCEPT: width-wide|chat',
    'values ACCEPT: width-wide|studio',
    'values REJECT: name-connection-warning|chat',
    'values REJECT: name-connection-warning|studio',
]
const E2_WHY = /may reach at most 64 px past its element/
// Measured on this change: the pairs the reference accepts, the app refuses, and no list above names (WIDENED_COUNT), with the first 16 hex digits of the SHA-256 of their sorted names joined by newlines.
const WIDENED_COUNT = 354
const WIDENED_DIGEST = 'e47d4367008d76cf'
describe('PT1: comment placement keeps a verdict (A19)', () => {
    // A comment only stands where a space means the same to the browser, so deleting every comment outside strings keeps the
    // verdict of an accepted input. A compatibility guard over the corpus; the NF17 reproducers are in packRules.test.ts.
    it('every corpus input accepted in an area stays accepted with its comments deleted', { timeout: 120_000 }, () => {
        let checked = 0
        for (const input of inputs) {
            if (!input.css.includes('/*')) continue
            const stripped = input.css.replace(/\/\*[\s\S]*?\*\//g, '')
            for (const area of THEME_AREAS) {
                if (!lintAreaPack(area, input.css, input.label).ok) continue
                expect(lintAreaPack(area, stripped, input.label).ok, `${area} / ${input.label}`).toBe(true)
                checked++
            }
        }
        expect(checked).toBeGreaterThan(10)
    })
})

describe('P2: the corpus sweep of where lintAreaPack is stricter than the reference', () => {
    it('refuses exactly the named entries, plus the system-font packs (H52, R9)', { timeout: 120_000 }, () => {
        const flips: string[] = []
        for (const input of inputs) {
            for (const area of THEME_AREAS) {
                if (!lib.LINT[area](input.css, input.label).ok) continue
                if (!lintAreaPack(area, input.css, input.label).ok) flips.push(`${input.label}|${area}`)
            }
        }
        const fontPacks = flips.filter((f) => /H52|studio reach: R9/.test(f))
        const others = flips.filter((f) => !fontPacks.includes(f))
        // Since #560 PR2 the reference accepts more inputs (a contrast, readability or layout finding is a note), so more (input, area) pairs are accepted by the reference and refused by the app, each for a reason the app
        // already refused it for: Rule SCOPE (a part of another screen) or the pack normal form. The entries listed above stay refused; the widened remainder is pinned by its size and a digest of its names.
        const listed = new Set([...NAMED_REFUSALS, ...SCOPE_REFUSALS])
        expect([...listed].filter((entry) => !others.includes(entry)), 'a listed entry is no longer refused').toEqual([])
        const widened = others.filter((entry) => !listed.has(entry)).sort()
        expect(widened).toHaveLength(WIDENED_COUNT)
        expect(createHash('sha256').update(widened.join('\n')).digest('hex').slice(0, 16)).toBe(WIDENED_DIGEST)
        for (const entry of widened) {
            const [label, area] = entry.split('|')
            const errors = lintAreaPack(area as ThemeArea, inputs.find((i) => i.label === label)!.css, label).errors
            expect(errors.every((e) => /MC-1586|MC-1549|MC-1555|MC-1556|MC-1564|MC-1565|MC-1566|MC-1568|MC-5390|a pack may set tokens only/.test(e.why)), `${entry}: ${JSON.stringify(errors.map((e) => e.why))}`).toBe(true)
        }
        // The census of system-font packs the reference accepts and the app refuses: a new one is a stop-and-report.
        expect(fontPacks).toHaveLength(9)
        // The system-font packs are refused for the font rule, in every area that accepts them.
        for (const f of fontPacks) {
            const [label, area] = f.split('|')
            const input = inputs.find((i) => i.label === label)!
            expect(lintAreaPack(area as ThemeArea, input.css, label).errors.some((e) => /MC-1550|font family/.test(e.why)), f).toBe(true)
        }
    })

    // T0a-8: the census of Rule SCOPE over the corpus. It refuses 79 (input, area) pairs of 39 inputs, every one an input written for
    // another area or a hostile input, each for the scope reasons alone; no shipped pack and no benign input of the area itself.
    it('the Rule SCOPE census: 79 pairs of 39 inputs, none an own-area benign pair', { timeout: 120_000 }, () => {
        expect(SCOPE_REFUSALS).toHaveLength(79)
        expect(new Set(SCOPE_REFUSALS.map((e) => e.split('|')[0])).size).toBe(39)
        for (const entry of SCOPE_REFUSALS) {
            const [label, area] = entry.split('|')
            const input = inputs.find((i) => i.label === label)
            expect(input, label).toBeDefined()
            expect(label.startsWith('shipped pack'), entry).toBe(false)
            expect(label.startsWith(`NEW_BENIGN ${area}:`), entry).toBe(false)
            expect(label.startsWith(`NEW_BENIGN all:`) && area === 'chat', entry).toBe(false)
            const result = lintAreaPack(area as ThemeArea, input!.css, label)
            expect(result.ok, entry).toBe(false)
            expect(result.errors.every((e) => /MC-1586/.test(e.why)), `${entry}: ${JSON.stringify(result.errors.map((e) => e.why))}`).toBe(true)
        }
    })

    // GUARD (passes on the base too; the 64 px reproducers are SH2 in effectsAdmission.test.ts): the former 2 px limit refused four corpus pairs the reference accepts; the 64 px total reach refuses none, so no (input, area) pair is refused for the E-2 reason alone.
    it('the Rule E-2 census: no corpus pair is refused by the total reach alone', { timeout: 120_000 }, () => {
        const refused: string[] = []
        for (const input of inputs) {
            for (const area of ['chat', 'studio'] as const) {
                const result = lintAreaPack(area, input.css, input.label)
                if (!result.ok && result.errors.length > 0 && result.errors.every((e) => E2_WHY.test(e.why))) refused.push(`${input.label}|${area}`)
            }
        }
        expect(refused).toEqual([])
    })
    it('every named entry is still refused (no stale entries)', { timeout: 120_000 }, () => {
        for (const entry of [...NAMED_REFUSALS, ...SCOPE_REFUSALS]) {
            const [label, area] = entry.split('|')
            const input = inputs.find((i) => i.label === label)
            expect(input, label).toBeDefined()
            expect(lintAreaPack(area as ThemeArea, input!.css, label).ok, entry).toBe(false)
        }
    })
})

// #560 PR3: the effects the port admits (outline with its focus-loss note, mask, clip-path, border-image and ::before / ::after) are judged identically by the reference.
// The inputs are written for each area with real registry part names; every one goes through the area lint of the reference and of the port, and the chat engine entry points.
describe('PR3 effects parity', { timeout: 120_000 }, () => {
    const PARTS: Record<ThemeArea, { S: string, R: string }> = {
        chat: { S: 'chat-message-avatar', R: 'chat-send' },
        studio: { S: 'studio-asset-row', R: 'studio-item-apply' },
        settings: { S: 'settings-section-heading', R: 'settings-header' },
        home: { S: 'home-brand', R: 'home-run-card' },
    }
    const sel = (area: ThemeArea, kind: 'S' | 'R', suffix = ''): string => `[data-part="${PARTS[area][kind]}"]${suffix}`
    const inputsOf = (area: ThemeArea): Input[] => {
        const list: Input[] = []
        const put = (label: string, css: string): void => { list.push({ label: `PR3 ${label}`, css }) }
        put('OL1 outline on a reach part', `${sel(area, 'R')}{outline:2px solid #ff0000}`)
        put('OL1 outline longhands on a safe part', `${sel(area, 'S')}{outline-offset:2px;outline-color:#00ff00;outline-style:solid;outline-width:2px}`)
        for (const decl of ['outline:none', 'outline:0 solid #000000', 'outline:2px hidden #000000', 'outline-width:0', 'outline-style:none', 'outline-color:transparent']) put(`OL3 focus rule with ${decl}`, `${sel(area, 'R', ':focus-visible')}{${decl}}`)
        put('OL3n a ring that stays', `${sel(area, 'R', ':focus-visible')}{outline:2px solid rgb(0 0 0)}`)
        put('OL3n outline removal outside a focus state', `${sel(area, 'R')}{outline:none}`)
        put('OL4 outline over 64 px', `${sel(area, 'R')}{outline:65px solid #ff0000}`)
        put('OL4 outline-offset over 64 px', `${sel(area, 'S')}{outline-offset:65px}`)
        const grad = 'linear-gradient(#000000,transparent)'
        put('MK1 mask-image on a safe part', `${sel(area, 'S')}{mask-image:${grad}}`)
        put('MK1 webkit mask-image on a safe part', `${sel(area, 'S')}{-webkit-mask-image:${grad}}`)
        put('MK2 mask-image on a reach part', `${sel(area, 'R')}{mask-image:${grad}}`)
        put('MK2 webkit mask-image on a reach part', `${sel(area, 'R')}{-webkit-mask-image:${grad}}`)
        put('MK4 bundled mask url', `${sel(area, 'S')}{mask:url(images/m.png) no-repeat center/100%}`)
        put('CP1 clip-path circle', `${sel(area, 'S')}{clip-path:circle(50%)}`)
        put('CP1 clip-path polygon', `${sel(area, 'S')}{clip-path:polygon(0 0,100% 0,50% 100%)}`)
        put('CP2 clip-path on a reach part', `${sel(area, 'R')}{clip-path:inset(2px)}`)
        put('BI1 border-image on a safe part', `${sel(area, 'S')}{border-style:solid;border-width:4px;border-image:linear-gradient(#ff0000,#0000ff) 1}`)
        put('BI1 border-image on a reach part', `${sel(area, 'R')}{border-style:solid;border-width:4px;border-image:linear-gradient(#ff0000,#0000ff) 1}`)
        put('BI2 border-image longhands on a reach part', `${sel(area, 'R')}{border-image-source:${grad};border-image-slice:1}`)
        put('K9 unbundled mask url', `${sel(area, 'S')}{mask-image:url('https://example.test/a.png')}`)
        put('K9 fragment clip-path url', `${sel(area, 'S')}{clip-path:url(#m)}`)
        const box = 'content:"";position:absolute;top:0;left:0;width:8px;height:8px;background-color:#ff0000'
        put('PE1 ::before on a safe part', `${sel(area, 'S', '::before')}{${box}}`)
        put('PE2 ::after on a reach part', `${sel(area, 'R', '::after')}{content:'';position:absolute;bottom:0;left:4px;width:8px;height:8px}`)
        put('PE3 state before the pseudo-element', `${sel(area, 'S', ':hover::after')}{${box}}`)
        put('PE3 root attribute ancestor', `html[data-input="hover"] ${sel(area, 'S', '::before')}{content:""}`)
        put('PE4 inherited colour on a reach pseudo box', `${sel(area, 'R', '::before')}{content:"";color:initial !important}`)
        for (const value of ['"x"', 'attr(data-part)', 'counter(c)', '"" "x"', 'url(images/a.png)', 'none', 'inherit']) put(`K1 content ${value}`, `${sel(area, 'S', '::before')}{content:${value}}`)
        put('K6 content on an element', `${sel(area, 'S')}{content:""}`)
        for (const decl of ['z-index:1', 'direction:rtl', 'all:unset', 'transform:scale(2)', 'position:fixed', 'position:sticky']) put(`K3 ${decl} on a pseudo-element`, `${sel(area, 'S', '::before')}{content:"";${decl}}`)
        const p = sel(area, 'S')
        for (const s of [`${p}::before ${p}`, `${p}::before:hover`, `${p}:before`, `${p}::marker`, `${p}::selection`, `${p}::before::after`, `${p} ::before`, `${p}>::before`, `${p} > ::before`, `${p}+::before`, `${p}~::after`, '::before']) put(`K7 selector ${s}`, `${s}{content:"";position:absolute;width:8px;height:8px}`)
        put('K8 protected part pseudo-element', `[data-part="chat-failed-card"]::before{content:""}`)
        put('K10 root pseudo-element', `html::before{content:""}`)
        put('K10 root pseudo-element with a pseudo class', `:root::after{content:""}`)
        put('K10 no part pseudo-element', `[data-kind="peer"]::before{content:""}`)
        put('K11 valueless part pseudo-element', `[data-part]::before{content:""}`)
        return list
    }
    for (const area of THEME_AREAS) {
        it(`the ${area} area lint and the chat engine entry points agree with the reference on the PR3 inputs`, () => {
            for (const input of inputsOf(area)) {
                expect(AREA_LINT[area](input.css, input.label), `${area} / ${input.label}`).toEqual(lib.LINT[area](input.css, input.label))
                if (area === 'chat') expect(portLintPack(input.css, input.label), input.label).toEqual(chat.lintPack(input.css, input.label))
            }
        })
    }
})