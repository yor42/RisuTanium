// @vitest-environment jsdom
/**
 * ParseMarkdown's `isCurrent` option: a 'back' parse that is no longer current skips only its final sanitize.
 * The file runs under jsdom because the assertions count calls on the chat-body purifier instances.
 *
 * Labels: R = regression reproducer (red on the base, which ignores the option), G = guard (passes before and after).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, trimPurifiersForTests } from '../parser.svelte'

//#region module mocks

vi.mock(
  import('../../storage/database.svelte'),
  () =>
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

afterEach(() => {
  vi.restoreAllMocks()
})

// Each test sanitizes its own input so a memoized output from an earlier test never stands in for the sanitize under test.
const styled = '<style>.a{color:red}</style><div id="bg">x</div>'

function spyPurifiers() {
  const { dom, html } = trimPurifiersForTests()
  return { dom: vi.spyOn(dom, 'sanitize'), html: vi.spyOn(html, 'sanitize') }
}

describe('ParseMarkdown isCurrent', () => {
  it('R T1: a parse that is no longer current does not sanitize and resolves empty', async () => {
    const spies = spyPurifiers()
    const result = await ParseMarkdown(styled, null, 'back', -1, {}, 'use', { isCurrent: () => false })
    expect(spies.dom).not.toHaveBeenCalled()
    expect(spies.html).not.toHaveBeenCalled()
    expect(result).toBe('')
  })

  it('G T1c: a current parse sanitizes once and keeps the style', async () => {
    const spies = spyPurifiers()
    const result = await ParseMarkdown(styled.replace('>x<', '>x1c<'), null, 'back', -1, {}, 'use', { isCurrent: () => true })
    expect(spies.dom).toHaveBeenCalledTimes(1)
    expect(result).toContain('<style>')
    expect(result).toContain('id="bg"')
  })

  it('G T1d: without the option the parse sanitizes as before', async () => {
    const spies = spyPurifiers()
    const result = await ParseMarkdown(styled.replace('>x<', '>x1d<'), null, 'back')
    expect(spies.dom).toHaveBeenCalledTimes(1)
    expect(result).toContain('id="bg"')
  })
})
