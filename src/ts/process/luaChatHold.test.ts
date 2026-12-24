// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../storage/database.svelte', () => ({
  getCurrentCharacter: vi.fn(),
  getDatabase: vi.fn(),
}))
vi.mock('./modules', () => ({ getModuleTriggers: vi.fn(() => []) }))

import { getCurrentCharacter, getDatabase } from '../storage/database.svelte'
import { getModuleTriggers } from './modules'
import { selectedChatUsesLua } from './luaChatHold'

const luaTriggers = [{
  comment: '',
  type: 'start',
  conditions: [],
  effect: [{ type: 'triggerlua', code: 'x = 1' }],
  lowLevelAccess: false,
}]

function select(value: unknown, characters: unknown[] = []) {
  vi.mocked(getCurrentCharacter).mockReturnValue(value as never)
  vi.mocked(getDatabase).mockReturnValue({ characters } as never)
}

beforeEach(() => {
  vi.mocked(getModuleTriggers).mockReset()
  vi.mocked(getModuleTriggers).mockReturnValue([])
})

describe('selectedChatUsesLua', () => {
  test('U1 a malformed triggerscript counts as no Lua', () => {
    select({ type: 'character', triggerscript: 'oops' })
    expect(selectedChatUsesLua()).toBe(false)
    select({ type: 'character', triggerscript: [null, { effect: 5 }] })
    expect(selectedChatUsesLua()).toBe(false)
  })

  test('U2 a cold member without a trigger list counts as no Lua', () => {
    select({ type: 'group', characters: ['m1'] }, [{ type: 'character', chaId: 'm1' }])
    expect(selectedChatUsesLua()).toBe(false)
  })

  test('U3 a group without a characters array is no Lua and does not throw', () => {
    select({ type: 'group' }, [{ type: 'character', chaId: 'm1', triggerscript: luaTriggers }])
    expect(selectedChatUsesLua()).toBe(false)
  })

  test('U4 an inactive member counts, and a character outside the group does not', () => {
    select(
      { type: 'group', characters: ['m1'], characterActive: [false] },
      [{ type: 'character', chaId: 'm1', triggerscript: luaTriggers }],
    )
    expect(selectedChatUsesLua()).toBe(true)
    select(
      { type: 'group', characters: ['m1'], characterActive: [true] },
      [{ type: 'character', chaId: 'other', triggerscript: luaTriggers }],
    )
    expect(selectedChatUsesLua()).toBe(false)
  })

  test('U5 module triggers count for a character and for a group', () => {
    vi.mocked(getModuleTriggers).mockReturnValue(luaTriggers as never)
    select({ type: 'character', triggerscript: [] })
    expect(selectedChatUsesLua()).toBe(true)
    select({ type: 'group', characters: [] })
    expect(selectedChatUsesLua()).toBe(true)
  })

  test('U6 nothing selected is no Lua', () => {
    select(undefined)
    expect(selectedChatUsesLua()).toBe(false)
  })
})
