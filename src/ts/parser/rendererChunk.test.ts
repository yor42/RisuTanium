/**
 * The renderer chunk state: one shared import, a sticky failure reported once, and a retry that reloads the page only
 * when the person confirms.
 *
 * Labels: G = guard for a new contract (no base seam to fail on; the mutants are the evidence).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  confirm: vi.fn(async (_msg: string) => false),
}))

vi.mock('../alert', () => ({
  alertConfirm: h.confirm,
}))

import {
  RendererUnavailableError,
  ensureRenderer,
  isRendererUnavailable,
  loadedRenderer,
  rendererFailure,
  rendererVersion,
  setRendererLoaderForTests,
  setRendererReloadForTests,
  type RendererModule,
} from './rendererChunk.svelte'

const fakeModule = { tag: 'fake' } as unknown as RendererModule
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const reload = vi.fn()

beforeEach(() => {
  h.confirm.mockReset()
  h.confirm.mockResolvedValue(false)
  reload.mockReset()
  setRendererReloadForTests(reload)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  setRendererLoaderForTests(null)
  setRendererReloadForTests(null)
  vi.restoreAllMocks()
})

describe('ensureRenderer', () => {
  it('G T2a: concurrent calls share one import and the version moves once', async () => {
    const loader = vi.fn(async () => fakeModule)
    setRendererLoaderForTests(loader)
    const before = rendererVersion()
    const results = await Promise.all([ensureRenderer(), ensureRenderer(), ensureRenderer()])
    expect(loader).toHaveBeenCalledTimes(1)
    expect(results).toEqual([fakeModule, fakeModule, fakeModule])
    expect(loadedRenderer()).toBe(fakeModule)
    expect(rendererVersion()).toBe(before + 1)
    await ensureRenderer()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('G T2b: a failure rejects every waiter, reports once, and stays sticky without a new import', async () => {
    const loader = vi.fn(async (): Promise<RendererModule> => { throw new Error('chunk 404') })
    setRendererLoaderForTests(loader)
    const outcomes = await Promise.allSettled([ensureRenderer(), ensureRenderer()])
    for (const outcome of outcomes) {
      expect(outcome.status).toBe('rejected')
      expect(isRendererUnavailable((outcome as PromiseRejectedResult).reason)).toBe(true)
    }
    await flush()
    expect(h.confirm).toHaveBeenCalledTimes(1)
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
    await flush()
    expect(loader).toHaveBeenCalledTimes(1)
    expect(h.confirm).toHaveBeenCalledTimes(1)
    expect(rendererFailure()).toBeInstanceOf(RendererUnavailableError)
    expect(loadedRenderer()).toBeNull()
  })

  it('G T2c: a confirmed retry reloads the page', async () => {
    h.confirm.mockResolvedValue(true)
    setRendererLoaderForTests(async (): Promise<RendererModule> => { throw new Error('chunk 404') })
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
    await flush()
    expect(h.confirm).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('G T2d: a cancelled retry does not reload and the failure stays', async () => {
    h.confirm.mockResolvedValue(false)
    setRendererLoaderForTests(async (): Promise<RendererModule> => { throw new Error('chunk 404') })
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
    await flush()
    expect(h.confirm).toHaveBeenCalledTimes(1)
    expect(reload).not.toHaveBeenCalled()
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
  })

  it('G T2e: a loader that throws synchronously is the same failure', async () => {
    setRendererLoaderForTests(() => { throw new Error('sync') })
    await expect(ensureRenderer()).rejects.toBeInstanceOf(RendererUnavailableError)
  })
})