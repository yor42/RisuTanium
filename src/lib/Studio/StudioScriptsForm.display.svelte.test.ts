// @vitest-environment jsdom
/**
 * TS25-S: nothing the scripts form shows becomes markup. Hostile text goes into the Lua code, the legacy code, CharacterJS,
 * an interim row name, an unreadable row's JSON and the import ask's owner name; each shows as characters, no element is
 * made from it, and no handler runs. No sanitizer runs in this form, so the proof is that no element appears at all (a
 * sanitizer would pass these cells too: jsdom is used because its parser is the one that would build the elements).
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const db = $state({ db: { characters: [] as Record<string, unknown>[], modules: [] as unknown[], showDeprecatedTriggerV1: false } })
const popUpEditorStore = $state({ open: false, value: '', mode: 'default', language: 'markdown' })
const picked = vi.hoisted(() => ({ file: null as { name: string, data: Uint8Array } | null }))

vi.mock('../../ts/stores.svelte', () => ({
    get DBState() { return db },
    get popUpEditorStore() { return popUpEditorStore },
    selIdState: { selId: 0 },
    QuickSettings: { open: true },
}))
vi.mock('../../ts/globalApi.svelte', () => ({ downloadFile: vi.fn(), openURL: vi.fn(), getSaveMarkCount: () => 0, getFileSrc: async () => '', readImage: async () => undefined, saveAsset: async () => '' }))
vi.mock('../../ts/util', () => ({ selectSingleFile: async () => picked.file }))
vi.mock('../../ts/studio/studioBack.svelte', () => ({ registerStudioBackLayer: () => {} }))
vi.mock('../../lang', async () => {
    const helpers = await import('../../ts/studio/studioFixtures.test-helpers')
    return { language: helpers.studioLanguageMock() }
})

import { EVENT, HEADER, LUA_ROW, V1 } from '../../ts/studio/edit/tests/triggerOpsFixtures.test-helpers'
import type { OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import StudioScriptsForm from './StudioScriptsForm.svelte'

// Three kinds of hostile text in one string: an image with a handler, a script element and an svg with a handler.
const RAW = '<img src=x onerror=window.__probe=1><script>window.__probe=2</script>"><svg onload=window.__probe=3>'
// The same without a double quote, for the cell that shows it inside JSON (a quote would be escaped there).
const SAFE = '<img src=x onerror=window.__probe=1><script>window.__probe=2</script><svg onload=window.__probe=3>'

let app: ReturnType<typeof mount> | undefined
let host: HTMLElement | undefined
type Probe = { __probe?: number }

function show(character: Record<string, unknown>): void {
    db.db.characters = [{ chaId: 'cha-1', type: 'character', name: 'Alice', ...character }]
    host = document.createElement('div')
    document.body.appendChild(host)
    app = mount(StudioScriptsForm, { target: host, props: { ownerType: 'character', selectionKey: 'character:cha-1', chaId: 'cha-1', moduleId: null, slotIndex: null } })
    flushSync()
}

const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)

function expectNoMarkup(): void {
    expect(document.querySelector('img')).toBeNull()
    expect(document.querySelector('script')).toBeNull()
    expect(document.querySelector('svg[onload]')).toBeNull()
    expect((window as unknown as Probe).__probe).toBeUndefined()
}

beforeEach(() => {
    ;(window as unknown as Probe).__probe = undefined
    picked.file = null
    setStudioHistoryServiceForTests({
        useOwner: () => {},
        setAck: () => {},
        closeOpenStep: () => {},
        view: (owner: string) => ({
            ownerKey: owner, phase: 'ready', banner: null, restricted: false, editable: true, persisted: true,
            done: [], undone: [], deleted: [], restore: null,
        }),
    } as unknown as OwnerHistoryService)
})

afterEach(async () => {
    if (app) await unmount(app)
    app = undefined
    host?.remove()
    host = undefined
    resetStudioHistoryAccessorForTests()
})

describe('TS25-S: hostile text shows as characters', () => {
    test('the Lua code', () => {
        show({ triggerscript: [{ ...LUA_ROW(), effect: [{ type: 'triggerlua', code: RAW }] }] })
        expect((part('studio-scripts-lua') as HTMLTextAreaElement).value).toBe(RAW)
        expectNoMarkup()
    })

    test('the legacy code', () => {
        show({ triggerscript: [{ ...LUA_ROW(), effect: [{ type: 'triggercode', code: RAW }] }] })
        expect(part('studio-scripts-legacy-code')?.textContent).toBe(RAW)
        expectNoMarkup()
    })

    test('CharacterJS', () => {
        show({ triggerscript: [], virtualscript: RAW })
        expect((part('studio-scripts-charjs') as HTMLTextAreaElement).value).toBe(RAW)
        expectNoMarkup()
    })

    test('an interim row name', () => {
        show({ triggerscript: [HEADER(), EVENT(RAW)] })
        expect(part('studio-scripts-form')?.textContent).toContain(RAW)
        expectNoMarkup()
    })

    test('an unreadable row JSON', () => {
        show({ triggerscript: [V1('R0'), SAFE] })
        const row = part('studio-scripts-unreadable-row')
        expect(row?.textContent).toContain(SAFE)
        expectNoMarkup()
    })

    test('an unreadable whole-list value', () => {
        show({ triggerscript: SAFE })
        expect(part('studio-scripts-unreadable')?.textContent).toContain(SAFE)
        expectNoMarkup()
    })

    test('the import ask owner name', async () => {
        picked.file = { name: 'triggers.json', data: new TextEncoder().encode(JSON.stringify([EVENT('E1')])) }
        show({ name: RAW, lowLevelAccess: true, triggerscript: [HEADER(), EVENT('E0')] })
        ;(part('studio-scripts-import') as HTMLButtonElement).click()
        for (let turn = 0; turn < 20; turn += 1) await Promise.resolve()
        flushSync()
        expect(part('studio-scripts-import-confirm-body')?.textContent).toContain(RAW)
        expectNoMarkup()
    })
})
