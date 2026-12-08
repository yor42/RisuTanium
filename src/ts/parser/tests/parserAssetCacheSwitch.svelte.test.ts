// @vitest-environment jsdom
/**
 * The parser's asset cache across a chat switch and a character switch, with the real parser, the real stores, the
 * real `process/modules` and the real `moduleRefList`. A switch re-runs the cache effect; with an unchanged set of
 * referenced module asset lists the module part of the cache must not be rebuilt, and every change of that set must
 * still be reflected before the next parse.
 *
 * Module asset lists are `AssetList`s whose tuples count reads of their name, as the installed lists are built by the
 * real producers: an `AssetList` is never proxied, so the counting getter survives inside `DBState.db`. One read of
 * `tuple[0]` is one module asset iteration of the cache build.
 *
 * Labels: R = regression reproducer (fails on the pre-change base at an assertion), G = guard (passes before and
 * after the change).
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { flushSync } from 'svelte'
import { get } from 'svelte/store'
import type { character, Database } from '../../storage/database.svelte'
import { toAssetList, type AssetTuple } from '../../storage/assetList'
import { MODULE_STUB_KEY } from '../../storage/moduleStub'

//#region module mocks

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

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: vi.fn(async (path: string) => `/served/${path}`),
  readImage: vi.fn(),
  fetchNative: vi.fn(),
  forageStorage: {
    keys: vi.fn(async () => []),
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => {}),
  },
  AppendableBuffer: class {},
  LocalWriter: class {},
  VirtualWriter: class {},
  downloadFile: vi.fn(),
  saveAsset: vi.fn(async () => ''),
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
  isTauri: false,
  isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('../../alert'), () => ({
  alertError: vi.fn(),
  alertInput: vi.fn(async () => ''),
  alertNormal: vi.fn(),
  alertSelect: vi.fn(async () => ''),
  alertConfirm: vi.fn(async () => true),
  alertClear: vi.fn(),
  alertModuleSelect: vi.fn(async () => -1),
  alertStore: { subscribe: vi.fn() },
  alertWait: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../tokenizer'), () => ({
  tokenize: vi.fn(async () => 1),
}) as unknown as typeof import('../../tokenizer'))

vi.mock('localforage', () => ({
  default: {
    createInstance: () => ({
      getItem: vi.fn(async () => null),
      setItem: vi.fn(async () => {}),
      removeItem: vi.fn(async () => {}),
    }),
  },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
  writeFile: vi.fn(),
  exists: vi.fn(async () => false),
  mkdir: vi.fn(),
  readFile: vi.fn(),
  BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../util'), async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../util')>()),
  checkPersonaBinded: vi.fn(() => false),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../process/lorebook.svelte'), () => ({
  loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
  convertExternalLorebook: vi.fn((v: unknown) => v),
}) as unknown as typeof import('../../process/lorebook.svelte'))

vi.mock(import('../../media'), () => ({
  compressImage: vi.fn(async (v: unknown) => v),
}) as unknown as typeof import('../../media'))

vi.mock(import('../../rpack/rpack_js'), () => ({
  decodeRPack: vi.fn(async () => new Uint8Array()),
  encodeRPack: vi.fn(async () => new Uint8Array()),
}) as unknown as typeof import('../../rpack/rpack_js'))

vi.mock(import('../../interchangeability'), () => ({
  convertCharacterToModule: vi.fn(),
  convertModuleToCharacter: vi.fn(),
}) as unknown as typeof import('../../interchangeability'))

vi.mock(import('../../characterCards'), () => ({
  exportCharacterCard: vi.fn(),
  importCharacterProcess: vi.fn(),
}) as unknown as typeof import('../../characterCards'))

// The accessors have the shape of the real ones: the current character is the one the selection store points at and
// the current chat is that character's chat page.
// The stores are bound after they load (see below): the stores module imports this one, so the factory must not
// import it back.
const dbAccess = vi.hoisted(() => ({
  state: { db: {} } as { db: Database },
  selectedId: ((): number => -1),
}))

vi.mock(import('../../storage/database.svelte'), () => {
  const getCurrentCharacter = () => dbAccess.state.db.characters?.[dbAccess.selectedId()]
  const getCurrentChat = () => {
    const char = getCurrentCharacter() as character | undefined
    return char?.chats?.[char.chatPage]
  }
  return {
    appVer: '1234.5.67',
    presetTemplate: {},
    getDatabase: () => dbAccess.state.db,
    setDatabase: (d: Database) => { dbAccess.state.db = d },
    getCurrentCharacter,
    getCurrentChat,
  } as unknown as typeof import('../../storage/database.svelte')
})

//#endregion

import { ParseMarkdown } from '../parser.svelte'
import { DBState, ReloadGUIPointer, selectedCharID } from '../../stores.svelte'
import { refreshModules } from '../../process/modules'
import { bumpModuleGui } from '../../process/moduleGuiBump'

dbAccess.state = DBState as unknown as { db: Database }
dbAccess.selectedId = () => get(selectedCharID)

const MODULE_SIZE = 200

const counter = { reads: 0 }

/** A tuple whose name read is counted: one read is one module asset iteration of the cache build. */
function countedTuple(name: string, path: string = `assets/${name}.png`, ext = 'png'): AssetTuple {
  const tuple: AssetTuple = ['', path, ext]
  Object.defineProperty(tuple, 0, {
    get() {
      counter.reads += 1
      return name
    },
    enumerable: true,
    configurable: true,
  })
  return tuple
}

