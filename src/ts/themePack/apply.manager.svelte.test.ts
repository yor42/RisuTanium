// @vitest-environment jsdom
/**
 * The apply core over the manager area (shape and parts only, #2287). REAL: apply.ts, intake, the validator (through the real worker handler behind a fake
 * channel), the surface gate and the packs `zipPack` builds. FAKED: the page store, `URL.createObjectURL` and `revokeObjectURL`.
 */
import { createHash } from 'node:crypto'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JudgeResponse } from './worker/judgeHandler'
import { commitPackSheet, preparePackSheet, resetPackSheetForTests, type Prepared } from './apply'
import { declareSurface, installThemePackGate, resetThemePackGateForTests, screenMasked } from './surfaceGate.svelte'
import { judgeRig, type JudgeRig } from './fixtures/judgeRig'
import { manifestText, validPackFiles, zipPack, type PackFile } from './fixtures/packBuilder'

//#region module mocks

const world = vi.hoisted(() => ({ files: new Map<string, Uint8Array>() }))

vi.mock('../storage/store/appStore', () => ({
    getAppStore: async () => ({ read: async (key: string) => ({ bytes: world.files.get(key) ?? null, version: null }) }),
}))
vi.mock('../globalApi.svelte', () => ({ getFileSrc: vi.fn() }))

//#endregion

//#region fixtures

const BASE = 'data-theme-pack-base'
const AREA = 'data-theme-pack-area'
const LEAF = '[data-part="chat-message-avatar"]{opacity:1}'
const MANAGER_X = '[data-part="manager-title"]{color:#ddd;letter-spacing:1px}'
const POPUPS_X = '[data-part="toast-text"]{background-color:#7a1f5c;border-radius:6px}'

function packOf(files: Readonly<Record<string, PackFile>>, modes: readonly string[] = ['dark']): Uint8Array {
    return zipPack(validPackFiles({ 'manifest.json': manifestText({ name: 'Test Pack', modes }), ...files }))
}

function store(bytes: Uint8Array): string {
    const key = `assets/tp-${createHash('sha256').update(bytes).digest('hex')}.risutheme`
    world.files.set(key, bytes.slice())
    return key
}

let savedCreate: typeof URL.createObjectURL | undefined
let savedRevoke: typeof URL.revokeObjectURL | undefined
let minted = 0

function installUrlFake(): void {
    savedCreate = URL.createObjectURL
    savedRevoke = URL.revokeObjectURL
    URL.createObjectURL = (): string => `blob:http://localhost/${++minted}`
    URL.revokeObjectURL = (): void => {}
}

function restoreUrlFake(): void {
    for (const [name, saved] of [['createObjectURL', savedCreate], ['revokeObjectURL', savedRevoke]] as const) {
        if (saved === undefined) {
            Reflect.deleteProperty(URL, name)
        } else {
            Object.defineProperty(URL, name, { value: saved, configurable: true, writable: true })
        }
    }
}

function resetDocument(): void {
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    const custom = document.createElement('style')
    custom.id = 'customcss'
    document.body.appendChild(custom)
}

const prepare = async (bytes: Uint8Array, rig: JudgeRig = judgeRig()): Promise<Prepared | { ok: false; stale: true }> =>
    preparePackSheet({ kind: 'archive', key: store(bytes) }, rig.session, () => true)

function accepted(prepared: Prepared | { ok: false; stale: true }): Extract<Prepared, { ok: true }> {
    if (prepared.ok !== true) {
        throw new Error(`expected an accepted sheet, got ${JSON.stringify(prepared)}`)
    }
    return prepared
}

const elementOf = (prepared: Extract<Prepared, { ok: true }>, area: string) => prepared.elements.find((element) => element.area === area)
const sheetOf = (area: string): HTMLStyleElement | null => document.head.querySelector(`style[data-theme-pack="${area}"]`) ?? document.body.querySelector(`style[data-theme-pack="${area}"]`)
const rootAttr = (name: string): string | null => document.documentElement.getAttribute(name)

const dropped = (label: string) => (response: JudgeResponse): JudgeResponse => response.ok
    ? { ...response, results: Object.fromEntries(Object.entries(response.results).filter(([name]) => name !== label)) }
    : response

