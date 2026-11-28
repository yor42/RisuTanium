// The popups base (overlay-pack-base.css) against the overlay role defaults (overlay-roles.css) and a pack's popups :root rule, through the
// cascade model (J2b, MC-5111, MC-5115). With no data-theme-pack-base the defaults stay the scheme roles; with it the nine roles are the
// registry's reference values, the light block wins on a light host, and a pack's :root still wins over both.
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { cr, parseConcrete } from '../../ts/themePack/colour'
import { POPUPS_OVERLAY_LIGHT_PINS } from '../../ts/themePack/lightBase'
import { POPUPS_REGISTRY } from '../../ts/themePack/registries/popups'
import { CascadeModel, compileRules, readRepoFile, type ModelSheet } from './cascadeModel'

const ROLES = ['--overlay-fg', '--overlay-fg-2', '--overlay-canvas', '--overlay-surface', '--overlay-surface-raised', '--overlay-selected', '--overlay-edge', '--overlay-edge-strong', '--overlay-danger']
const BASE = 'data-theme-pack-base'

const roles = (): ModelSheet => ({ name: 'overlay-roles', css: readRepoFile('src/styles/overlay-roles.css') })
const base = (): ModelSheet => ({ name: 'overlay-pack-base', css: readRepoFile('src/styles/overlay-pack-base.css') })
const model = (...sheets: ModelSheet[]): CascadeModel => new CascadeModel(compileRules(sheets))
const root = (): HTMLElement => document.documentElement

beforeEach(() => root().removeAttribute(BASE))
afterEach(() => root().removeAttribute(BASE))

describe('J2b the popups base cascade', () => {
    test('T24 (compatibility guard, passes before and after): with no base attribute every role stays the scheme role it defaulted to', () => {
        const scheme: ModelSheet = { name: 'scheme', css: ':root{--risu-theme-textcolor:#111111;--risu-theme-textcolor2:#222222;--risu-theme-bgcolor:#333333;--risu-theme-darkbg:#444444;--risu-theme-darkbutton:#555555;--risu-theme-selected:#666666;--risu-theme-borderc:#777777;--risu-theme-darkborderc:#888888;--risu-theme-draculared:#999999}' }
        const m = model(scheme, roles(), base())
        expect(ROLES.map((role) => m.custom(root(), role))).toEqual(['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888', '#999999'])
    })

    test('T24 (new-rule guard): a dark base pins the nine roles to the registry reference values', () => {
        root().setAttribute(BASE, 'dark')
        const m = model(roles(), base())
        expect(m.custom(root(), '--overlay-fg')).toBe('#f8f8f2')
        expect(m.custom(root(), '--overlay-surface')).toBe('#21222c')
        for (const role of ROLES) expect(m.custom(root(), role), role).toMatch(/^#[0-9a-f]{6}$/)
    })

    test('T24L (new-rule guard): the light base value is the literal POPUPS_OVERLAY_LIGHT_PINS for every role', () => {
        root().setAttribute(BASE, 'light')
        const m = model(roles(), base())
        for (const [role, value] of POPUPS_OVERLAY_LIGHT_PINS) expect(m.custom(root(), role), role).toBe(value)
        expect(POPUPS_OVERLAY_LIGHT_PINS.map(([role]) => role).sort()).toEqual([...ROLES].sort())
    })

    // The page's own list: dropping the import from App.svelte leaves MC-5111 and MC-5115 with no effect at runtime, and the light proof judging pins the page never sets.
    const appSheets = (): ModelSheet[] => [...readRepoFile('src/App.svelte').matchAll(/^\s*import\s+'([^']+\.css)';?\s*$/gm)]
        .map((m) => path.posix.normalize(path.posix.join('src', m[1])))
        .map((file) => ({ name: file, css: readRepoFile(file) }))

    test('T24 (reproducer): App.svelte loads overlay-pack-base.css after overlay-roles.css, and its list pins the dark and the light values', () => {
        const names = appSheets().map((sheet) => sheet.name)
        expect(names).toContain('src/styles/overlay-pack-base.css')
        expect(names.indexOf('src/styles/overlay-pack-base.css')).toBeGreaterThan(names.indexOf('src/styles/overlay-roles.css'))
        root().setAttribute(BASE, 'dark')
        expect(model(...appSheets()).custom(root(), '--overlay-fg')).toBe('#f8f8f2')
        root().setAttribute(BASE, 'light')
        for (const [role, value] of POPUPS_OVERLAY_LIGHT_PINS) expect(model(...appSheets()).custom(root(), role), role).toBe(value)
    })

    test('T30 (drift guard): the dark block equals the reference tokens the judge reads, in order, and every pair passes on them', () => {
        const css = readRepoFile('src/styles/overlay-pack-base.css').replace(/\/\*[\s\S]*?\*\//g, '')
        const dark = /:root:where\(\[data-theme-pack-base\]\)\s*\{([^}]*)\}/.exec(css)
        expect(dark).not.toBeNull()
        const pins = [...dark![1].matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)].map((m): [string, string] => [m[1], m[2].trim()])
        expect(pins).toEqual([...POPUPS_REGISTRY.tokens!])
        const value = (name: string): number[] => parseConcrete(pins.find(([n]) => n === name)![1])!
        for (const [fg, bg, ratio] of POPUPS_REGISTRY.pairs ?? []) expect(cr(value(fg), value(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(ratio)
    })

    test('T24 (guard): a pack popups :root role beats the base at either tone, and only for the role it sets', () => {
        const pack: ModelSheet = { name: 'pack', css: ':root{--overlay-surface:#123456}' }
        for (const tone of ['dark', 'light']) {
            root().setAttribute(BASE, tone)
            const m = model(roles(), base(), pack)
            expect(m.custom(root(), '--overlay-surface'), tone).toBe('#123456')
            expect(m.custom(root(), '--overlay-fg'), tone).toMatch(/^#[0-9a-f]{6}$/)
        }
    })

    test('T24 (guard): the base ties a pack :root on specificity, so the pack wins only by loading later', () => {
        root().setAttribute(BASE, 'light')
        const pack: ModelSheet = { name: 'pack', css: ':root{--overlay-edge:#abcdef}' }
        expect(model(roles(), pack, base()).custom(root(), '--overlay-edge')).toBe('#3d4ba8')
    })
})