function countedTuples(prefix: string, count: number): AssetTuple[] {
  const tuples: AssetTuple[] = []
  for (let i = 0; i < count; i++) {
    tuples.push(countedTuple(`${prefix}${i}`))
  }
  return tuples
}

type ModuleRow = { id: string, name: string, description: string, assets?: AssetTuple[], [MODULE_STUB_KEY]?: number }

function moduleRow(id: string, assets: AssetTuple[]): ModuleRow {
  return { id, name: id, description: '', assets: toAssetList(assets) }
}

function makeCharacter(chaId: string, additionalAssets: string[][] = []): character {
  return {
    chaId,
    name: chaId,
    type: 'character',
    chatPage: 0,
    chats: [{ id: `${chaId}-c0`, message: [], modules: [] }, { id: `${chaId}-c1`, message: [], modules: [] }],
    additionalAssets,
    emotionImages: [],
    customscript: [],
  } as unknown as character
}

function characterAt(index: number): character {
  return DBState.db.characters[index] as character
}

function bumpPointer() {
  ReloadGUIPointer.set(get(ReloadGUIPointer) + 1)
}

type Fixture = {
  m1?: AssetTuple[]
  m2?: AssetTuple[]
  m2Stub?: boolean
  enabled?: string[]
  aAssets?: string[][]
}

/** Character A (selected, two chats) and character B, with module M1 enabled and M2 present but not enabled. */
function setup(fixture: Fixture = {}) {
  DBState.db = { characters: [], legacyMediaFindings: true, modules: [] } as unknown as Database
  selectedCharID.set(-1)
  flushSync()

  const m2: ModuleRow = fixture.m2Stub
    ? { id: 'M2', name: 'M2', description: '', [MODULE_STUB_KEY]: 1 }
    : moduleRow('M2', fixture.m2 ?? [countedTuple('two0'), countedTuple('two1')])
  DBState.db = {
    characters: [
      makeCharacter('A', fixture.aAssets ?? [['apic', 'assets/apic.png', 'png']]),
      makeCharacter('B', [['bpic', 'assets/bpic.png', 'png']]),
    ],
    legacyMediaFindings: true,
    modules: [moduleRow('M1', fixture.m1 ?? countedTuples('m', MODULE_SIZE)), m2],
    enabledModules: fixture.enabled ?? ['M1'],
    moduleIntergration: '',
    personas: [],
  } as unknown as Database
  refreshModules()
  selectedCharID.set(0)
  flushSync()
  bumpPointer()
  flushSync()
  counter.reads = 0
}

async function assetSrcOf(char: character, name: string, chatID = -1): Promise<string | null> {
  const html = await ParseMarkdown(`{{asset::${name}}}`, char, 'back', chatID)
  const img = new DOMParser().parseFromString(html, 'text/html').querySelector('img')
  return img?.getAttribute('src') ?? null
}

beforeEach(() => {
  counter.reads = 0
  refreshModules()
})

describe('a switch with an unchanged module set', () => {
  test('R E1 a-chat-switch-rebuilds-no-module-asset-and-resolves-everything', async () => {
    setup()
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')

    characterAt(0).chatPage = 1
    flushSync()
    bumpPointer()
    flushSync()

    console.info(`E1 module asset reads after one chat switch: ${counter.reads}`)
    expect(counter.reads).toBe(0)
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')
    expect(await assetSrcOf(characterAt(0), 'apic')).toBe('/served/assets/apic.png')
  })

  test('R E2 repeated-pointer-bumps-read-no-module-asset', async () => {
    setup()

    for (let i = 0; i < 3; i++) {
      bumpPointer()
      flushSync()
    }

    expect(counter.reads).toBe(0)
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')
    expect(await assetSrcOf(characterAt(0), 'apic')).toBe('/served/assets/apic.png')
  })

  test('R E3 a-character-switch-keeps-the-module-index-and-rebuilds-the-character-layer', async () => {
    setup()

    selectedCharID.set(1)
    flushSync()
    bumpPointer()
    flushSync()

    expect(counter.reads).toBe(0)
    expect(await assetSrcOf(characterAt(1), 'bpic')).toBe('/served/assets/bpic.png')
    expect(await assetSrcOf(characterAt(1), 'm5')).toBe('/served/assets/m5.png')
    expect(await assetSrcOf(characterAt(1), 'apic')).toBeNull()
  })
})

