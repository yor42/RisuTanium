import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import {
  applyOnboardingAnswers,
  beginHtmlVarSession,
  finishHtmlSession,
  readFormAnswers,
  readOnboardingVar,
  restoreHtmlVars,
  skipHtmlSession,
  writeHtmlVar,
} from './onboardingChat'
import { coldStorageHeader } from './process/coldstorageData'
import type { Chat } from './storage/database.svelte'

const state = vi.hoisted(() => ({ db: {} as { characters: unknown[], templateDefaultVariables: string } }))

vi.mock(import('./storage/database.svelte'), () => ({
  getCurrentCharacter: () => state.db.characters[0],
  getCurrentChat: () => undefined,
  getDatabase: () => state.db,
} as unknown as typeof import('./storage/database.svelte')))

vi.mock(import('./stores.svelte'), () => ({
  DBState: { get db() { return state.db } },
  selectedCharID: writable(0),
  selIdState: { selId: 0 },
} as unknown as typeof import('./stores.svelte')))

function chat(scriptstate?: Chat['scriptstate'], extra: Partial<Chat> = {}): Chat {
  return { id: 'chat', message: [{ data: 'hello', role: 'char' }], scriptstate, ...extra } as unknown as Chat
}

// The producer's cold chat: message[0] is the pointer and scriptstate is the empty stub the freeze leaves.
function coldChat(): Chat {
  return chat({}, { message: [{ data: coldStorageHeader + 'key-1', role: 'char' }] } as unknown as Partial<Chat>)
}

beforeEach(() => {
  state.db = { characters: [], templateDefaultVariables: '' }
})

function begin(target: Chat) {
  const session = beginHtmlVarSession(target)
  expect(session).not.toBeNull()
  return session!
}

describe('restore', () => {
  it('R C1: puts back touched string and number values with their types', () => {
    const target = chat({ $name: 'orig', $level: 3 })
    const session = begin(target)
    writeHtmlVar(session, 'name', 'new')
    writeHtmlVar(session, 'level', '9')
    expect(target.scriptstate).toEqual({ $name: 'new', $level: '9' })
    expect(restoreHtmlVars(session)).toBe(true)
    expect(target.scriptstate).toEqual({ $name: 'orig', $level: 3 })
    expect(typeof target.scriptstate!.$level).toBe('number')
  })

  it('R C2: a key that was absent is deleted, not written with a default', () => {
    const target = chat({ $other: 'keep' })
    const session = begin(target)
    writeHtmlVar(session, 'fresh', 'x')
    restoreHtmlVars(session)
    expect('$fresh' in target.scriptstate!).toBe(false)
    expect(target.scriptstate).toEqual({ $other: 'keep' })
  })

  it('R C3: close restores, Done keeps, and a restore runs at most once', () => {
    const closed = chat({ $a: '1' })
    const closedSession = begin(closed)
    writeHtmlVar(closedSession, 'a', '2')
    restoreHtmlVars(closedSession)
    expect(closed.scriptstate!.$a).toBe('1')
    closed.scriptstate!.$a = 'later'
    expect(restoreHtmlVars(closedSession)).toBe(false)
    expect(closed.scriptstate!.$a).toBe('later')

    const done = chat({ $a: '1' })
    const doneSession = begin(done)
    writeHtmlVar(doneSession, 'a', '2')
    finishHtmlSession(doneSession)
    expect(restoreHtmlVars(doneSession)).toBe(false)
    expect(done.scriptstate!.$a).toBe('2')
    expect(done.onboardingDone).toBe(true)
  })

  it('R C4: a variable written elsewhere and not touched survives the restore', () => {
    const target = chat({ $a: '1', $b: 'b0' })
    const session = begin(target)
    writeHtmlVar(session, 'a', '2')
    target.scriptstate!.$b = 'written by a trigger'
    target.scriptstate!.$c = 'new elsewhere'
    restoreHtmlVars(session)
    expect(target.scriptstate).toEqual({ $a: '1', $b: 'written by a trigger', $c: 'new elsewhere' })
  })

  it('G C6: a touched key changed elsewhere is restored to its open-time value', () => {
    const target = chat({ $a: '1' })
    const session = begin(target)
    writeHtmlVar(session, 'a', '2')
    target.scriptstate!.$a = 'changed elsewhere'
    restoreHtmlVars(session)
    expect(target.scriptstate!.$a).toBe('1')
  })

  it('R C5: restore and done act on the captured chat after the selection moved', () => {
    const first = chat({ $a: '1' })
    const second = chat({ $a: 'second' })
    state.db = { characters: [{ chatPage: 1, chats: [first, second] }], templateDefaultVariables: '' }
    const session = begin(first)
    writeHtmlVar(session, 'a', '2')
    skipHtmlSession(session)
    expect(first.scriptstate!.$a).toBe('1')
    expect(first.onboardingDone).toBe(true)
    expect(second.scriptstate!.$a).toBe('second')
    expect(second.onboardingDone).toBeUndefined()
  })

  it('R C8: finish sets done on the captured chat, not on the current page', () => {
    const first = chat({})
    const second = chat({})
    state.db = { characters: [{ chatPage: 1, chats: [first, second] }], templateDefaultVariables: '' }
    finishHtmlSession(begin(first))
    expect(first.onboardingDone).toBe(true)
    expect(second.onboardingDone).toBeUndefined()
  })
})

