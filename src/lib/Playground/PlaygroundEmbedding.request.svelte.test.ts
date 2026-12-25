// @vitest-environment happy-dom

/**
 * What a Playground embedding run sends, and what it leaves alone: a custom-service run uses the page's own URL, key and
 * request model, keeps them until it ends, writes nothing to the database and does not touch the saved vector cache that
 * long-term memory reads. Mounts the REAL page over the REAL `HypaProcesser`; the transport (`globalFetch`), the vector
 * cache, the alert and the local embedding runtime are mocked. Keys and hosts are synthetic.
 * "guard:" tests pin the memory settings path and pass before and after the page got its own values.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

interface Sent { url: string, auth: string | undefined, body: { input: string | string[], model?: string } }

const h = vi.hoisted(() => ({
    sent: [] as Sent[],
    hold: null as Promise<void> | null,
    cache: new Map<string, unknown>(),
    reads: [] as string[],
    alertError: vi.fn(),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    globalFetch: vi.fn(async (url: string, arg: { headers: Record<string, string>, body: Sent['body'] }) => {
        h.sent.push({ url, auth: arg.headers.Authorization, body: arg.body })
        await h.hold
        const inputs = Array.isArray(arg.body.input) ? arg.body.input : [arg.body.input]
        return { ok: true, data: { data: inputs.map(() => ({ embedding: [1, 0] })) } }
    }),
}))
vi.mock('src/ts/process/memory/hypaVectorCache', () => ({
    openHypaVectorCache: () => ({
        getItem: async (key: string) => { h.reads.push(key); return h.cache.get(key) ?? null },
        setItem: async (key: string, value: unknown) => { h.cache.set(key, value); return value },
    }),
}))
vi.mock('src/ts/process/transformers', () => ({ runEmbedding: vi.fn(async () => []) }))
vi.mock('src/ts/platform', () => ({ isMobile: false, isTauri: false, isNodeServer: false }))
vi.mock('src/ts/util', () => ({ appendLastPath: (url: string, path: string) => url.replace(/\/$/, '') + '/' + path }))
vi.mock('src/ts/alert', () => ({ alertError: h.alertError }))
vi.mock('src/ts/stores.svelte', () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state }
})
vi.mock('src/ts/storage/database.svelte', async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    return { getDatabase: () => DBState.db }
})

import { DBState } from 'src/ts/stores.svelte'
import { HypaProcesser } from 'src/ts/process/memory/hypamemory'
import PlaygroundEmbedding from './PlaygroundEmbedding.svelte'

let open: Array<{ target: HTMLElement, app: Record<string, unknown> }> = []

async function settle(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    flushSync()
}

function mountPage(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    open.push({ target, app: mount(PlaygroundEmbedding, { target, props: {} }) as unknown as Record<string, unknown> })
    flushSync()
    return target
}

function closePage(): void {
    const page = open.pop()!
    void unmount(page.app as never)
    page.target.remove()
}

/** The input that `label` names. */
function field(target: HTMLElement, label: string): HTMLInputElement {
    const span = [...target.querySelectorAll('span')].find((s) => s.textContent?.trim() === label)
    const input = span && target.querySelector<HTMLInputElement>(`input[aria-labelledby="${span.id}"]`)
    if (!input) throw new Error('field not shown: ' + label)
    return input
}

