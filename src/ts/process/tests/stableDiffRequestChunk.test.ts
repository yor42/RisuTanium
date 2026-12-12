/**
 * `stableDiff` when the request chunk cannot load: the step fails with one alert, starts no image, and a Stop that lands
 * while the chunk is loading raises no alert at all.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createChunkLoader, type ChunkLoader } from '../../chunkLoader'

const h = vi.hoisted(() => ({
    loader: null as unknown as ChunkLoader<{ requestChatData: unknown }>,
}))

vi.mock('../../alert', () => ({ alertError: vi.fn() }))
vi.mock('../../globalApi.svelte', () => ({ globalFetch: vi.fn(), fetchNative: vi.fn(), readImage: vi.fn() }))
vi.mock('../../storage/database.svelte', () => ({ getDatabase: vi.fn() }))
vi.mock('../../stores.svelte', () => ({ CharEmotion: { set: vi.fn() } }))
vi.mock('../processzip', () => ({ processZip: vi.fn() }))
vi.mock('../request/request', () => ({ requestChatData: vi.fn() }))
vi.mock('../sendChunk', () => ({
    peekRequestModule: () => h.loader.peek(),
    loadRequestModule: (report?: (error: unknown) => void) => h.loader.load(report),
}))

import { stableDiff } from '../stableDiff'
import { getDatabase, type character } from '../../storage/database.svelte'
import { alertError } from '../../alert'
import { globalFetch } from '../../globalApi.svelte'

const currentChar = { chaId: 'cha', newGenData: { instructions: 'i', prompt: 'p {{slot}}', negative: 'n' } } as unknown as character

function failingLoader() {
    let fail: () => void = () => {}
    const gate = new Promise<void>((_, reject) => { fail = () => reject(new Error('chunk failed')) })
    h.loader = createChunkLoader(() => gate.then(() => ({ requestChatData: vi.fn() })))
    return fail
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getDatabase).mockReturnValue({ sdProvider: 'dalle', openAIKey: 'sk-test', dallEQuality: '' } as unknown as ReturnType<typeof getDatabase>)
})

describe('stableDiff when the request chunk fails to load', () => {
    test('G the step alerts once, returns false and starts no image', async () => {
        const fail = failingLoader()

        const run = stableDiff(currentChar, 'p')
        fail()

        expect(await run).toBe(false)
        expect(alertError).toHaveBeenCalledTimes(1)
        expect(vi.mocked(alertError).mock.calls[0][0]).toEqual(new Error('chunk failed'))
        expect(globalFetch).not.toHaveBeenCalled()
    })

    test('G a Stop during the load raises no alert', async () => {
        const fail = failingLoader()
        const controller = new AbortController()

        const run = stableDiff(currentChar, 'p', undefined, controller.signal)
        controller.abort()
        fail()

        expect(await run).toBe(false)
        expect(alertError).not.toHaveBeenCalled()
        expect(globalFetch).not.toHaveBeenCalled()
    })
})
