// @vitest-environment jsdom

/**
 * `LoreBookData.svelte` shows every entry field whatever the character's Lore Plus switch says. The pre-removal
 * caller still passed a `lorePlus` prop; the component ignores it, so an opened entry keeps its activation keys,
 * secondary keys, activation probability, insert order, selective, regex and case-sensitive controls. Mounts the
 * REAL component with the mocks of `LoreBookData.valueNames.svelte.test.ts`.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { loreBook } from 'src/ts/storage/database.svelte'

vi.mock('src/ts/stores.svelte', () => ({
    DBState: {
        db: {
            hotkeys: [],
            longPressToPopupEditor: false,
            localActivationInGlobalLorebook: false,
        },
    },
    selIdState: { selId: 0 },
    disableHighlight: writable(false),
    popUpEditorStore: { open: false, value: '', mode: 'default', language: 'markdown' },
}))
vi.mock('src/ts/storage/database.svelte', () => ({
    getCurrentCharacter: vi.fn(() => ({ globalLore: [] })),
    getCurrentChat: vi.fn(() => ({ localLore: [] })),
}))
vi.mock('src/ts/gui/guisize', () => ({
    textAreaSize: writable(0),
    textAreaTextSize: writable(1),
}))
vi.mock('src/ts/gui/highlight', () => ({
    highlighter: vi.fn(),
    getNewHighlightId: vi.fn(() => 1),
    removeHighlight: vi.fn(),
    AllCBS: ['random', 'randint'],
}))
vi.mock('src/ts/util', () => ({ sleep: vi.fn(async () => {}) }))
vi.mock('src/ts/platform', () => ({ isMobile: false }))
vi.mock('src/ts/hotkey', () => ({ hotkeyMatches: vi.fn(() => false) }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => false), alertMd: vi.fn() }))
vi.mock('src/ts/tokenizer', () => ({ tokenizeAccurate: vi.fn(async () => 0) }))
vi.mock('./LoreBookList.svelte', () => ({ default: () => {} }))

import { language } from 'src/lang'
import LoreBookData from './LoreBookData.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

async function mountRow(value: loreBook, extraProps: Record<string, unknown>): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(LoreBookData, {
        target,
        props: { value, idx: 0, idgroup: 'g', externalLoreBooks: [value], isOpen: true, ...extraProps },
    } as never) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    await tick()
    flushSync()
    return target
}

const entry = (): loreBook => ({
    key: 'k', comment: 'Entry', content: 'text', mode: 'normal', insertorder: 100, alwaysActive: false,
    secondkey: 'k2', selective: true, activationPercent: 50, useRegex: false,
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

const has = (target: HTMLElement, text: string): boolean => (target.textContent ?? '').includes(text)

describe('LoreBookData shows every field regardless of the legacy lorePlus prop', () => {
    for (const [kind, label, extra] of [['guard', 'no prop', {}], ['regression reproducer', 'the legacy prop true (the pre-removal caller)', { lorePlus: true }]] as const) {
        test(`R8 ${kind}: ${label} keeps activation keys, secondary keys, probability, insert order, selective, regex and case sensitivity`, async () => {
            const target = await mountRow(entry(), extra)
            const fields = { activationKeys: language.activationKeys, secondaryKeys: language.SecondaryKeys, activationProbability: language.activationProbability, insertOrder: language.insertOrder, selective: language.selective, regex: language.useRegexLorebook, caseSensitive: language.caseSensitive }
            // Names every missing field at once, so each removed guard maps to its own entry.
            expect(Object.entries(fields).filter(([, text]) => !has(target, text)).map(([name]) => name)).toEqual([])
        })
    }
})
