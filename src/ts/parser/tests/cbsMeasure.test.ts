// @vitest-environment jsdom
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { risuChatParser } from '../parser.svelte'
import type { ChatPhaseRecord, ChatPhaseRingHandle } from '../../process/chatPhaseRing'

//#region module mocks

const h = vi.hoisted(() => {
  const db = {
    username: 'Alice',
    characters: [
      {
        name: 'Chara',
        chatPage: 0,
        chats: [{ message: [], scriptstate: {} }],
        defaultVariables: '',
      },
    ],
    globalChatVariables: {},
    templateDefaultVariables: '',
  }
  return { db }
})

vi.mock(
  import('../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => h.db.characters[0],
      getCurrentChat: () => h.db.characters[0].chats[0],
      getDatabase: () => h.db,
    }) as unknown as typeof import('../../storage/database.svelte'),
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: { db: h.db },
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

/**
 * With `MEASURE` true (vitest runs in dev) every outermost `risuChatParser` call adds to the per-caller totals of the
 * chat phase ring; a nested `call::` parse is inside its caller's time and is not counted again. The counter never
 * changes the returned text.
 */

type RingGlobal = { __risuChatPhases?: ChatPhaseRingHandle }

const ring = (): ChatPhaseRingHandle => (globalThis as RingGlobal).__risuChatPhases!

const cbsRecords = (): Extract<ChatPhaseRecord, { kind: 'cbs' }>[] =>
  ring().snapshot().flatMap(record => (record.kind === 'cbs' ? [record] : []))

const fresh = () => ({ chara: h.db.characters[0] as never, db: h.db as never })

afterEach(() => {
  ring()?.reset()
})

describe('risuChatParser cbs measurement', () => {
  test('returns the same text for macro, macro-free and role-tag input', () => {
    expect(risuChatParser('{{? 1+2}}', fresh())).toBe('3')
    expect(risuChatParser('plain text', fresh())).toBe('plain text')
    expect(risuChatParser('hi <user>', fresh())).toBe('hi Alice')
  })

  test('counts one parse per outermost call, split into early return and full scan', () => {
    risuChatParser('plain text', fresh())
    risuChatParser('{{? 1+2}}', fresh())
    risuChatParser('<user>', fresh())
    const other = cbsRecords().find(record => record.caller === 'other')
    expect(other).toMatchObject({ count: 3, earlyReturns: 1, fullScans: 2 })
    expect(other!.chars).toBe('plain text'.length + '{{? 1+2}}'.length + '<user>'.length)
    expect(other!.ms).toBeGreaterThanOrEqual(0)
  })

  test('a nested call:: parse is inside the outer parse and is not counted again', () => {
    expect(risuChatParser('{{#func f}}A{{/func}}{{call::f}}', fresh())).toBe('A')
    const total = cbsRecords().reduce((sum, record) => sum + record.count, 0)
    expect(total).toBe(1)
  })

  test('tags the caller from the options and counts again once the outer parse ended', () => {
    risuChatParser('x', { ...fresh(), visualize: true })
    risuChatParser('x', { ...fresh(), runVar: true })
    risuChatParser('x', { ...fresh(), visualize: true })
    const byCaller = Object.fromEntries(cbsRecords().map(record => [record.caller, record.count]))
    expect(byCaller).toEqual({ display: 2, chatvar: 1 })
  })

  test('a throwing parse leaves the depth guard released', () => {
    const hostile = new Proxy(fresh(), { get(target, key) { if (key === 'chara') { throw new Error('refused') } return Reflect.get(target, key) } })
    expect(() => risuChatParser('{{? 1}}', hostile)).toThrow('refused')
    risuChatParser('{{? 1}}', fresh())
    expect(cbsRecords().reduce((sum, record) => sum + record.count, 0)).toBe(1)
  })
})