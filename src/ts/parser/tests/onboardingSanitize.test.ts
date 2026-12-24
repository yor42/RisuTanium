// @vitest-environment jsdom
/**
 * Onboarding HTML runs on its own DOMPurify instances: the chat config plus exactly four onboarding attributes, on the
 * same hooks. The chat instances and `trimMarkdown` never carry those attributes.
 *
 * Labels: R = regression reproducer (the paired scratch mutant is its evidence, the base has no such module), G = guard.
 * The file runs under jsdom: sanitizer output asserted under happy-dom is not evidence. Accessor-based assertions call
 * the accessors inside test bodies, so a missing export fails the affected tests and not the whole file.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'
import DOMPurify from 'dompurify'
import type { Config } from 'dompurify'
import {
  onboardingPurifiersForTests,
  parseOnboardingHTML,
  risuChatParser,
  setParseEngineHook,
  trimMarkdown,
  trimPurifiersForTests,
} from '../parser.svelte'
import { setRendererLoaderForTests, type RendererModule } from '../rendererChunk.svelte'
import { onboardingActionAttr, onboardingVarModeAttr, onboardingVarNameAttr, onboardingVarValueAttr } from '../../onboarding'

//#region module mocks

const mockState = vi.hoisted(() => ({
  db: {
    characters: [
      {
        type: 'character',
        chaId: 'c1',
        chatPage: 0,
        chats: [{ scriptstate: { $class: 'warrior' } as Record<string, string> }],
        defaultVariables: '',
        additionalAssets: [],
        emotionImages: [],
      },
    ],
    globalChatVariables: {},
    templateDefaultVariables: '',
    hideAllImages: false,
    username: 'Alice',
  },
}))

vi.mock(import('../../storage/database.svelte'), () =>
  ({
    appVer: '1234.5.67',
    getCurrentCharacter: () => mockState.db.characters[0],
    getCurrentChat: () => mockState.db.characters[0].chats[0],
    getDatabase: () => mockState.db,
  } as unknown as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: () => Promise.resolve(''),
  readImage: () => Promise.resolve(undefined),
}))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: mockState,
    selIdState: { selId: 0 },
    selectedCharID: writable(0),
    CurrentTriggerIdStore: writable(null),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

const char = () => mockState.db.characters[0] as unknown as Parameters<typeof parseOnboardingHTML>[1]
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html').body
const hex = (text: string) => Buffer.from(text).toString('hex')
const encodeStyle = (css: string) => `<risu-style>${hex(css)}</risu-style>`

// Built like the producer: a card's onboarding HTML with the four attributes, CBS and attack vectors mixed in.
const template = `
  <div class="box">
    <button ${onboardingVarNameAttr}="class" ${onboardingVarValueAttr}="mage">Mage</button>
    <button ${onboardingVarNameAttr}="tags" ${onboardingVarValueAttr}="magic" ${onboardingVarModeAttr}="toggle">Magic</button>
    <button ${onboardingActionAttr}="done" onclick="alert(1)">Finish</button>
    <script>window.pwned = true</script>
    <span>Current: {{getvar::class}}</span>
  </div>
`

// Mirrors the chat config and the four additions on purpose: it is the independent reference of the delta.
const baseline: Config = {
  ADD_TAGS: ['iframe', 'style', 'risu-style', 'x-em', 'annotation', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'mfrac', 'msqrt'],
  ADD_ATTR: ['allow', 'allowfullscreen', 'frameborder', 'scrolling', 'risu-btn', 'risu-ctrl', 'risu-form', 'risu-trigger', 'risu-mark', 'risu-id', 'x-hl-lang', 'x-hl-text'],
}
const fourAttrs = ['risu-change-var-name', 'risu-change-var-value', 'risu-change-var-mode', 'risu-onboarding-action']

// S6 first: it needs a renderer stack that is not loaded yet, and the stack stays loaded for the rest of the file.
describe('parseOnboardingHTML with a cold renderer', () => {
  afterEach(() => setRendererLoaderForTests(null))

  it('R S6: waits for the renderer so the first render keeps its <style>', async () => {
    let release!: () => void
    const opened = new Promise<void>((resolve) => { release = resolve })
    setRendererLoaderForTests(async (): Promise<RendererModule> => {
      await opened
      return await import('../parserRender')
    })
    const pending = parseOnboardingHTML(`<style>.a{color:red}</style><p ${onboardingActionAttr}="done">x</p>`, char())
    let settled = false
    void pending.then(() => { settled = true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)
    release()
    const out = await pending
    expect(out).toContain('<style>.chattext .x-risu-a{color:red;}</style>')
    expect(out).toContain(`${onboardingActionAttr}="done"`)
  })
})

describe('onboarding attributes', () => {
  it('R S1: parseOnboardingHTML keeps the four attributes and strips script and handlers', async () => {
    const out = await parseOnboardingHTML(template, char())
    expect(out).toContain(`${onboardingVarNameAttr}="class"`)
    expect(out).toContain(`${onboardingVarValueAttr}="mage"`)
    expect(out).toContain(`${onboardingVarModeAttr}="toggle"`)
    expect(out).toContain(`${onboardingActionAttr}="done"`)
    expect(out).not.toContain('<script')
    expect(out).not.toContain('onclick')
    expect(out).toContain('Current: warrior')
  })

  it('G S5: the chat body path never keeps the attributes', () => {
    const body = `<button ${onboardingVarNameAttr}="a" ${onboardingVarValueAttr}="b" ${onboardingVarModeAttr}="toggle" ${onboardingActionAttr}="done">x</button>`
    const out = trimMarkdown(body)
    for (const name of fourAttrs) {
      expect(out).not.toContain(name)
    }
    expect(trimMarkdown(body + encodeStyle('.a{color:red;}'))).not.toContain('risu-change-var-name')
    const chat = trimPurifiersForTests()
    expect(chat.html.sanitize(body)).not.toContain('risu-onboarding-action')
  })

  it('G S2: the onboarding config is the chat config plus exactly the four attributes', () => {
    const onboarding = onboardingPurifiersForTests()
    const chat = trimPurifiersForTests()
    expect(onboarding.config.ADD_TAGS).toEqual(chat.config.ADD_TAGS)
    const delta = onboarding.config.ADD_ATTR.filter((name: string) => !chat.config.ADD_ATTR.includes(name))
    expect(delta.sort()).toEqual([...fourAttrs].sort())
    expect(chat.config.ADD_ATTR.filter((name: string) => !onboarding.config.ADD_ATTR.includes(name))).toEqual([])
    expect([...chat.config.ADD_ATTR, ...fourAttrs].sort()).toEqual([...onboarding.config.ADD_ATTR].sort())
    const chatConfig: Record<string, unknown> = { ...chat.config }
    const onboardingConfig: Record<string, unknown> = { ...onboarding.config }
    const chatDomConfig: Record<string, unknown> = { ...chat.domConfig }
    const onboardingDomConfig: Record<string, unknown> = { ...onboarding.domConfig }
    expect(Object.keys(onboardingConfig).sort()).toEqual(Object.keys(chatConfig).sort())
    expect(Object.keys(onboardingDomConfig).sort()).toEqual(Object.keys(chatDomConfig).sort())
    for (const key of Object.keys(chatConfig).filter((name) => name !== 'ADD_ATTR')) {
      expect(onboardingConfig[key]).toEqual(chatConfig[key])
    }
    for (const key of Object.keys(chatDomConfig).filter((name) => name !== 'ADD_ATTR')) {
      expect(onboardingDomConfig[key]).toEqual(chatDomConfig[key])
    }
    expect(onboardingDomConfig.ADD_ATTR).toEqual(onboardingConfig.ADD_ATTR)
    expect(onboarding.html).not.toBe(chat.html)
    expect(onboarding.dom).not.toBe(chat.dom)
    expect(onboarding.html).not.toBe(DOMPurify)
    expect(onboardingPurifiersForTests().html).toBe(onboarding.html)
  })
})

describe('onboarding sanitizing', () => {
  const attacks = [
    '<p onclick="alert(1)" onmouseover="a()">o</p>',
    '<script>alert(1)</script><p>after</p>',
    '<a href="javascript:alert(1)">j</a>',
    '<img src="x" onerror="alert(1)">',
    `<button ${onboardingVarNameAttr}="a" onfocus="alert(1)">b</button>`,
    `${encodeStyle('.a{color:red;}')}<script>alert(2)</script><p onclick="a()">s</p>`,
  ]

  it('G S3: strips script, handlers and javascript: on the string path and the risu-style path', async () => {
    // The corpus itself carries the vectors, so an identity sanitizer would fail these assertions.
    expect(attacks.join('')).toContain('<script')
    expect(attacks.join('')).toContain('onclick')
    expect(attacks.join('')).toContain('javascript:')
    for (const row of attacks) {
      const viaParse = await parseOnboardingHTML(row, char())
      const viaInstance = onboardingPurifiersForTests().html.sanitize(row)
      for (const out of [viaParse, viaInstance]) {
        const dom = parse(out)
        expect(dom.querySelectorAll('script').length, row).toBe(0)
        expect(out, row).not.toMatch(/\son(click|mouseover|error|focus)=/i)
        expect(out, row).not.toContain('javascript:')
      }
    }
    const styled = parse(await parseOnboardingHTML('<i>lead</i><style>.a{color:red}</style><script>alert(2)</script><p onclick=\"a()\">s</p>', char()))
    expect(styled.querySelector('style')?.textContent).toContain('color:red')
    expect(styled.querySelector('p')?.hasAttribute('onclick')).toBe(false)
  })

  const rows = [
    '<ul><li>a</li></ul><a href="https://e.example/">l</a><a href="/rel">r</a>',
    '<img src="https://e.example/a.png"><img src="blob:abc" loading="eager">',
    '<iframe src="https://evil.example/a"></iframe><iframe src="https://www.youtube.com/embed/abc"></iframe>',
    '<p class="hljs-a c">t</p><button risu-btn="go" risu-id="i">g</button>',
    `<button ${onboardingVarNameAttr}="a" ${onboardingVarValueAttr}="b" ${onboardingVarModeAttr}="toggle" ${onboardingActionAttr}="skip">x</button>`,
    '<p style="background-image:url(x);color:red">s</p>',
    `lead${encodeStyle('.k{color:blue;}')}<p>first</p>`,
  ]
  const config = { ...baseline, ADD_ATTR: [...(baseline.ADD_ATTR as string[]), ...fourAttrs] }

  it('G S4: the onboarding instances equal the default instance with the same config, hideAllImages both ways', () => {
    for (const hide of [false, true]) {
      mockState.db.hideAllImages = hide
      try {
        const a = onboardingPurifiersForTests()
        for (const row of rows) {
          expect(a.html.sanitize(row), row).toBe(DOMPurify.sanitize(row, config))
          const viaDom = (a.dom.sanitize(row, a.domConfig) as HTMLElement).innerHTML
          const base = (DOMPurify.sanitize(row, { ...config, RETURN_DOM: true }) as HTMLElement).innerHTML
          expect(viaDom, row).toBe(base)
        }
      } finally {
        mockState.db.hideAllImages = false
      }
    }
  })

  it('G: hideAllImages replaces image sources in onboarding output', async () => {
    mockState.db.hideAllImages = true
    try {
      const out = parse(await parseOnboardingHTML('<img src="https://e.example/a.png"><p>t</p>', char()))
      expect(out.querySelector('img')?.getAttribute('src')?.startsWith('data:image/svg+xml,')).toBe(true)
    } finally {
      mockState.db.hideAllImages = false
    }
  })
})

describe('onboarding CBS', () => {
  afterEach(() => setParseEngineHook(null))

  it('R S7: CBS goes through risuChatParser, so the engine hook sees the text', async () => {
    const seen: string[] = []
    setParseEngineHook((text) => {
      seen.push(text)
      return text.replace('{{getvar::class}}', 'hooked')
    })
    const out = await parseOnboardingHTML('<p>{{getvar::class}}</p>', char())
    expect(seen.length).toBeGreaterThan(0)
    expect(out).toContain('<p>hooked</p>')
  })

  it('G S8: live variables re-render with the legacy engine', async () => {
    expect(risuChatParser('{{getvar::class}}', { chara: char() })).toBe('warrior')
    const state = mockState.db.characters[0].chats[0].scriptstate
    state.$class = 'mage'
    try {
      const out = await parseOnboardingHTML('<span>Current: {{getvar::class}}</span>', char())
      expect(out).toContain('Current: mage')
    } finally {
      state.$class = 'warrior'
    }
  })
})
