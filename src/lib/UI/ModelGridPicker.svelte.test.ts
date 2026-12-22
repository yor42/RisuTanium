// @vitest-environment jsdom

/**
 * `ModelGridPicker.svelte` over the REAL shared list cache, `SegmentedControl` and `TextInput`, with a test source
 * registered under the OpenRouter id and `ModelGrid` recording its props. Loading: the first load, a cache hit and a
 * switch from manual back to the list start at once; typing a key is debounced by 400 ms; any mode but 'manual' is the
 * list; a rejected load is shown in place of the grid and cleared by the next load or a cached list. Selecting: a pick
 * stores the display name, typing clears it, and both call `onModelChange`. While the source reports its key as
 * unavailable the picker reads and fills no cache, loads nothing, shows the hint and retries the key once per effect
 * run. Every test builds its cache ids from its own prefix because the list cache is module state.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'
import type { ModelGridItem } from 'src/ts/model/modelGrid'

type GridProps = {
    value?: string
    loading?: boolean
    items?: ModelGridItem[]
    fallbackLabel?: string
    onselect?: (id: string, displayName: string) => void
}

const h = vi.hoisted(() => ({
    prefix: 'p0',
    grids: [] as GridProps[],
    fetchItems: undefined as undefined | ((keyRef: string) => Promise<unknown[]>),
    onModelChange: undefined as undefined | (() => void),
    retryKey: undefined as undefined | (() => Promise<void>),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/model/modelGridSources', async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    const keyRef = () => (DBState.db as unknown as { keyRef: string }).keyRef
    const unavailable = () => (DBState.db as unknown as { keyUnavailable: boolean }).keyUnavailable
    return {
        modelGridSources: {
            openrouter: {
                label: 'Test',
                // An unreadable key reads as empty, exactly as the real sources' UI key does
                cacheKey: () => `${h.prefix}:${unavailable() ? '' : keyRef()}`,
                keyUnavailable: () => unavailable(),
                retryKey: () => h.retryKey!(),
                fetchItems: () => h.fetchItems!(keyRef()),
                modelKey: 'openrouterRequestModel',
                nameKey: 'openrouterRequestModelName',
                inputModeKey: 'openrouterInputMode',
                onModelChange: () => h.onModelChange?.(),
            },
        },
    }
})

// Passthrough spies: the real list cache stays in use, the spies only record who reads it
vi.mock('src/ts/model/modelGrid', async (importOriginal) => {
    const original = await importOriginal<typeof import('src/ts/model/modelGrid')>()
    return {
        ...original,
        getCachedModelGridItems: vi.fn(original.getCachedModelGridItems),
        hasModelGridCache: vi.fn(original.hasModelGridCache),
    }
})

vi.mock('src/lib/UI/ModelGrid.svelte', () => ({
    default: (_anchor: unknown, props: GridProps) => {
        h.grids.push(props)
    },
}))

import { DBState } from 'src/ts/stores.svelte'
import { getCachedModelGridItems, hasModelGridCache } from 'src/ts/model/modelGrid'
import ModelGridPicker from './ModelGridPicker.svelte'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []
let testCounter = 0
const fetchItems = vi.fn<(keyRef: string) => Promise<unknown[]>>()
const retryKey = vi.fn<() => Promise<void>>()

function item(id: string): ModelGridItem {
    return { id, displayName: id, providerName: 'T', description: '', context_length: 0, sortPrice: 1, prices: [] }
}

function db(): Record<string, unknown> {
    return DBState.db as unknown as Record<string, unknown>
}

function mountPicker(extra: Record<string, unknown> = {}): HTMLElement {
    DBState.db = {
        keyRef: 'one',
        keyUnavailable: false,
        openrouterRequestModel: 'm',
        openrouterRequestModelName: 'M',
        openrouterInputMode: 'list',
        ...extra,
    } as unknown as Database
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(ModelGridPicker, { target, props: { source: 'openrouter' } }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

async function advance(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms)
    flushSync()
}

function lastGrid(): GridProps {
    return h.grids[h.grids.length - 1]
}

beforeEach(() => {
    vi.useFakeTimers()
    testCounter += 1
    h.prefix = `p${testCounter}`
    h.grids = []
    h.onModelChange = undefined
    fetchItems.mockReset()
    fetchItems.mockImplementation(async (keyRef) => [item(`${keyRef}/a`)])
    h.fetchItems = fetchItems
    retryKey.mockReset()
    retryKey.mockResolvedValue(undefined)
    h.retryKey = retryKey
    vi.mocked(getCachedModelGridItems).mockClear()
    vi.mocked(hasModelGridCache).mockClear()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    vi.useRealTimers()
})

describe('loading', () => {
    test('the first load starts at once and fills the grid', async () => {
        mountPicker()
        expect(lastGrid().loading).toBe(true)
        await advance(0)
        expect(fetchItems).toHaveBeenCalledTimes(1)
        expect(lastGrid().loading).toBe(false)
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['one/a'])
    })

    test('acceptance: three key changes fetch once, 400 ms after the last one', async () => {
        mountPicker()
        await advance(0)
        expect(fetchItems).toHaveBeenCalledTimes(1)

        for (const key of ['t', 'ty', 'typ']) {
            db().keyRef = key
            flushSync()
            await advance(100)
        }
        // 100 ms after the last change, then up to 399 ms in total
        await advance(299)
        expect(fetchItems).toHaveBeenCalledTimes(1)
        await advance(1)
        expect(fetchItems).toHaveBeenCalledTimes(2)
        expect(fetchItems).toHaveBeenLastCalledWith('typ')
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['typ/a'])
    })

    test('a key whose list is cached swaps in without a fetch or a wait', async () => {
        mountPicker()
        await advance(0)
        db().keyRef = 'two'
        flushSync()
        await advance(400)
        expect(fetchItems).toHaveBeenCalledTimes(2)

        db().keyRef = 'one'
        flushSync()
        expect(fetchItems).toHaveBeenCalledTimes(2)
        expect(lastGrid().loading).toBe(false)
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['one/a'])
    })

    test('acceptance: switching from manual back to the list loads at once', async () => {
        const target = mountPicker()
        await advance(0)
        db().openrouterInputMode = 'manual'
        flushSync()
        expect(target.querySelector('input[type="text"]')).not.toBeNull()
        db().keyRef = 'two'
        db().openrouterInputMode = 'list'
        flushSync()
        await advance(0)
        expect(fetchItems).toHaveBeenCalledTimes(2)
        expect(fetchItems).toHaveBeenLastCalledWith('two')
    })

    test('acceptance: an unexpected mode is the list', async () => {
        mountPicker({ openrouterInputMode: 'bogus' })
        await advance(0)
        expect(fetchItems).toHaveBeenCalledTimes(1)
        expect(lastGrid().loading).toBe(false)
    })

    test('the manual mode loads nothing', async () => {
        mountPicker({ openrouterInputMode: 'manual' })
        await advance(1000)
        expect(fetchItems).not.toHaveBeenCalled()
    })
})

describe('an unavailable key', () => {
    test('a list is fetched for the real key at once after an unavailable spell, not debounced', async () => {
        mountPicker()
        await advance(0)
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['one/a'])

        db().keyUnavailable = true
        flushSync()
        db().keyRef = 'two'
        db().keyUnavailable = false
        flushSync()
        await advance(0)
        expect(fetchItems).toHaveBeenLastCalledWith('two')
        expect(lastGrid().loading).toBe(false)
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['two/a'])
    })

    test('reads no cache and starts no request while unavailable, and shows the hint', async () => {
        const target = mountPicker({ keyRef: '' })
        await advance(0)
        expect(fetchItems).toHaveBeenCalledTimes(1)
        vi.mocked(getCachedModelGridItems).mockClear()
        vi.mocked(hasModelGridCache).mockClear()

        db().keyRef = 'two'
        db().keyUnavailable = true
        flushSync()
        await advance(1000)
        expect(getCachedModelGridItems).not.toHaveBeenCalled()
        expect(hasModelGridCache).not.toHaveBeenCalled()
        expect(fetchItems).toHaveBeenCalledTimes(1)
        expect(target.textContent).toContain(language.vaultKeyTemporarilyUnavailableHint)
    })

    test('retries the key once per effect run while unavailable and never otherwise', async () => {
        mountPicker({ keyUnavailable: true })
        await advance(0)
        expect(retryKey).toHaveBeenCalledTimes(1)
        expect(fetchItems).not.toHaveBeenCalled()

        db().openrouterInputMode = 'manual'
        flushSync()
        expect(retryKey).toHaveBeenCalledTimes(1)
        db().openrouterInputMode = 'list'
        flushSync()
        expect(retryKey).toHaveBeenCalledTimes(2)

        db().keyUnavailable = false
        flushSync()
        await advance(0)
        expect(retryKey).toHaveBeenCalledTimes(2)
        expect(fetchItems).toHaveBeenCalledTimes(1)
    })

    test('manual mode keeps working while unavailable', async () => {
        const target = mountPicker({ keyUnavailable: true, openrouterInputMode: 'manual' })
        await advance(0)
        expect(target.querySelector('input[type="text"]')).not.toBeNull()
        expect(retryKey).not.toHaveBeenCalled()
    })
})

describe('a rejected load', () => {
    test('is shown in place of the grid and cleared when the next load starts', async () => {
        fetchItems.mockRejectedValueOnce(new Error('bad key reference'))
        const target = mountPicker()
        await advance(0)
        expect(target.querySelector('span.text-draculared')?.textContent).toBe('bad key reference')

        db().keyRef = 'fixed'
        flushSync()
        expect(target.querySelector('span.text-draculared')).toBeNull()
        await advance(400)
        expect(target.querySelector('span.text-draculared')).toBeNull()
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['fixed/a'])
    })

    test('is cleared when a cached list is swapped in', async () => {
        const target = mountPicker({ keyRef: 'good' })
        await advance(0)
        fetchItems.mockRejectedValueOnce(new Error('bad key reference'))
        db().keyRef = 'bad'
        flushSync()
        await advance(400)
        expect(target.querySelector('span.text-draculared')?.textContent).toBe('bad key reference')

        db().keyRef = 'good'
        flushSync()
        expect(target.querySelector('span.text-draculared')).toBeNull()
        expect(lastGrid().items?.map((entry) => entry.id)).toEqual(['good/a'])
    })
})

describe('selecting', () => {
    test('a grid pick stores the display name and reports the change', async () => {
        const onModelChange = vi.fn()
        h.onModelChange = onModelChange
        mountPicker({ openrouterRequestModelName: '' })
        await advance(0)
        lastGrid().onselect?.('one/a', 'Display A')
        expect(db().openrouterRequestModelName).toBe('Display A')
        expect(onModelChange).toHaveBeenCalledTimes(1)
    })

    test('typing a model clears the stored name and reports the change', async () => {
        const onModelChange = vi.fn()
        h.onModelChange = onModelChange
        const target = mountPicker({ openrouterInputMode: 'manual' })
        const field = target.querySelector<HTMLInputElement>('input[type="text"]')!
        field.value = 'typed/id'
        field.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        expect(db().openrouterRequestModel).toBe('typed/id')
        expect(db().openrouterRequestModelName).toBe('')
        expect(onModelChange).toHaveBeenCalled()
    })

    test('switching the mode keeps the model and the name', async () => {
        mountPicker()
        await advance(0)
        db().openrouterInputMode = 'manual'
        flushSync()
        db().openrouterInputMode = 'list'
        flushSync()
        expect(db().openrouterRequestModel).toBe('m')
        expect(db().openrouterRequestModelName).toBe('M')
    })

    test('the grid shows the stored name as its fallback label', async () => {
        mountPicker()
        await advance(0)
        expect(lastGrid().fallbackLabel).toBe('M')
    })
})
