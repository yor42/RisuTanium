// @vitest-environment jsdom
/**
 * Loading the parser as a dependency of a dynamic import of `process/modules`. The parser's cache effect runs a
 * microtask after the parser loads; while `process/modules` is still mid-load its own import bindings are
 * uninitialised. That first run must not raise an unhandled error.
 */
import { expect, test, vi } from 'vitest'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0, saveAsset: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertMd: vi.fn() }))
vi.mock('src/ts/characters', () => ({ updateLorebooks: (book: unknown) => book }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: { characters: [{ type: 'character', chaId: 'A' }] } as unknown })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        ReloadGUIPointer: writable(0),
        selectedCharID: writable(0),
    }
})
vi.mock('src/ts/process/moduleRefList', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/moduleRefList')>()
    await new Promise((resolve) => setTimeout(resolve, 30))
    return real
})

test('a dynamic import of the modules module raises no unhandled error from the parser cache effect', async () => {
    const captured: unknown[] = []
    const onError = (error: unknown) => { captured.push(error) }
    process.on('uncaughtException', onError)
    process.on('unhandledRejection', onError)
    try {
        try {
            await import('src/ts/process/modules')
        } catch (error) {
            captured.push(error)
        }
        // Ordering barrier: unhandled-rejection reporting runs once the microtask queue has drained.
        await new Promise((resolve) => setImmediate(resolve))
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(captured.map((error) => String(error))).toEqual([])
    } finally {
        process.off('uncaughtException', onError)
        process.off('unhandledRejection', onError)
    }
})
