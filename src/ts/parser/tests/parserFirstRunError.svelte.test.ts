// @vitest-environment jsdom
/**
 * The parser's cache effect on its first run. A ReferenceError on that one run is skipped (the caches stay null and
 * are refilled lazily or by the next rebuild); every other error, a ReferenceError on a later run, and the lazy
 * refill in the parse path still surface.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { character, groupChat, Database } from '../../storage/database.svelte'

//#region module mocks

const moduleAssets = vi.hoisted(() => ({ read: vi.fn<() => string[][]>(() => []) }))

vi.mock(import('../../process/modules'), () => ({
  getModuleAssets: () => moduleAssets.read(),
  getModuleLorebooks: () => [],
  getModules: () => [],
  moduleUpdate: vi.fn(),
}) as unknown as typeof import('../../process/modules'))

vi.mock(import('../../process/moduleUpdateDeps'), () => ({
  trackModuleUpdateDeps: vi.fn(),
}) as unknown as typeof import('../../process/moduleUpdateDeps'))

vi.mock(import('../../process/moduleEnsure'), async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../process/moduleEnsure')>()),
  ensureSelectedModules: vi.fn(),
}))

vi.mock(import('../../process/scripts'), () => ({
  processScriptFull: vi.fn(async (_char: unknown, data: string) => ({ data, emoChanged: false })),
  resetScriptCache: vi.fn(),
}) as unknown as typeof import('../../process/scripts'))

vi.mock(import('../../storage/database.svelte'), () => ({
  appVer: '1234.5.67',
  getCurrentCharacter: () => ({}),
  getCurrentChat: () => ({}),
  getDatabase: () => ({ modules: [], enabledModules: [] }),
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: vi.fn(async (path: string) => `/served/${path}`),
  readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
  isTauri: false,
  isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('../../alert'), () => ({
  alertError: vi.fn(),
  alertNormal: vi.fn(),
  alertStore: { subscribe: vi.fn() },
}) as unknown as typeof import('../../alert'))

//#endregion

function makeCharacter(chaId: string, additionalAssets: string[][] = []): character {
  return {
    chaId,
    name: chaId,
    type: 'character',
    chatPage: 0,
    chats: [{ id: `${chaId}-chat`, message: [] }],
    additionalAssets,
    emotionImages: [],
    customscript: [],
  } as unknown as character
}

function makeGroup(chaId: string): groupChat {
  return { chaId, name: chaId, type: 'group', chatPage: 0, chats: [], characters: [] } as unknown as groupChat
}

type ParserModule = typeof import('../parser.svelte')

// The Svelte runtime is re-evaluated with each graph, so the flush must come from the same graph as the parser.
let flushSync: () => void = () => {}

// Every row starts from a fresh module graph so that the parser's first effect run happens inside the row, after the
// row has armed the module-row stub.

async function prepareGraph(characters: (character | groupChat)[], selected: number) {
  vi.resetModules()
  flushSync = (await import('svelte')).flushSync
  // A stores stub per graph: the effects of earlier graphs stay bound to their own state objects. The selection is
  // backed by a reactive map of the graph's own Svelte runtime, so the parser's effect tracks and re-runs on it.
  vi.doMock('../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const { SvelteMap } = await import('svelte/reactivity')
    const cells = new SvelteMap<string, number>()
    const selIdState = {
      get selId(): number { return cells.get('selId') ?? -1 },
      set selId(value: number) { cells.set('selId', value) },
    }
    return {
      DBState: { db: { characters: [] as unknown[], modules: [] } },
      selIdState,
      selectedCharID: writable(-1),
      ReloadGUIPointer: writable(0),
      ReloadChatPointer: writable({}),
    }
  })
  const { DBState, selIdState } = await loadStores()
  DBState.db = { characters, legacyMediaFindings: true, modules: [] } as unknown as Database
  selIdState.selId = selected
}

function importParser(): Promise<ParserModule> {
  return import('../parser.svelte')
}

async function loadStores() {
  return await import('../../stores.svelte')
}

let captured: unknown[] = []
const onProcessError = (error: unknown) => { captured.push(error) }

// Runs `step`, then collects what it raised synchronously and through the process channels.
async function collectErrors(step: () => unknown): Promise<unknown[]> {
  captured = []
  try {
    await step()
    flushSync()
  } catch (error) {
    captured.push(error)
  }
  // Ordering barrier: unhandled-rejection reporting runs once the microtask queue has drained.
  await new Promise((resolve) => setImmediate(resolve))
  return captured
}

async function assetSrcOf(parser: ParserModule, char: character, name: string): Promise<string | null> {
  const html = await parser.ParseMarkdown(`{{asset::${name}}}`, char, 'back')
  const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img')
  return img?.getAttribute('src') ?? null
}

beforeEach(() => {
  captured = []
  moduleAssets.read.mockReset()
  moduleAssets.read.mockImplementation(() => [])
  process.on('uncaughtException', onProcessError)
  process.on('unhandledRejection', onProcessError)
})

afterEach(() => {
  process.off('uncaughtException', onProcessError)
  process.off('unhandledRejection', onProcessError)
})

describe('the first run of the parser cache effect', () => {
  test('a-first-run-reference-error-is-not-reported', async () => {
    await prepareGraph([makeCharacter('A')], 0)
    moduleAssets.read.mockImplementationOnce(() => { throw new ReferenceError('first run binding') })

    const errors = await collectErrors(importParser)

    expect(errors.map((error) => String(error))).toEqual([])
    expect(moduleAssets.read).toHaveBeenCalledTimes(1)
  })

  test('a-first-run-type-error-still-surfaces', async () => {
    await prepareGraph([makeCharacter('A')], 0)
    moduleAssets.read.mockImplementationOnce(() => { throw new TypeError('first run failure') })

    const errors = await collectErrors(importParser)

    expect(errors.some((error) => error instanceof TypeError && String(error).includes('first run failure'))).toBe(true)
  })

  test('after-a-skipped-first-run-a-selection-change-rebuilds-the-cache', async () => {
    await prepareGraph([makeCharacter('A'), makeCharacter('B', [['foo', 'assets/foo.png', 'png']])], 0)
    moduleAssets.read.mockImplementationOnce(() => { throw new ReferenceError('first run binding') })
    const errors = await collectErrors(importParser)
    expect(errors.map((error) => String(error))).toEqual([])
    const parser = await importParser()
    const { DBState, selIdState } = await loadStores()

    selIdState.selId = 1
    flushSync()

    // The lazy refill from character A would not know `foo`: only a rebuild from the new selection does.
    expect(await assetSrcOf(parser, DBState.db.characters[0] as character, 'foo')).toBe('/served/assets/foo.png')
  })

  test('a-reference-error-on-a-later-run-still-surfaces', async () => {
    await prepareGraph([makeCharacter('A'), makeCharacter('B')], 0)
    moduleAssets.read.mockImplementationOnce(() => { throw new ReferenceError('first run binding') })
    expect((await collectErrors(importParser)).map((error) => String(error))).toEqual([])
    const { selIdState } = await loadStores()

    moduleAssets.read.mockImplementation(() => { throw new ReferenceError('later run binding') })
    const errors = await collectErrors(() => { selIdState.selId = 1 })

    expect(errors.some((error) => error instanceof ReferenceError && String(error).includes('later run binding'))).toBe(true)
  })
})

describe('the lazy refill in the parse path', () => {
  test('a-reference-error-from-the-module-rows-rejects-the-parse', async () => {
    // A group selection makes the first run return early, so the caches are still null when the parse starts.
    await prepareGraph([makeGroup('G'), makeCharacter('A')], 0)
    expect((await collectErrors(importParser)).map((error) => String(error))).toEqual([])
    const parser = await importParser()
    const { DBState } = await loadStores()
    moduleAssets.read.mockImplementation(() => { throw new ReferenceError('refill binding') })

    await expect(parser.ParseMarkdown('{{asset::x}}', DBState.db.characters[1] as character, 'back'))
      .rejects.toThrow('refill binding')
  })
})