function openGate(open: { settingsOpen: boolean, studioOpen: boolean, managerOpen: boolean }): void {
    installThemePackGate((area) => screenMasked(area, open))
    declareSurface('chat')
    declareSurface('manager')
    flushSync()
}

//#endregion

beforeEach(() => {
    world.files.clear()
    minted = 0
    resetDocument()
    installUrlFake()
})

afterEach(() => {
    resetPackSheetForTests()
    resetThemePackGateForTests()
    restoreUrlFake()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
})

describe('a manager area is judged, applied and shown while the manager is open', () => {
    it('TT.1 (reproducer; fails at the base: skippedAreas is [manager] and no manager element exists): the manager element is on, on the dark base, and nothing is skipped', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF, 'manager.css': MANAGER_X })))
        expect(prepared.skippedAreas).toEqual([])
        const manager = elementOf(prepared, 'manager')
        expect(manager?.base).toBe('dark')
        openGate({ settingsOpen: false, studioOpen: false, managerOpen: true })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs, colours: true })).toEqual({ ok: true })
        expect(sheetOf('manager')?.getAttribute('media')).toBe('all')
        expect(sheetOf('chat')?.getAttribute('media')).toBe('not all')
        expect(rootAttr(BASE)).toBe('')
        expect(rootAttr(AREA)).toBe('manager')
    })

    it('TT.1b (reproducer; fails at the base with no manager element): shape mode applies the shape text of the manager sheet, with no colour declaration', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF, 'manager.css': MANAGER_X })))
        const manager = elementOf(prepared, 'manager')
        expect(manager?.shapeText).toContain('letter-spacing')
        expect(manager?.shapeText).not.toMatch(/color:/)
        openGate({ settingsOpen: false, studioOpen: false, managerOpen: true })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs, colours: false })).toEqual({ ok: true })
        const sheet = sheetOf('manager')
        expect(sheet?.getAttribute('media')).toBe('all')
        expect(sheet?.textContent).toContain('letter-spacing')
        expect(sheet?.textContent).not.toMatch(/#ddd/)
        expect(rootAttr(BASE)).toBeNull()
        expect(rootAttr(AREA)).toBeNull()
    })

    it('TT.1b2 (reproducer): a dropped manager#shape verdict gives no shape text and keeps the colour text', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF, 'manager.css': MANAGER_X }), judgeRig({ rewrite: dropped('manager#shape') })))
        const manager = elementOf(prepared, 'manager')
        expect(manager?.shapeText).toBeNull()
        expect(manager?.text).toMatch(/color:\s*#ddd/i)
    })

    it('TT.1c (guard, passes before and after): a pack with no manager.css has no manager element, and an open manager shows none of its sheets', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF })))
        expect(elementOf(prepared, 'manager')).toBeUndefined()
        openGate({ settingsOpen: false, studioOpen: false, managerOpen: true })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs, colours: true })).toEqual({ ok: true })
        expect(sheetOf('manager')).toBeNull()
        expect(sheetOf('chat')?.getAttribute('media')).toBe('not all')
        expect(rootAttr(BASE)).toBeNull()
    })

    it('TT.1d (reproducer; fails at the base with the overlay off): a popups sheet follows the manager element while the manager is shown', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF, 'manager.css': MANAGER_X, 'popups.css': POPUPS_X })))
        openGate({ settingsOpen: false, studioOpen: false, managerOpen: true })
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs, colours: true, popups: prepared.popups })).toEqual({ ok: true })
        const overlays = [...document.querySelectorAll('style[data-theme-pack="popups"]')]
        expect(overlays.length).toBeGreaterThan(0)
        expect(overlays.some((overlay) => overlay.getAttribute('media') === 'all')).toBe(true)
    })

    it('TT.4a (guard): Settings over the open manager turns the manager element off', async () => {
        const prepared = accepted(await prepare(packOf({ 'chat.css': LEAF, 'manager.css': MANAGER_X })))
        const open = { settingsOpen: true, studioOpen: false, managerOpen: true }
        openGate(open)
        expect(commitPackSheet({ elements: prepared.elements, blobs: prepared.blobs, colours: true })).toEqual({ ok: true })
        expect(sheetOf('manager')?.getAttribute('media')).toBe('not all')
    })
})
