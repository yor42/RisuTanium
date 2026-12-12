// @vitest-environment jsdom
/**
 * The {{source::char}} and {{source::user}} markers with no selected character (Home, Utility, Hybrid): the render
 * resolves with an empty character image instead of throwing while reading the current character's image. With a
 * selected character the marker still resolves to that character's image.
 */
import { describe, test, expect, vi, beforeEach } from 'vitest'
import type { character, Database } from '../storage/database.svelte'

const h = vi.hoisted(() => ({ current: undefined as unknown }))

//#region module mocks

vi.mock(import('../process/modules'), () => ({
  getModuleAssets: () => [],
  getModuleLorebooks: () => [],
  getModules: () => [],
  moduleUpdate: vi.fn(),
}) as unknown as typeof import('../process/modules'))

vi.mock(import('../process/moduleUpdateDeps'), () => ({
  trackModuleUpdateDeps: vi.fn(),
}) as unknown as typeof import('../process/moduleUpdateDeps'))

vi.mock(import('../process/moduleEnsure'), async (importOriginal) => ({
  ...(await importOriginal<typeof import('../process/moduleEnsure')>()),
  ensureSelectedModules: vi.fn(),
}))

vi.mock(import('../process/scripts'), () => ({
  processScriptFull: vi.fn(async (_char: unknown, data: string) => ({ data, emoChanged: false })),
  resetScriptCache: vi.fn(),
}) as unknown as typeof import('../process/scripts'))

vi.mock(import('../storage/database.svelte'), () => ({
  appVer: '1234.5.67',
  getCurrentCharacter: () => h.current,
  getCurrentChat: () => ({}),
  getDatabase: () => ({ modules: [], enabledModules: [] }),
}) as unknown as typeof import('../storage/database.svelte'))

vi.mock(import('../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: vi.fn(async (path: string) => `/served/${path}`),
  readImage: vi.fn(),
}) as unknown as typeof import('../globalApi.svelte'))

vi.mock(import('src/ts/platform'), () => ({
  isTauri: false,
  isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('../alert'), () => ({
  alertError: vi.fn(),
  alertNormal: vi.fn(),
  alertStore: { subscribe: vi.fn() },
}) as unknown as typeof import('../alert'))

//#endregion

import { ParseMarkdown, resetAssetsCache } from './parser.svelte'
import { DBState, selectedCharID } from '../stores.svelte'

const owner = {
  chaId: 'src-char',
  name: 'src-char',
  type: 'character',
  chatPage: 0,
  chats: [{ id: 'src-chat', message: [] }],
  additionalAssets: [],
  emotionImages: [],
  customscript: [],
} as unknown as character

beforeEach(() => {
  DBState.db = { characters: [], legacyMediaFindings: false, assetMaxDifference: 4, modules: [] } as unknown as Database
  selectedCharID.set(-1)
  resetAssetsCache([], [], [])
  h.current = undefined
})

describe('source markers with no selected character', () => {
  // Regression reproducer: fails before the guard with a TypeError reading 'image' of undefined.
  test('resolves both markers to empty text', async () => {
    const html = await ParseMarkdown('[{{source::char}}][{{source::user}}]', owner, 'normal', 1)
    expect(html).toContain('[]')
    expect(html).not.toContain('CHAR')
    expect(html).not.toContain('USER')
  })

  // Compatibility guard: a selected character's image is still served for the char marker.
  test('a selected character image still resolves for the char marker', async () => {
    h.current = { ...owner, image: 'assets/face.png' }
    const html = await ParseMarkdown('[{{source::char}}]', owner, 'normal', 1)
    expect(html).toContain('[/served/assets/face.png]')
  })

  // Compatibility guard: a selected character without an image gives empty text, as before.
  test('a selected character without an image resolves to empty text', async () => {
    h.current = { ...owner }
    const html = await ParseMarkdown('[{{source::char}}]', owner, 'normal', 1)
    expect(html).toContain('[]')
  })
})