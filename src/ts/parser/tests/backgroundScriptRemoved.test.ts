// @vitest-environment jsdom
// The disclosure list says script code and event handlers "won't run" when a background is shown. That holds on the real
// sanitizer: the script element, every `on*` attribute, a `javascript:` address and a foreign iframe leave the output.
// An identity sanitizer keeps all of them, so every assertion below fails on it (MC-239); happy-dom is not evidence.
import { describe, it, expect, vi } from 'vitest'
import { writable } from 'svelte/store'
import { trimMarkdown } from '../parser.svelte'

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
        characters: [
          {
            chatPage: 0,
            chats: [{}],
            defaultVariables: '',
          },
        ],
        globalChatVariables: {},
        templateDefaultVariables: '',
      },
    },
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as typeof import('../../stores.svelte')
})

function shown(markup: string): HTMLElement {
  const holder = document.createElement('div')
  holder.innerHTML = trimMarkdown(markup)
  return holder
}

function handlerAttributes(root: HTMLElement): string[] {
  const found: string[] = []
  for (const element of Array.from(root.querySelectorAll('*'))) {
    for (const name of element.getAttributeNames()) {
      if (/^on/i.test(name)) {
        found.push(`${element.tagName.toLowerCase()}[${name}]`)
      }
    }
  }
  return found
}

describe('T19 the script code the list names does not survive the sanitizer', () => {
  it('removes a script element and keeps the surrounding text', () => {
    const root = shown('<div>before<script>window.__ran = 1</script>after</div>')
    expect(root.querySelector('script')).toBeNull()
    expect(root.textContent).toContain('before')
    expect(root.textContent).toContain('after')
  })

  it('removes event handler attributes from every element', () => {
    const root = shown('<img src="a.png" onerror="window.__ran = 1"><div onclick="x()" onmouseover=y()>t</div><svg onload="z()"><rect/></svg>')
    expect(handlerAttributes(root)).toEqual([])
    expect(root.querySelector('div')).not.toBeNull()
  })

  it('empties a javascript: address, including one split by a stripped character', () => {
    const root = shown('<a href="javascript:alert(1)">a</a><a href="java\tscript:alert(2)">b</a><a href="&#106;avascript:alert(3)">c</a>')
    const anchors = Array.from(root.querySelectorAll('a'))
    expect(anchors).toHaveLength(3)
    for (const anchor of anchors) {
      expect((anchor.getAttribute('href') ?? '').replace(/[\u0000- ]/g, '').toLowerCase()).not.toContain('javascript:')
    }
  })

  it('removes an iframe that is not the YouTube embed, an object and an embed', () => {
    const root = shown('<iframe src="https://h.invalid/page"></iframe><object data="https://h.invalid/o"></object><embed src="https://h.invalid/e">')
    expect(root.querySelector('iframe, object, embed')).toBeNull()
  })
})
