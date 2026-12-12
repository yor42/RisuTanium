// @vitest-environment jsdom
/**
 * The CBS docs page can open before any chat has rendered, so the renderer chunk may still be loading: no description
 * shows as raw markdown, and each renders once the chunk is there. Real component, real parser, real renderer module.
 *
 * Labels: G = guard (the wait is a new contract; mutants are the evidence).
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { setRendererLoaderForTests, type RendererModule } from 'src/ts/parser/rendererChunk.svelte'

//#region module mocks

vi.mock('src/ts/cbs', () => ({
    defaultCBSRegisterArg: {},
    registerCBS: (arg: { registerFunction: (doc: { name: string, description: string, alias: string[], internalOnly?: boolean }) => void }) => {
        arg.registerFunction({ name: 'docname', description: '**docbold** <img src=x onerror=alert(1)>', alias: [] })
    },
}))

vi.mock('src/ts/storage/database.svelte', () => ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => ({}),
    getDatabase: () => ({}),
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async () => '',
    readImage: vi.fn(),
}))

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { characters: [], globalChatVariables: {}, templateDefaultVariables: '' } },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
}))

//#endregion

import PlaygroundDocs from './PlaygroundDocs.svelte'

const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    setRendererLoaderForTests(null)
})

const settle = async () => {
    flushSync()
    await tick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    flushSync()
}

describe('PlaygroundDocs while the renderer chunk loads', () => {
    test('G T10: no raw markdown before the load, rendered and sanitized descriptions after it', async () => {
        let release!: () => void
        const opened = new Promise<void>((resolve) => { release = resolve })
        setRendererLoaderForTests(async (): Promise<RendererModule> => {
            await opened
            return await import('src/ts/parser/parserRender')
        })
        const target = document.createElement('div')
        document.body.appendChild(target)
        const instance = mount(PlaygroundDocs, { target }) as Record<string, unknown>
        mounted.push({ target, instance })
        await settle()
        expect(target.innerHTML).not.toContain('**')
        expect(target.innerHTML).not.toContain('docbold')

        release()
        await vi.waitFor(async () => {
            await settle()
            expect(target.querySelector('strong')?.textContent).toBe('docbold')
        })
        expect(target.innerHTML).not.toContain('onerror')
        expect(target.innerHTML).not.toContain('**')
    })
})