function type(target: HTMLElement, label: string, value: string): void {
    const input = field(target, label)
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

const button = (target: HTMLElement, text: string) =>
    [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!

/** A page with one data text and a query, ready to run. */
function readyPage(): HTMLElement {
    const target = mountPage()
    button(target, '+').click()
    flushSync()
    type(target, 'Data', 'a data text')
    type(target, 'Query', 'a query')
    return target
}

beforeEach(() => {
    DBState.db = {
        hypaModel: 'custom',
        connections: [{ id: 'conn-1', name: 'Custom embedding', provider: 'embedding_custom', key: 'SYN-memory-key' }],
        supaMemoryKey: '',
        hypaCustomSettings: { url: 'http://memory.invalid/v1', key: '', model: 'memory-model' },
    } as unknown as Database
    h.sent = []
    h.hold = null
    h.cache.clear()
    h.reads = []
    h.alertError.mockReset()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
    while (open.length > 0) closePage()
    vi.restoreAllMocks()
})

describe('a custom run of the embedding page', () => {
    test('regression reproducer: every request carries the page values and the database stays byte for byte the same', async () => {
        const before = JSON.stringify(DBState.db)
        const target = readyPage()
        type(target, 'URL', 'http://trial.invalid/v1')
        type(target, 'Key/Password', ' SYN-trial-key ')
        type(target, 'Request model', ' trial-model ')
        button(target, 'RUN').click()
        await settle()
        expect(h.alertError).not.toHaveBeenCalled()
        expect(h.sent).toEqual([
            { url: 'http://trial.invalid/v1/embeddings', auth: 'Bearer SYN-trial-key', body: { input: ['a data text'], model: 'trial-model' } },
            { url: 'http://trial.invalid/v1/embeddings', auth: 'Bearer SYN-trial-key', body: { input: 'a query', model: 'trial-model' } },
        ])
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('guard: an untouched page runs with the memory settings', async () => {
        button(readyPage(), 'RUN').click()
        await settle()
        expect(h.sent.map((s) => [s.url, s.auth, s.body.model])).toEqual([
            ['http://memory.invalid/v1/embeddings', 'Bearer SYN-memory-key', 'memory-model'],
            ['http://memory.invalid/v1/embeddings', 'Bearer SYN-memory-key', 'memory-model'],
        ])
    })

    test('a cleared request model sends no model name, not the one of the memory settings', async () => {
        const target = readyPage()
        type(target, 'Request model', '')
        button(target, 'RUN').click()
        await settle()
        expect(h.sent.map((s) => 'model' in s.body)).toEqual([false, false])
    })

    test('a run neither reads nor writes the saved vectors of long-term memory', async () => {
        const target = readyPage()
        type(target, 'URL', 'http://trial.invalid/v1')
        button(target, 'RUN').click()
        await settle()
        expect(h.sent).toHaveLength(2)
        expect(h.reads).toEqual([])
        expect(h.cache.size).toBe(0)
    })

    test('a run in progress keeps its values when the page is edited and closed', async () => {
        const before = JSON.stringify(DBState.db)
        let release = () => {}
        h.hold = new Promise<void>((resolve) => { release = resolve })
        const target = readyPage()
        type(target, 'Key/Password', 'SYN-trial-key')
        type(target, 'Request model', 'trial-model')
        button(target, 'RUN').click()
        await settle()
        expect(h.sent).toHaveLength(1)
        type(target, 'Key/Password', 'SYN-other-key')
        type(target, 'Request model', 'other-model')
        closePage()
        release()
        await settle()
        expect(h.sent.map((s) => [s.auth, s.body.model])).toEqual([
            ['Bearer SYN-trial-key', 'trial-model'],
            ['Bearer SYN-trial-key', 'trial-model'],
        ])
        expect(h.alertError).not.toHaveBeenCalled()
        expect(JSON.stringify(DBState.db)).toBe(before)
    })
})

describe('long-term memory beside the page', () => {
    test('guard: a processor without page values uses the memory settings and the saved vectors', async () => {
        await new HypaProcesser().addText(['a data text'])
        await new HypaProcesser().addText(['a data text'])
        expect(h.sent).toEqual([
            { url: 'http://memory.invalid/v1/embeddings', auth: 'Bearer SYN-memory-key', body: { input: ['a data text'], model: 'memory-model' } },
        ])
        expect([...h.cache.keys()]).toHaveLength(1)
        expect([...h.cache.keys()][0]).toMatch(/^a data text\|custom-memory-model/)
    })
})