describe('session state', () => {
  it('R C7: writes after restore or after finish change and record nothing', () => {
    const afterRestore = chat({})
    const restored = begin(afterRestore)
    restoreHtmlVars(restored)
    expect(writeHtmlVar(restored, 'x', '1')).toBe(false)
    expect(afterRestore.scriptstate).toEqual({})
    expect(restored.touched.size).toBe(0)

    const afterFinish = chat({})
    const finished = begin(afterFinish)
    finishHtmlSession(finished)
    expect(writeHtmlVar(finished, 'x', '1')).toBe(false)
    expect(afterFinish.scriptstate).toEqual({})
  })

  it('R C-A5: a chat without scriptstate gets one on write and the key is absent after close, without throwing', () => {
    const target = chat(undefined)
    const session = begin(target)
    expect(() => writeHtmlVar(session, 'x', '1')).not.toThrow()
    expect(target.scriptstate).toEqual({ $x: '1' })
    expect(() => restoreHtmlVars(session)).not.toThrow()
    expect('$x' in (target.scriptstate ?? {})).toBe(false)
  })

  it('R C9: no session on a cold chat, so the load that assigns the real variables is not undone', () => {
    const target = coldChat()
    const session = beginHtmlVarSession(target)
    if (session) {
      writeHtmlVar(session, 'x', 'stub write')
    }
    // The load replaces message and assigns the stored scriptstate on the same chat.
    target.message = [{ data: 'hello', role: 'char' }] as Chat['message']
    target.scriptstate = { $x: 'orig' }
    if (session) {
      restoreHtmlVars(session)
    }
    expect(session).toBeNull()
    expect(target.scriptstate.$x).toBe('orig')
  })

  it('G: a session starts once the pointer is gone', () => {
    const target = coldChat()
    expect(beginHtmlVarSession(target)).toBeNull()
    target.message = [{ data: 'hello', role: 'char' }] as Chat['message']
    expect(beginHtmlVarSession(target)).not.toBeNull()
  })
})

describe('form helpers', () => {
  it('G: apply writes the answers and marks the chat done; answers read back', () => {
    const target = chat({})
    state.db = { characters: [{ chatPage: 0, chats: [target], defaultVariables: '' }], templateDefaultVariables: '' }
    applyOnboardingAnswers(target, { class: 'mage', '': 'ignored' })
    expect(target.scriptstate).toEqual({ $class: 'mage' })
    expect(target.onboardingDone).toBe(true)
    expect(readFormAnswers([{ id: 'q', title: 'q', type: 'single', varName: 'class', options: [] }])).toEqual({ class: 'mage' })
  })

  it('R N1: the answers land on the given chat while the selection is another chat, which stays untouched', () => {
    const target = chat(undefined)
    const selected = chat({ $class: 'rogue' })
    state.db = { characters: [{ chatPage: 0, chats: [selected], defaultVariables: '' }], templateDefaultVariables: '' }
    applyOnboardingAnswers(target, { class: 'mage' })
    expect(target.scriptstate).toEqual({ $class: 'mage' })
    expect(target.onboardingDone).toBe(true)
    expect(selected.scriptstate).toEqual({ $class: 'rogue' })
    expect(selected.onboardingDone).toBeUndefined()
  })

  it('G N1: reads from the given chat fall back to the character and template defaults, never the selection', () => {
    const target = chat({ $a: 'one' })
    const selected = chat({ $a: 'other', $b: 'other' })
    state.db = { characters: [{ chatPage: 0, chats: [selected], defaultVariables: '' }], templateDefaultVariables: 'c=tpl' }
    const questions = ['a', 'b', 'c', 'd'].map((varName) => ({ id: varName, title: varName, type: 'text' as const, varName, options: [] }))
    expect(readFormAnswers(questions, target, 'b=char\nd=null')).toEqual({ a: 'one', b: 'char', c: 'tpl' })
  })

  it('F1: a stored value of null reads as unset through the given-chat path, as in the selection path',
    () => {
      const target = chat({ $x: 'null', $y: 'kept' })
      state.db = { characters: [], templateDefaultVariables: '' }
      expect(readOnboardingVar('x', target)).toBeUndefined()
      expect(readOnboardingVar('y', target)).toBe('kept')
    })

  it('E-a: a non-string defaultVariables yields no defaults instead of throwing', () => {
    const target = chat({})
    state.db = { characters: [], templateDefaultVariables: '' }
    expect(readOnboardingVar('x', target, undefined)).toBeUndefined()
    expect(readOnboardingVar('x', target, 5 as unknown as string)).toBeUndefined()
  })
})
