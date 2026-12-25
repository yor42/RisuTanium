// @vitest-environment happy-dom

/**
 * `PlaygroundEmbedding.svelte` (the Playground's embedding tool): the custom URL is the page's
 * own copy, seeded from the memory settings and never written back; a blank URL stops the run;
 * the OpenAI key field starts empty and masked (#892), a typed key applies to the run only and a
 * blank field runs with the saved key; a failing
 * embed clears the spinner and is shown as an error. The custom key and request model are the
 * page's own too; `PlaygroundEmbedding.request.svelte.test.ts` checks what the request carries.
 *
 * Mounts the REAL `PlaygroundEmbedding.svelte` over a real `$state` database. `HypaProcesser`
 * is a recording stub. Titles beginning "guard:" pin behaviour that must be preserved;
 * "regression reproducer:" titles fail against a page that binds the memory settings
 * directly or lets an embed failure escape.
 */
import { flushSync, mount, unmount } from 'svelte'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const hypa = vi.hoisted(() => ({
    created: [] as Array<{ model: string, url: string | undefined, oaikey: string | undefined }>,
    addText: vi.fn(async (_texts: string[]) => {}),
    search: vi.fn(async (_query: string): Promise<[string, number][]> => []),
    alertError: vi.fn(),
}))

vi.mock(import('src/ts/process/memory/hypamemory'), () => ({
    HypaProcesser: class {
        vectors = []
        oaikey: string | undefined
        constructor(model: string, url?: string) {
            const record = { model, url, oaikey: undefined as string | undefined }
            hypa.created.push(record)
            Object.defineProperty(this, 'oaikey', {
                get: () => record.oaikey,
                set: (value: string) => { record.oaikey = value },
            })
        }
        addText(texts: string[]) { return hypa.addText(texts) }
        similaritySearchScored(query: string) { return hypa.search(query) }
    },
}) as unknown as typeof import('src/ts/process/memory/hypamemory'))

