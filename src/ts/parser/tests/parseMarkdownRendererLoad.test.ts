// @vitest-environment jsdom
/**
 * ParseMarkdown against a renderer chunk that is still loading, with the real parser, the real renderer module and the
 * real DOMPurify. The loader is held, so every step happens at a known point of the load.
 *
 * Labels: G = guard for the load contract (passes only with the contract), C = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { character } from '../../storage/database.svelte'
import { ParseMarkdown } from '../parser.svelte'
import { ensureRenderer, setRendererLoaderForTests, type RendererModule } from '../rendererChunk.svelte'

//#region module mocks

const h = vi.hoisted(() => ({
  passes: [] as string[],
}))

vi.mock(import('../rendererChunk.svelte'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../rendererChunk.svelte')>()
  return { ...actual, ensureRenderer: vi.fn(actual.ensureRenderer) }
})

vi.mock(import('../../storage/database.svelte'), () =>
  ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => ({}),
    getDatabase: () => ({}),
  } as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../process/modules'), async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../process/modules')>()),
  getModuleAssets: () => [],
  getModuleLorebooks: () => [],
  getModules: () => [],
}))

vi.mock(import('../../process/scripts'), () => ({
  processScriptFull: vi.fn(async (_char: unknown, data: string, mode: string) => {
    h.passes.push(mode)
    return { data, emoChanged: false }
  }),
  resetScriptCache: vi.fn(),
}) as unknown as typeof import('../../process/scripts'))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: {
      db: {
        characters: [{ chatPage: 0, chats: [{}], defaultVariables: '' }],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

const char = { type: 'character', chaId: 'c', additionalAssets: [], emotionImages: [] } as unknown as character

function gate() {
  let release!: () => void
  const opened = new Promise<void>((resolve) => { release = resolve })
  const loader = vi.fn(async (): Promise<RendererModule> => {
    await opened
    return await import('../parserRender')
  })
  return { loader, release }
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const editdisplayPasses = () => h.passes.filter((mode) => mode === 'editdisplay').length

beforeEach(() => {
  h.passes.length = 0
})

afterEach(() => {
  setRendererLoaderForTests(null)
})

describe('ParseMarkdown with a renderer chunk that is loading', () => {
  it('G T3: the script pass runs once while the chunk loads, and the output is rendered and sanitized after the release', async () => {
    const held = gate()
    setRendererLoaderForTests(held.loader)
    let done = false
    const run = ParseMarkdown('**bold** <style>.x{color:red}</style><img src=x onerror=alert(1)>', char, 'normal', -1, {}, 'use').then((out) => {
      done = true
      return out
    })
    await settle()
    expect(editdisplayPasses()).toBe(1)
    expect(done).toBe(false)

    held.release()
    const out = await run
    expect(held.loader).toHaveBeenCalledTimes(1)
    expect(editdisplayPasses()).toBe(1)
    expect(out).toContain('<strong>bold</strong>')
    expect(out).toContain('.chattext .x-risu-x')
    expect(out).toContain('<img')
    expect(out).not.toContain('onerror')
  })

  it('G T3b: a parse of the notrim mode waits for the chunk too and never returns raw markdown', async () => {
    const held = gate()
    setRendererLoaderForTests(held.loader)
    let done = false
    const run = ParseMarkdown('**raw-check**', char, 'notrim', -1, {}, 'use').then((out) => {
      done = true
      return out
    })
    await settle()
    expect(done).toBe(false)
    held.release()
    const out = await run
    expect(out).toContain('<strong>raw-check</strong>')
  })

  it('C T4: a parse after the chunk is loaded neither waits on nor asks for the chunk', async () => {
    const held = gate()
    setRendererLoaderForTests(held.loader)
    held.release()
    await ensureRenderer()
    await ParseMarkdown('warm', char, 'normal', -1, {}, 'use')
    vi.mocked(ensureRenderer).mockClear()
    const out = await ParseMarkdown('**again**', char, 'normal', -1, {}, 'use')
    expect(out).toContain('<strong>again</strong>')
    expect(ensureRenderer).not.toHaveBeenCalled()
    expect(held.loader).toHaveBeenCalledTimes(1)
    expect(editdisplayPasses()).toBe(2)
  })
})
