// @vitest-environment jsdom

/**
 * `ModelGridPicker.svelte` with a wrapped OpenRouter key over the REAL picker, model sources, key helpers,
 * key store and list cache. Only the vault, the OpenRouter request (which awaits the real `currentKey`, as the
 * provider does) and `ModelGrid` are replaced. While the saved key is wrapped and not decrypted yet the picker
 * loads no list, stores none under any id, shows the hint and retries the key; once the key is readable its list
 * loads at once. A list fetched with the real key is never served as the no-key list. The vault is a fake and every
 * key is synthetic; a mocked vault says nothing about native behaviour.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { Database } from 'src/ts/storage/database.svelte'
import type { Connection } from 'src/ts/connections/connections'
import type { ModelGridItem } from 'src/ts/model/modelGrid'
import {
    installVaultHost, resetVaultStoreForTest, unwrapAllForBoot, type VaultHost,
} from 'src/ts/connections/keyVaultStore.svelte'

type GridProps = { items?: ModelGridItem[], loading?: boolean }
type UnwrapResult = { ok: true, value: string } | { ok: false, code: string }

const h = vi.hoisted(() => ({
    grids: [] as GridProps[],
    unwrap: undefined as undefined | ((envelope: string) => Promise<UnwrapResult>),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/android/keyVault', () => ({
    unwrapKey: vi.fn((envelope: string) => h.unwrap!(envelope)),
    wrapKey: vi.fn(() => new Promise(() => {})),
    watchdogFired: () => false,
}))

// Only `currentKey`'s own imports are cut: the secret-reference resolver and the database accessor are not used by it
vi.mock('src/ts/secretRef', () => ({ resolveSecretForProxy: async (value: string) => value }))
vi.mock('src/ts/storage/database.svelte', () => ({
    getDatabase: () => {
        throw new Error('every caller passes the database explicitly')
    },
}))

vi.mock('src/ts/model/openrouter', async () => {
    const { currentKey } = await import('src/ts/process/request/secretKey')
    const { DBState } = await import('src/ts/stores.svelte')
    return {
        getOpenRouterModels: vi.fn(async () => {
            const key = await currentKey('openrouterKey', DBState.db)
            return [{ id: key === '' ? 'or/public' : 'or/personal' }]
        }),
        toModelGridItem: (m: { id: string }) => ({ id: m.id, displayName: m.id }),
    }
})
vi.mock('src/ts/model/nanogpt', () => ({
    getNanoGPTModels: vi.fn(async () => []),
    getNanoGPTSubscriptionModels: vi.fn(async () => []),
    toModelGridItem: (m: { id: string }) => ({ id: m.id }),
}))
vi.mock('src/ts/model/ollama', () => ({ getOllamaModels: vi.fn(async () => []) }))

vi.mock('src/lib/UI/ModelGrid.svelte', () => ({
    default: (_anchor: unknown, props: GridProps) => {
        h.grids.push(props)
    },
}))

import { DBState } from 'src/ts/stores.svelte'
import { unwrapKey } from 'src/ts/android/keyVault'
import { getOpenRouterModels } from 'src/ts/model/openrouter'
import ModelGridPicker from './ModelGridPicker.svelte'

const HINT = language.vaultKeyTemporarilyUnavailableHint
const ENVELOPE = 'SYNTH-ENVELOPE'

let mounted: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []
let release: (value: string) => void = () => {}

function wrappedConnection(): Connection {
    return { id: 'conn-1', name: 'o', provider: 'openrouter', key: '', keyWrapped: ENVELOPE }
}

function setup(platform: VaultHost['platform'], connections: Connection[]): Connection[] {
    const conns: Connection[] = $state(connections)
    installVaultHost({
        platform,
        findConnection: (id) => conns.find((conn) => conn.id === id),
        listConnections: () => conns,
        requestSaveNow: () => {},
        markBootWrite: () => {},
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => {}, wrapped: () => {}, reentry: () => {} },
        messages: { keyUnavailable: () => 'unavailable' },
    })
    DBState.db = {
        connections: conns,
        openrouterRequestModel: 'm',
        openrouterRequestModelName: 'M',
        openrouterInputMode: 'list',
    } as unknown as Database
    return conns
}

function holdUnwraps(): void {
    h.unwrap = () => new Promise<UnwrapResult>((resolve) => {
        release = (value) => resolve({ ok: true, value })
    })
}

function failUnwraps(code: string): void {
    h.unwrap = async () => ({ ok: false, code })
}

function mountPicker(): HTMLElement {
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

function gridIds(): string[] | undefined {
    return lastGrid()?.items?.map((entry) => entry.id)
}

beforeEach(() => {
    vi.useFakeTimers()
    resetVaultStoreForTest()
    h.grids = []
    release = () => {}
    vi.mocked(unwrapKey).mockClear()
    vi.mocked(getOpenRouterModels).mockClear()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
    // The list cache is module state: let every entry's TTL end so no list leaks into the next test
    await vi.advanceTimersByTimeAsync(11 * 60 * 1000)
    resetVaultStoreForTest()
    vi.useRealTimers()
})

describe('a wrapped key that is not decrypted yet', () => {
    test('loads no list and shows the hint, then loads the real key list once it is readable', async () => {
        holdUnwraps()
        setup('vault', [wrappedConnection()])
        const target = mountPicker()
        await advance(1000)
        expect(getOpenRouterModels).not.toHaveBeenCalled()
        expect(target.textContent).toContain(HINT)

        release('SYNTH-OR-1')
        await advance(0)
        expect(getOpenRouterModels).toHaveBeenCalledTimes(1)
        expect(gridIds()).toEqual(['or/personal'])
        expect(lastGrid().loading).toBe(false)
        expect(target.textContent).not.toContain(HINT)
    })

    test('a list fetched for the real key is never served as the no-key list', async () => {
        holdUnwraps()
        const conns = setup('vault', [wrappedConnection()])
        mountPicker()
        await advance(0)
        release('SYNTH-OR-1')
        await advance(1000)
        expect(gridIds()).toEqual(['or/personal'])

        // The user removes the key: the no-key id must fetch its own list
        conns[0].key = ''
        delete conns[0].keyWrapped
        flushSync()
        await advance(1000)
        expect(gridIds()).toEqual(['or/public'])
    })
})

describe('keys that need no wait', () => {
    test('an off-vault plain key loads at once with no hint and no unwrap', async () => {
        failUnwraps('unavailable')
        setup('none', [{ id: 'conn-1', name: 'o', provider: 'openrouter', key: 'SYNTH-PLAIN' }])
        const target = mountPicker()
        await advance(0)
        expect(gridIds()).toEqual(['or/personal'])
        expect(target.textContent).not.toContain(HINT)
        expect(unwrapKey).not.toHaveBeenCalled()
    })

    test('a key that needs re-entry loads the no-key list at once with no hint and no further unwrap', async () => {
        failUnwraps('unreadable')
        setup('vault', [wrappedConnection()])
        await unwrapAllForBoot()
        expect(unwrapKey).toHaveBeenCalledTimes(1)
        const target = mountPicker()
        await advance(0)
        expect(gridIds()).toEqual(['or/public'])
        expect(target.textContent).not.toContain(HINT)
        expect(unwrapKey).toHaveBeenCalledTimes(1)
    })

    test('a vault host with no OpenRouter connection loads the no-key list at once with no hint', async () => {
        failUnwraps('unavailable')
        setup('vault', [])
        const target = mountPicker()
        await advance(0)
        expect(gridIds()).toEqual(['or/public'])
        expect(target.textContent).not.toContain(HINT)
        expect(unwrapKey).not.toHaveBeenCalled()
    })
})

describe('retrying the key', () => {
    test('after a transient boot failure, opening the picker retries and the list loads when it succeeds', async () => {
        failUnwraps('timeout')
        setup('vault', [wrappedConnection()])
        await unwrapAllForBoot()
        expect(unwrapKey).toHaveBeenCalledTimes(1)

        holdUnwraps()
        const target = mountPicker()
        await advance(0)
        expect(target.textContent).toContain(HINT)
        expect(unwrapKey).toHaveBeenCalledTimes(2)

        release('SYNTH-OR-9')
        await advance(0)
        expect(gridIds()).toEqual(['or/personal'])
        expect(unwrapKey).toHaveBeenCalledTimes(2)
        expect(target.textContent).not.toContain(HINT)
    })

    test('a retry that keeps failing transiently keeps the hint, makes a bounded number of unwraps and shows no error', async () => {
        failUnwraps('unavailable')
        setup('vault', [wrappedConnection()])
        await unwrapAllForBoot()
        const target = mountPicker()
        await advance(5000)
        expect(target.textContent).toContain(HINT)
        // The boot attempt plus the retry's two attempts
        expect(unwrapKey).toHaveBeenCalledTimes(3)
        expect(getOpenRouterModels).not.toHaveBeenCalled()
        expect(target.querySelector('span.text-draculared')).toBeNull()
    })
})
