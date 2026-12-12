// @vitest-environment jsdom
/**
 * The sync entry points of the parser while the renderer chunk is not loaded: they never emit markup built without it.
 * Real parser, real renderer module, real DOMPurify.
 *
 * Labels: G = guard for the unloaded contract (mutants are the evidence).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { applyMarkdownToNode, parseMarkdownSafe, trimMarkdown } from '../parser.svelte'
import { RendererNotReadyError, ensureRenderer, setRendererLoaderForTests, type RendererModule } from '../rendererChunk.svelte'

//#region module mocks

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

const hex = (text: string) => Buffer.from(text).toString('hex')

function gate() {
  let release!: () => void
  const opened = new Promise<void>((resolve) => { release = resolve })
  const loader = async (): Promise<RendererModule> => {
    await opened
    return await import('../parserRender')
  }
  return { loader, release }
}

let held: ReturnType<typeof gate>

beforeEach(() => {
  held = gate()
  setRendererLoaderForTests(held.loader)
})

afterEach(() => {
  setRendererLoaderForTests(null)
})

describe('trimMarkdown while the renderer chunk is not loaded', () => {
  it('G T5a: a style input gives an empty string and is not memoized', async () => {
    const input = `<p>t5a</p><risu-style>${hex('.a{color:red}')}</risu-style>`
    expect(trimMarkdown(input, { memo: true })).toBe('')
    expect(trimMarkdown(input, { memo: true })).toBe('')
    held.release()
    await ensureRenderer()
    const full = trimMarkdown(input, { memo: true })
    expect(full).toContain('<p>t5a</p>')
    expect(full).toContain('<style>.chattext .x-risu-a{color:red;}</style>')
  })

  it('G T5b: a derived over it shows the full scoped output after the load', async () => {
    const input = `<p>t5b</p><risu-style>${hex('.b{color:blue}')}</risu-style>`
    const seen: string[] = []
    const cleanup = $effect.root(() => {
      const out = $derived(trimMarkdown(input, { memo: true }))
      $effect(() => { seen.push(out) })
    })
    flushSync()
    expect(seen.at(-1)).toBe('')
    held.release()
    await ensureRenderer()
    flushSync()
    expect(seen.at(-1)).toContain('<style>.chattext .x-risu-b{color:blue;}</style>')
    cleanup()
  })

  it('G T5c: an input without a style body is sanitized as usual', () => {
    expect(trimMarkdown('<b>t5c</b><script>alert(1)</script>')).toBe('<b>t5c</b>')
  })
})

describe('the other sync entry points while the renderer chunk is not loaded', () => {
  it('G T6a: parseMarkdownSafe throws and returns no text', () => {
    expect(() => parseMarkdownSafe('**a**')).toThrow(RendererNotReadyError)
  })

  it('G T6b: applyMarkdownToNode throws and leaves the node as it was', () => {
    const host = document.createElement('p')
    host.append(document.createTextNode('**a**'))
    expect(() => applyMarkdownToNode(host.firstChild!)).toThrow(RendererNotReadyError)
    expect(host.innerHTML).toBe('**a**')
  })
})