vi.mock(import('src/ts/alert'), () => ({
    alertError: hypa.alertError,
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

//#endregion

import { language } from 'src/lang'
import { DBState } from 'src/ts/stores.svelte'
import { serviceKeyForUi } from 'src/ts/connections/serviceKeys'
import PlaygroundEmbedding from './PlaygroundEmbedding.svelte'

//#region helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function settle(): Promise<void> {
    await sleep(20)
    flushSync()
}

interface Mounted { target: HTMLElement, app: Record<string, unknown> }
let mounted: Mounted[] = []

function installDb(): void {
    DBState.db = {
        connections: [
            { id: 'conn-1', name: 'Memory (OpenAI)', provider: 'memory_openai', key: 'sk-live' },
            { id: 'conn-2', name: 'Custom embedding', provider: 'embedding_custom', key: 'live-key' },
        ],
        supaMemoryKey: '',
        hypaCustomSettings: { url: 'http://live.example/v1', key: '', model: 'live-model' },
    } as unknown as Database
}

function mountPage(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(PlaygroundEmbedding, { target, props: {} }) as unknown as Record<string, unknown>
    mounted.push({ target, app })
    flushSync()
    return target
}

async function chooseModel(target: HTMLElement, model: string): Promise<void> {
    const select = target.querySelector('select') as HTMLSelectElement
    const option = Array.from(select.options).find((o) => o.value === model)
    if (!option) throw new Error('model not offered: ' + model)
    option.selected = true
    // happy-dom does not match `:checked` on an option, which Svelte's select binding
    // queries to read the choice; answer that one query from the selected index.
    const query = select.querySelector.bind(select)
    select.querySelector = ((selector: string) =>
        selector === ':checked' ? select.options[select.selectedIndex] : query(selector)) as typeof select.querySelector
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
}

/** The text input that follows the label whose text is exactly `label`. */
function field(target: HTMLElement, label: string): HTMLInputElement {
    const span = Array.from(target.querySelectorAll('span')).find((s) => s.textContent?.trim() === label)
    if (!span) throw new Error('label not shown: ' + label)
    return span.nextElementSibling as HTMLInputElement
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
}

const runButton = (target: HTMLElement) => {
    const buttons = Array.from(target.querySelectorAll('button'))
    return buttons[buttons.length - 1] as HTMLButtonElement
}

async function run(target: HTMLElement): Promise<void> {
    runButton(target).click()
    await settle()
}

beforeEach(() => {
    installDb()
    hypa.created.length = 0
    hypa.addText.mockReset().mockResolvedValue(undefined)
    hypa.search.mockReset().mockResolvedValue([])
    hypa.alertError.mockReset()
})

afterEach(async () => {
    for (const m of mounted) {
        await unmount(m.app as never)
        m.target.remove()
    }
    mounted = []
})

//#endregion

describe('the embedding page: the OpenAI key and custom URL copies', () => {
    test('guard: the fields start with the memory settings values', async () => {
        const target = mountPage()
        await chooseModel(target, 'openai3small')
        expect(field(target, 'OpenAI API Key').value).toBe('')
        expect(field(target, 'OpenAI API Key').type).toBe('password')
        expect(target.innerHTML).not.toContain('sk-live')
        await chooseModel(target, 'custom')
        expect(field(target, 'URL').value).toBe('http://live.example/v1')
    })

    test('regression reproducer: editing the key and URL leaves the memory settings unchanged', async () => {
        const target = mountPage()
        await chooseModel(target, 'openai3small')
        await type(field(target, 'OpenAI API Key'), 'sk-local')
        await chooseModel(target, 'custom')
        await type(field(target, 'URL'), 'http://local.example')
        expect(serviceKeyForUi('supaMemoryKey', DBState.db)).toBe('sk-live')
        expect(DBState.db.hypaCustomSettings.url).toBe('http://live.example/v1')
    })

    test('regression reproducer: Run uses the edited URL for a custom model', async () => {
        const target = mountPage()
        await chooseModel(target, 'custom')
        await type(field(target, 'URL'), 'http://local.example')
        await run(target)
        expect(hypa.created).toEqual([{ model: 'custom', url: 'http://local.example', oaikey: 'sk-live' }])
    })

    test('regression reproducer: Run uses the edited key for an OpenAI model', async () => {
        const target = mountPage()
        await chooseModel(target, 'openai3small')
        await type(field(target, 'OpenAI API Key'), 'sk-local')
        await run(target)
        expect(hypa.created.length).toBe(1)
        expect(hypa.created[0].oaikey).toBe('sk-local')
    })

    test('regression reproducer: a blank or whitespace-only URL stops a custom run with an error', async () => {
        const target = mountPage()
        await chooseModel(target, 'custom')
        for (const blank of ['', '   ']) {
            await type(field(target, 'URL'), blank)
            await run(target)
        }
        expect(hypa.created).toEqual([])
        expect(hypa.addText).not.toHaveBeenCalled()
        expect(hypa.alertError).toHaveBeenCalledTimes(2)
    })

    test('a blank or whitespace-only key runs with the saved key', async () => {
        const target = mountPage()
        await chooseModel(target, 'ada')
        for (const blank of ['', '   ']) {
            await type(field(target, 'OpenAI API Key'), blank)
            await run(target)
        }
        expect(hypa.created.map((c) => c.oaikey)).toEqual(['sk-live', 'sk-live'])
        expect(hypa.alertError).not.toHaveBeenCalled()
    })

    test('guard: a local model runs without a key or URL', async () => {
        DBState.db.connections = []
        DBState.db.hypaCustomSettings.url = ''
        const target = mountPage()
        await run(target)
        expect(hypa.created.length).toBe(1)
        expect(hypa.alertError).not.toHaveBeenCalled()
    })
})

describe('the embedding page: its own custom key and request model', () => {
    test('regression reproducer: editing them leaves the whole database unchanged', async () => {
        const before = JSON.stringify(DBState.db)
        const target = mountPage()
        await chooseModel(target, 'custom')
        await type(field(target, 'Key/Password'), 'new-key')
        await type(field(target, 'Request model'), 'new-model')
        await run(target)
        expect(hypa.created.length).toBe(1)
        expect(JSON.stringify(DBState.db)).toBe(before)
    })

    test('the request model starts filled in; the saved key is masked and never in the page', async () => {
        const target = mountPage()
        await chooseModel(target, 'custom')
        expect(field(target, 'Request model').value).toBe('live-model')
        expect(field(target, 'Key/Password').value).toBe('')
        expect(field(target, 'Key/Password').type).toBe('password')
        expect(target.innerHTML).not.toContain('live-key')
    })

    test('a page opened again starts from the memory settings, not from the last trial', async () => {
        const first = mountPage()
        await chooseModel(first, 'custom')
        await type(field(first, 'Key/Password'), 'new-key')
        await type(field(first, 'Request model'), 'new-model')
        await unmount(mounted.pop()!.app as never)
        first.remove()
        const second = mountPage()
        await chooseModel(second, 'custom')
        expect(field(second, 'Request model').value).toBe('live-model')
        expect(field(second, 'Key/Password').value).toBe('')
    })
})

describe('the embedding page: the connection row', () => {
    test('E-PLAY: the custom key field is followed by the row of its slot; a local model shows none', async () => {
        const target = mountPage()
        expect(target.querySelector('[data-part="settings-service-connection"]')).toBeNull()
        await chooseModel(target, 'custom')
        const row = target.querySelector('[data-part="settings-service-connection"]')
        expect(row?.getAttribute('data-slot')).toBe('hypaCustomSettings.key')
        expect(row?.textContent).toContain(language.connectionsServiceUses.replace('{name}', 'Custom embedding'))
    })

    test('the row is hidden while a typed key replaces the saved one', async () => {
        const target = mountPage()
        await chooseModel(target, 'custom')
        await type(field(target, 'Key/Password'), 'new-key')
        expect(target.querySelector('[data-part="settings-service-connection"]')).toBeNull()
        await type(field(target, 'Key/Password'), '  ')
        expect(target.querySelector('[data-part="settings-service-connection"]')).not.toBeNull()
    })
})

describe('the embedding page: a failing run', () => {
    test('regression reproducer: a failing embed clears the spinner and shows the error', async () => {
        hypa.addText.mockRejectedValueOnce(new Error('embed failed'))
        const target = mountPage()
        await run(target)
        expect(target.querySelector('.loadmove')).toBeNull()
        expect(hypa.alertError).toHaveBeenCalledTimes(1)
        expect((hypa.alertError.mock.calls[0][0] as Error).message).toBe('embed failed')
    })

    test('regression reproducer: a thrown string is shown as an error too', async () => {
        hypa.search.mockRejectedValueOnce('plain failure')
        const target = mountPage()
        await run(target)
        expect(target.querySelector('.loadmove')).toBeNull()
        expect(hypa.alertError).toHaveBeenCalledWith('plain failure')
    })

    test('regression reproducer: after a failure the next run starts', async () => {
        hypa.addText.mockRejectedValueOnce(new Error('embed failed'))
        const target = mountPage()
        await run(target)
        await run(target)
        expect(hypa.created.length).toBe(2)
    })
})

describe('the embedding page: the default model', () => {
    // regression reproducer: T11
    test('regression reproducer: the multilingual E5 option is offered and selected first', async () => {
        const target = mountPage()
        const select = target.querySelector('select') as HTMLSelectElement
        expect(Array.from(select.options).map((o) => o.value)).toContain('multiE5Small')
        expect(select.value).toBe('multiE5Small')
        await run(target)
        expect(hypa.created).toEqual([{ model: 'multiE5Small', url: 'http://live.example/v1', oaikey: 'sk-live' }])
    })

    test('regression reproducer: a database holding MiniLM starts on MiniLM', async () => {
        DBState.db.hypaModel = 'MiniLM'
        const target = mountPage()
        const select = target.querySelector('select') as HTMLSelectElement
        expect(select.value).toBe('MiniLM')
        await run(target)
        expect(hypa.created.map((c) => c.model)).toEqual(['MiniLM'])
    })

    test('guard: an unset or empty hypaModel starts on the default', async () => {
        for (const unset of [undefined, '']) {
            DBState.db.hypaModel = unset as unknown as Database['hypaModel']
            const target = mountPage()
            expect((target.querySelector('select') as HTMLSelectElement).value).toBe('multiE5Small')
        }
    })
})
