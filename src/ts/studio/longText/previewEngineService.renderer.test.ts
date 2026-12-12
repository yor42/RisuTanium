/**
 * The preview engine renders through the parser's synchronous markdown path, so the real loader hands the engine out only
 * once the renderer chunk is loaded too. The engine module is a stub here; the loader is the real one.
 *
 * Labels: G = guard (passes only with the wait; mutant M11 is the evidence).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../alert', () => ({ alertConfirm: vi.fn(async () => false) }))
vi.mock('./previewEngine', () => ({ marker: 'engine' }))

import { loadPreviewEngine, setPreviewEngineForTests } from './previewEngineService'
import { RendererUnavailableError, setRendererLoaderForTests, type RendererModule } from '../../parser/rendererChunk.svelte'

const fakeRenderer = {} as unknown as RendererModule
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  setPreviewEngineForTests(null)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  setRendererLoaderForTests(null)
  setPreviewEngineForTests(null)
  vi.restoreAllMocks()
})

describe('the real preview engine loader', () => {
  it('G T8c: the engine is not handed out before the renderer chunk is loaded', async () => {
    let release!: () => void
    const opened = new Promise<void>((resolve) => { release = resolve })
    setRendererLoaderForTests(async () => {
      await opened
      return fakeRenderer
    })
    let engine: unknown = null
    const pending = loadPreviewEngine().then((value) => { engine = value })
    await flush()
    expect(engine).toBeNull()
    release()
    await pending
    expect(engine).toEqual({ marker: 'engine' })
  })

  it('G T8d: a renderer load failure rejects the request', async () => {
    setRendererLoaderForTests(async (): Promise<RendererModule> => { throw new Error('chunk 404') })
    await expect(loadPreviewEngine()).rejects.toBeInstanceOf(RendererUnavailableError)
  })
})