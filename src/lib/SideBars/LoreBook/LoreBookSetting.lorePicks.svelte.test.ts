// @vitest-environment jsdom

/**
 * `LoreBookSetting.svelte`: the Lore Plus entries-per-message input and the dense status line. Mounts the REAL
 * component on the settings tab; the lorebook process module, the nested list, the alert layer, the stores and the
 * platform flag are mocks.
 *
 * Titles beginning "regression reproducer:" fail on the base, which has no input and no line; "guard:" passes before and
 * after.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({ mobile: false }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(0),
        selIdState: { selId: 0 },
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/platform', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/platform')>()
    return Object.defineProperty({ ...original }, 'isMobile', { get: () => h.mobile, enumerable: true })
})
vi.mock('src/ts/process/lorebook.svelte', () => ({
    addLorebook: vi.fn(),
    addLorebookFolder: vi.fn(),
    exportLoreBook: vi.fn(),
    importLoreBook: vi.fn(),
}))
vi.mock('./LoreBookList.svelte', () => ({ default: () => {} }))
vi.mock('src/ts/alert', () => ({ alertMd: vi.fn() }))

import { language } from 'src/lang'
import { setServiceKey } from 'src/ts/connections/serviceKeys'
import { LORE_PICKS_RANGE } from 'src/ts/process/memory/chroMemory/lorePicks'
import { setLocalModelsOnPhoneAllowed } from 'src/ts/process/memory/chroMemory/localModelsOnPhone.svelte'
import { chroLoreTrace } from 'src/ts/process/memory/chroMemory/traceStore'
import type { ChroLoreTrace } from 'src/ts/process/memory/chroMemory/loreRecall'
import { selectedCharID, DBState } from 'src/ts/stores.svelte'
import LoreBookSetting from './LoreBookSetting.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

function owner(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        chaId: 'c0', name: 'c0', type: 'character', chatPage: 0, globalLore: [], lorePlus: true,
        chats: [{ id: 'c0-chat-0', message: [], note: '', name: '', localLore: [] }],
        ...over,
    }
}

function install(char: Record<string, unknown> = owner(), db: Record<string, unknown> = {}): void {
    DBState.db = {
        bulkEnabling: false, useExperimental: true, loreBookToken: 100, loreBookDepth: 3, hypaModel: 'MiniLM',
        characters: [char],
        ...db,
    } as unknown as Database
}

async function show(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(LoreBookSetting, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    await tick()
    ;(Array.from(target.querySelectorAll<HTMLButtonElement>('div.rounded-md button'))[2]).click()
    flushSync()
    await tick()
    flushSync()
    return target
}

const picksInput = (target: HTMLElement): HTMLInputElement | null => target.querySelector<HTMLInputElement>('input[type="number"][placeholder="3"]')
const providerOf = (target: HTMLElement): string | null => Array.from(target.querySelectorAll('span')).map((s) => s.textContent ?? '').find((t) => /are sent to/.test(t)) ?? null
const lineOf = (target: HTMLElement): string => Array.from(target.querySelectorAll('span')).map((s) => s.textContent ?? '').find((t) => /Keywords only|Checked on your next|As of your last/.test(t)) ?? ''

function type(input: HTMLInputElement, value: string): void {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}
function leave(input: HTMLInputElement): void {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
}

function traceFor(chatKey: string, state: 'ready' | 'building' | 'off', reason: string | null): Readonly<ChroLoreTrace> {
    return {
        v: 1, chatKey, at: 0, ms: 0, mode: 'inject', outcome: 'placed',
        query: { chars: 0, terms: 0 },
        budget: { loreToken: 0, unused: 0, cap: 0, limit: 0, used: 0 },
        candidates: { missed: 0, staticExcluded: 0, linked: 0, duplicate: 0, identityMiss: 0, eligible: 0 },
        admission: { tau: null, rejected: 0 },
        index: { state: 'ready' } as ChroLoreTrace['index'],
        items: [], renders: 0, droppedEmpty: 0, trimmed: null,
        dense: { state, reason, vectors: 0, candidates: 0, denseOnly: 0, floor: 0.5, queryMs: 0, ms: 0 },
    }
}

beforeEach(() => {
    h.mobile = false
    selectedCharID.set(0)
    chroLoreTrace.set(null)
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    chroLoreTrace.set(null)
})

describe('T12 classic Lore Plus picks input and status line', () => {
    test('regression reproducer: Lore Plus on shows the input named by its label and the line before any send', async () => {
        install()
        const target = await show()
        const input = picksInput(target)!
        expect(input).not.toBeNull()
        expect(input.min).toBe(String(LORE_PICKS_RANGE.min))
        expect(input.max).toBe(String(LORE_PICKS_RANGE.max))
        expect(input.getAttribute('aria-labelledby')).toBeTruthy()
        expect(document.getElementById(input.getAttribute('aria-labelledby')!)?.textContent).toBe(language.lorePlusMaxPicks)
        expect(lineOf(target)).toBe(language.loreStatusNoSend)
    })

    test('regression reproducer: Lore Plus off, or experimental off, shows neither the input nor the line', async () => {
        install(owner({ lorePlus: false }))
        expect(picksInput(await show())).toBeNull()
        install(owner({ lorePlus: undefined }))
        expect(picksInput(await show())).toBeNull()
        install(owner(), { useExperimental: false })
        const target = await show()
        expect(picksInput(target)).toBeNull()
        expect(lineOf(target)).toBe('')
    })

    test('regression reproducer: on a phone with a local model the line names the refusal before any send', async () => {
        h.mobile = true
        install()
        const target = await show()
        expect(lineOf(target)).toBe(language.loreStatusPhone)
        // The line follows the switch for local models on this phone.
        try {
            setLocalModelsOnPhoneAllowed(true)
            flushSync()
            expect(lineOf(target)).toBe(language.loreStatusNoSend)
        } finally {
            setLocalModelsOnPhoneAllowed(false)
        }
    })

    test('regression reproducer (T12): a hosted model with a key names its provider and reads as ready to check; Voyage names Voyage AI', async () => {
        install(owner(), { hypaModel: 'openai3small' })
        await setServiceKey(DBState.db, 'supaMemoryKey', 'SYN-oai')
        const target = await show()
        expect(lineOf(target)).toBe('Checked on your next message.')
        expect(providerOf(target)).toBe('Lorebook entries and the latest chat message are sent to OpenAI for matching by meaning.')
        install(owner(), { hypaModel: 'voyageContext3' })
        await setServiceKey(DBState.db, 'voyageApiKey', 'SYN-voy')
        expect(providerOf(await show())).toBe('Lorebook entries and the latest chat message are sent to Voyage AI for matching by meaning.')
    })

    test('regression reproducer (T12b): a hosted model with no key says so and names no provider; typing a key turns the line to the next-message form', async () => {
        install(owner(), { hypaModel: 'openai3small' })
        const target = await show()
        expect(lineOf(target)).toBe(language.loreStatusNoKey)
        expect(providerOf(target)).toBeNull()
        await setServiceKey(DBState.db, 'supaMemoryKey', 'SYN-oai')
        flushSync()
        expect(lineOf(target)).toBe('Checked on your next message.')
        expect(providerOf(target)).not.toBeNull()
        await setServiceKey(DBState.db, 'supaMemoryKey', '   ')
        flushSync()
        expect(lineOf(target)).toBe(language.loreStatusNoKey)
        expect(providerOf(target)).toBeNull()
    })

    test('regression reproducer (T12b): a key typed after a no-key send shows the old trace framed as of the last message until the next send', async () => {
        install(owner(), { hypaModel: 'openai3small' })
        chroLoreTrace.set(traceFor('c0:c0-chat-0', 'off', 'no-key'))
        const target = await show()
        expect(lineOf(target)).toBe(language.loreStatusNoKey)
        await setServiceKey(DBState.db, 'supaMemoryKey', 'SYN-oai')
        flushSync()
        expect(lineOf(target)).toBe(`As of your last message: ${language.loreStatusNoKey}`)
    })

    test('regression reproducer (T13): the custom model with no threshold says so, names no provider and ignores a trace; with one it names its server', async () => {
        install(owner(), { hypaModel: 'custom' })
        chroLoreTrace.set(traceFor('c0:c0-chat-0', 'ready', null))
        const target = await show()
        expect(lineOf(target)).toBe(language.loreStatusCustomModel)
        expect(providerOf(target)).toBeNull()
        install(owner(), { hypaModel: 'custom', hypaCustomSettings: { url: 'http://10.0.0.5:8080/v1', key: '', model: 'm' }, ltmSettings: { customLoreFloor: 0.5 } })
        chroLoreTrace.set(null)
        const set = await show()
        expect(lineOf(set)).toBe(language.loreStatusNoSend)
        expect(providerOf(set)).toContain('10.0.0.5:8080')
    })

    test('guard (T14): with Lore Plus or the experimental switch off, or a local model, no provider line is shown', async () => {
        install(owner({ lorePlus: false }), { hypaModel: 'openai3small' })
        await setServiceKey(DBState.db, 'supaMemoryKey', 'SYN-oai')
        expect(providerOf(await show())).toBeNull()
        install(owner(), { hypaModel: 'openai3small', useExperimental: false })
        await setServiceKey(DBState.db, 'supaMemoryKey', 'SYN-oai')
        expect(providerOf(await show())).toBeNull()
        install(owner(), { hypaModel: 'MiniLM' })
        expect(providerOf(await show())).toBeNull()
    })

    test('regression reproducer: the owner trace is framed as of the last message and another owner trace is ignored', async () => {
        install()
        chroLoreTrace.set(traceFor('c0:c0-chat-0', 'ready', null))
        const mine = await show()
        expect(lineOf(mine)).toBe(`As of your last message: ${language.loreStatusReady}`)
        chroLoreTrace.set(traceFor('c01:other', 'ready', null))
        flushSync()
        expect(lineOf(mine)).toBe(language.loreStatusNoSend)
    })

    test('regression reproducer: a typed cap is clamped when the field is left, 99 shows 8 and 0 shows 1', async () => {
        install()
        const target = await show()
        const input = picksInput(target)!
        type(input, '99')
        leave(input)
        expect((DBState.db.characters[0] as unknown as { loreMaxPicks?: number }).loreMaxPicks).toBe(8)
        expect(input.value).toBe('8')
        type(input, '0')
        leave(input)
        expect((DBState.db.characters[0] as unknown as { loreMaxPicks?: number }).loreMaxPicks).toBe(1)
        expect(input.value).toBe('1')
    })

    test('regression reproducer: clearing the field removes the key, so the default applies', async () => {
        install(owner({ loreMaxPicks: 5 }))
        const target = await show()
        const input = picksInput(target)!
        expect(input.value).toBe('5')
        type(input, '')
        leave(input)
        expect('loreMaxPicks' in DBState.db.characters[0]).toBe(false)
        expect(input.value).toBe('')
    })

    test('regression reproducer: a group owner shows the input and writes the group field', async () => {
        install(owner({ type: 'group', chaId: 'g0', name: 'g0', characters: [], characterActive: [], characterTalks: [] }))
        const target = await show()
        const input = picksInput(target)!
        expect(input).not.toBeNull()
        type(input, '6')
        leave(input)
        expect((DBState.db.characters[0] as unknown as { loreMaxPicks?: number }).loreMaxPicks).toBe(6)
    })
})
