import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { splitSkillText } from '../../../skills/frontmatter'
import type { character, customscript } from '../../../storage/database.svelte'

//#region module mocks

const h = vi.hoisted(() => {
  const db = {
    username: 'Alice',
    characters: [
      {
        name: 'Chara',
        chatPage: 0,
        chats: [{ message: [] as { role: string; data: string }[], scriptstate: {} as Record<string, string> }],
        defaultVariables: '',
      },
    ],
    globalChatVariables: {} as Record<string, string>,
    templateDefaultVariables: '',
    presetRegex: [],
    dynamicAssets: false,
  }
  return { db }
})

vi.mock(
  import('../../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => h.db.characters[0],
      getCurrentChat: () => h.db.characters[0].chats[0],
      getDatabase: () => h.db,
    }) as unknown as typeof import('../../../storage/database.svelte'),
)

vi.mock(import('../../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  downloadFile: vi.fn(),
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../../stores.svelte'), () => {
  return {
    CharEmotion: writable({}),
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../../stores.svelte')
})

// The script pass imports these; none of them takes part in a request-side regex run.
vi.mock('../../../process/modules', () => ({
  getModuleAssets: () => [],
  getModuleLorebooks: () => [],
  getModules: () => [],
  getModuleRegexScripts: () => [],
}))
vi.mock('../../../process/memory/hypamemory', () => ({ HypaProcesser: class {} }))
vi.mock('../../../process/scriptings', () => ({
  runLuaEditTrigger: async (_char: unknown, _mode: string, data: string) => data,
}))
vi.mock('../../../plugins/plugins.svelte', () => ({
  pluginV2: {
    editdisplay: new Set(),
    editoutput: new Set(),
    editprocess: new Set(),
    editinput: new Set(),
    chatOutput: new Set(),
  },
}))
vi.mock('../../../process/triggers', () => ({ runTrigger: vi.fn() }))
vi.mock('../../../process/chatOrigin', () => ({ createRunSubject: vi.fn() }))

//#endregion

import { processScriptFull, resetScriptCache } from '../../../process/scripts'

/**
 * The request-side recipe the regex-scripts skill teaches: a Modify Request Data script whose OUT wraps the match in a
 * #when on the chat index keeps a status block only in the last two messages. The IN and OUT texts are read from the
 * shipped skill body and run through the real `processScriptFull` and the real CBS parser, so a change to the
 * recipe text or to the engine that breaks the claim fails here.
 *
 * Labels: R = regression reproducer for the skill text (fails when the recipe is missing or wrong).
 */

const files = import.meta.glob('../../../skills/bundled/regex-scripts/SKILL.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const split = splitSkillText(Object.values(files)[0] ?? '')
const body = 'body' in split ? split.body : ''

const HEADING = '## Recipe: drop old status blocks from the request'

/** The fenced blocks of the recipe section, in order: IN first, then OUT. */
function recipeFences(): string[] {
  const start = body.indexOf(HEADING)
  if (start < 0) {
    return []
  }
  const rest = body.slice(start + HEADING.length)
  const end = rest.search(/\n## /)
  const section = end < 0 ? rest : rest.slice(0, end)
  return [...section.matchAll(/```[^\n]*\n([\s\S]*?)\n```/g)].map((match) => match[1])
}

const fences = recipeFences()
const IN = fences[0]
const OUT = fences[1]

const MESSAGES = 6

const scriptOf = (): customscript =>
  ({ comment: 'recipe', in: IN, out: OUT, type: 'editprocess' }) as customscript

const charOf = (): character =>
  ({
    type: 'simple', chaId: 'c', customscript: [scriptOf()],
    firstMessage: '', alternateGreetings: [],
  }) as unknown as character

const run = async (data: string, chatID: number): Promise<string> =>
  (await processScriptFull(charOf(), data, 'editprocess', chatID)).data

beforeEach(() => {
  resetScriptCache()
  h.db.characters[0].chats[0].message = Array.from({ length: MESSAGES }, (_, i) => ({ role: i % 2 ? 'char' : 'user', data: `m${i}` }))
  h.db.characters[0].chats[0].scriptstate = {}
  h.db.globalChatVariables = {}
})

describe('the request-side recipe in the regex-scripts skill', () => {
  test('R5 the skill body carries an IN fence and an OUT fence', () => {
    expect(body.length).toBeGreaterThan(0)
    expect(fences.length).toBeGreaterThanOrEqual(2)
    expect(IN).toBeTruthy()
    expect(OUT).toBeTruthy()
  })

  test('R5 the block stays in the last two messages and is dropped from every older one and the greeting', async () => {
    const text = 'Hi <status>HP 5</status> bye'
    expect(IN, 'recipe IN fence').toBeTruthy()
    expect(OUT, 'recipe OUT fence').toBeTruthy()
    const kept: Record<number, boolean> = {}
    for (const chatID of [-1, 0, 1, 2, 3, 4, 5]) {
      kept[chatID] = (await run(text, chatID)).includes('<status>HP 5</status>')
    }
    expect(kept).toEqual({ '-1': false, 0: false, 1: false, 2: false, 3: false, 4: true, 5: true })
    expect(await run(text, 3)).toBe('Hi  bye')
  })

  test('R5 every block of a message is handled alike', async () => {
    const text = 'a <status>one</status> b <status>two</status> c'
    expect(IN, 'recipe IN fence').toBeTruthy()
    expect(await run(text, 2)).toBe('a  b  c')
    expect(await run(text, 5)).toBe(text)
  })

  test('R5 a message with no block passes through unchanged', async () => {
    expect(IN, 'recipe IN fence').toBeTruthy()
    expect(await run('plain text', 0)).toBe('plain text')
  })
})
