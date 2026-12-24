// @vitest-environment jsdom
/**
 * Compatibility guard, not a regression reproducer: `parseOnboardingHTML` renders live CBS through the real RapidCBS
 * engine, so a render after a chat variable changes shows the new value, keeps the onboarding attributes and strips
 * script and inline handlers. The engine entry `tryRapidCBS` is wrapped only to observe what it returned.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { writable } from 'svelte/store'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  onboardingActionAttr,
  onboardingVarModeAttr,
  onboardingVarNameAttr,
  onboardingVarValueAttr,
} from '../../../onboarding'
import { setChatVar } from '../../chatVar.svelte'
import { parseOnboardingHTML } from '../../parser.svelte'
import { initRapidCBS, isRapidCBSReady, resetRapidCBSForTesting, tryRapidCBS } from '../../rapidcbs'

type MockDb = ReturnType<typeof createMockDb>

const state = vi.hoisted(() => ({
  db: {} as MockDb,
}))

vi.mock(import('../../rapidcbs'), async (importOriginal) => {
  const original = await importOriginal()
  return { ...original, tryRapidCBS: vi.fn(original.tryRapidCBS) }
})

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '2026.12.1',
      getCurrentCharacter: () => state.db.characters?.[0],
      getCurrentChat: () => state.db.characters?.[0]?.chats?.[0],
      getDatabase: () => state.db,
    }) as unknown as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(new Uint8Array()),
}) as unknown as typeof import('../../../globalApi.svelte'))

vi.mock(import('../../../process/modules'), () => ({
  getModules: () => [],
  getModuleLorebooks: () => [],
  getModuleAssets: () => [],
}) as unknown as typeof import('../../../process/modules'))

vi.mock(import('../../../stores.svelte'), () => ({
  DBState: {
    get db() {
      return state.db
    },
  },
  selIdState: { selId: 0 },
  selectedCharID: writable(0),
  CurrentTriggerIdStore: writable<string | null>(null),
}) as unknown as typeof import('../../../stores.svelte'))

function createMockDb() {
  return {
    username: 'Alice',
    useLegacyCBS: false,
    templateDefaultVariables: '',
    globalChatVariables: {},
    characters: [
      {
        type: 'character',
        chaId: 'char-uuid-1',
        name: 'Bob',
        defaultVariables: 'class=warrior',
        emotionImages: [] as string[][],
        additionalAssets: [] as string[][],
        chatPage: 0,
        chats: [{ id: 'chat-uuid-1', fmIndex: -1, scriptstate: {} as Record<string, string>, message: [] }],
      },
    ],
  }
}

const wasmPath = resolve(process.cwd(), 'node_modules/@panpka/rapidcbs/dist/rcbs.wasm')

const template = `
  <div class="box">
    <button ${onboardingVarNameAttr}="class" ${onboardingVarValueAttr}="mage">Mage</button>
    <button ${onboardingVarNameAttr}="tags" ${onboardingVarValueAttr}="magic" ${onboardingVarModeAttr}="toggle">Magic</button>
    <button ${onboardingActionAttr}="done" onclick="alert(1)">Finish</button>
    <script>window.pwned = true</script>
    <span>Current: {{getvar::class}}</span>
    {{#when::class::vis::mage}}<p>Mage branch</p>{{:else}}<p>Other branch</p>{{/when}}
  </div>
`

const character = () => state.db.characters[0] as unknown as Parameters<typeof parseOnboardingHTML>[1]

// What the engine returned for the onboarding template; null means it declined and the JS parser rendered instead.
const engineOutputs = () => vi.mocked(tryRapidCBS).mock.results.map((result) => result.value as string | null)

beforeAll(async () => {
  expect(await initRapidCBS(readFileSync(wasmPath))).toBe(true)
  expect(isRapidCBSReady()).toBe(true)
})

afterAll(() => {
  resetRapidCBSForTesting()
})

beforeEach(() => {
  state.db = createMockDb()
  vi.mocked(tryRapidCBS).mockClear()
})

describe('onboarding HTML through RapidCBS', () => {
  test('re-renders live CBS after a chat variable changes and sanitizes the output', async () => {
    const initial = await parseOnboardingHTML(template, character())
    expect(initial).toContain('Current: warrior')
    expect(initial).toContain('Other branch')
    expect(initial).not.toContain('Mage branch')
    expect(engineOutputs().some((out) => out?.includes('Current: warrior'))).toBe(true)

    vi.mocked(tryRapidCBS).mockClear()
    setChatVar('class', 'mage')
    const updated = await parseOnboardingHTML(template, character())
    expect(updated).toContain('Current: mage')
    expect(updated).toContain('Mage branch')
    expect(updated).not.toContain('Other branch')
    expect(engineOutputs().some((out) => out?.includes('Current: mage') && out.includes('Mage branch'))).toBe(true)

    expect(updated).toContain(`${onboardingVarModeAttr}="toggle"`)
    expect(updated).toContain(`${onboardingActionAttr}="done"`)
    expect(updated).not.toContain('<script>')
    expect(updated).not.toContain('onclick=')
  })
})