describe('every change of the referenced module set is reflected', () => {
  test('G E4 enabling-a-module-resolves-its-assets', async () => {
    setup()
    expect(await assetSrcOf(characterAt(0), 'two0')).toBeNull()

    DBState.db.enabledModules.push('M2')
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'two0')).toBe('/served/assets/two0.png')
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')
  })

  test('G E5 disabling-a-module-drops-its-assets', async () => {
    setup()
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')

    DBState.db.enabledModules = []
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'm5')).toBeNull()
  })

  test('G E6 a-chat-binding-follows-the-chat-page', async () => {
    setup()
    characterAt(0).chats[1].modules = ['M2']
    flushSync()
    expect(await assetSrcOf(characterAt(0), 'two0')).toBeNull()

    characterAt(0).chatPage = 1
    flushSync()
    expect(await assetSrcOf(characterAt(0), 'two0')).toBe('/served/assets/two0.png')

    characterAt(0).chatPage = 0
    flushSync()
    expect(await assetSrcOf(characterAt(0), 'two0')).toBeNull()
  })

  test('G E7 a-character-binding-resolves-the-modules-assets', async () => {
    setup()
    expect(await assetSrcOf(characterAt(0), 'two0')).toBeNull()

    ;(characterAt(0) as unknown as { modules: string[] }).modules = ['M2']
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'two0')).toBe('/served/assets/two0.png')
  })

  test('G E8 a-same-length-list-replacement-is-reflected-without-a-bump', async () => {
    setup()
    expect(await assetSrcOf(characterAt(0), 'm5')).toBe('/served/assets/m5.png')

    const renamed: AssetTuple[] = []
    for (let i = 0; i < MODULE_SIZE; i++) {
      renamed.push(['r' + i, `assets/r${i}.png`, 'png'])
    }
    ;(DBState.db.modules[0] as unknown as ModuleRow).assets = toAssetList(renamed)
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'r5')).toBe('/served/assets/r5.png')
    expect(await assetSrcOf(characterAt(0), 'm5')).toBeNull()
  })

  test('G E9 an-install-over-a-stub-slot-is-reflected-after-the-gui-bump', async () => {
    setup({ m2Stub: true, enabled: ['M1', 'M2'] })
    expect(await assetSrcOf(characterAt(0), 'two0')).toBeNull()

    ;(DBState.db.modules as unknown as ModuleRow[])[1] = moduleRow('M2', [countedTuple('two0'), countedTuple('two1')])
    refreshModules()
    bumpModuleGui()
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'two0')).toBe('/served/assets/two0.png')
  })

  test('G E10 an-in-place-edit-of-a-plain-list-is-still-reflected', async () => {
    setup()
    DBState.db.modules.push({ id: 'M3', name: 'M3', description: '', assets: [['pl0', 'assets/pl0.png', 'png']] } as unknown as Database['modules'][number])
    DBState.db.enabledModules.push('M3')
    flushSync()
    expect(await assetSrcOf(characterAt(0), 'pl0')).toBe('/served/assets/pl0.png')

    const row = DBState.db.modules[DBState.db.modules.length - 1] as unknown as { assets: string[][] }
    row.assets[0][1] = 'assets/new.png'
    flushSync()

    expect(await assetSrcOf(characterAt(0), 'pl0')).toBe('/served/assets/new.png')
  })
})

describe('lookup semantics', () => {
  test('G E11 a-character-asset-is-never-blended-with-a-module-asset-of-the-same-name-and-ext', async () => {
    setup({
      aAssets: [['shared', 'assets/a-shared.jpg', 'jpg']],
      m1: [
        ['shared', 'assets/mj1.jpg', 'jpg'],
        ['shared', 'assets/m-shared.png', 'png'],
        ['shared', 'assets/m-shared.webp', 'webp'],
        ['shared', 'assets/mj2.jpg', 'jpg'],
      ],
    })

    for (let ch = 0; ch < 32; ch++) {
      expect(await assetSrcOf(characterAt(0), 'shared', ch)).toBe('/served/assets/a-shared.jpg')
    }
    expect(await ParseMarkdown('{{asset::shared}}', characterAt(0), 'back', 0)).toContain('<img')
  })

  test('G E12 the-first-extension-of-a-module-name-wins', async () => {
    setup({
      m1: [
        ['a', 'assets/p1.mp4', 'mp4'],
        ['a', 'assets/p2.png', 'png'],
        ['a', 'assets/p3.mp4', 'mp4'],
      ],
    })

    for (const name of ['a', 'A']) {
      const html = await ParseMarkdown(`{{asset::${name}}}`, characterAt(0), 'back', 0)
      expect(html).toContain('<video')
      expect(html).toMatch(/src="\/served\/assets\/p[13]\.mp4"/)
    }
  })
})
