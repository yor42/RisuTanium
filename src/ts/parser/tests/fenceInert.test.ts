// @vitest-environment jsdom
/**
 * Fenced code and `{{codeblock}}` placeholders through the REAL `ParseMarkdown`,
 * `postTranslationParse`, `trimMarkdown` and `risuChatParser`: text inside a fence
 * (or a typed or CBS placeholder) is shown as escaped code and never becomes markup,
 * whatever the body, the info string or the `$` patterns it holds. Only the stores,
 * the file/asset layer, the module list and the inlay lookup are stand-ins.
 *
 * Sanitized-markup assertions run under jsdom with the real DOMPurify (MC-239).
 * Every render also asserts that no internal fence marker leaks into the returned
 * string. Class legend: `reproducer` fails on the unfixed renderer for the stated
 * defect; `guard` passes before and after; `diagnostic` pins an internal mechanism.
 * T-G compares against output captured from the renderer before the change
 * (`fixtures/fenceRender.golden.json`, base recorded in the fixture).
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { COLD_TRANSFORM_HOOK_MS } from '../../tests/coldTransform.test-helpers'

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = { db: { characters: [], hideAllImages: false } as Record<string, unknown> }
    return {
        DBState: state,
        selIdState: { selId: -1 },
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({}),
    }
})

vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async () => '',
    readImage: vi.fn(),
    saveAsset: vi.fn(),
}))

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    getModuleLorebooks: () => [],
    getModules: () => [],
    moduleUpdate: () => {},
}))

vi.mock('src/ts/process/files/inlays', () => ({ getInlayRender: vi.fn(async () => null) }))

let parser: typeof import('../parser.svelte')
let stores: typeof import('src/ts/stores.svelte')

// The parser's graph is slow to transform cold; this hook pays that before any test starts.
beforeAll(async () => {
    parser = await import('../parser.svelte')
    stores = await import('src/ts/stores.svelte')
}, COLD_TRANSFORM_HOOK_MS)

interface Rendered {
    notrim: string
    sanitized: string
}

interface GoldenRow extends Rendered {
    id: string
    input: string
    cbs: boolean
}

function fragment(html: string): DocumentFragment {
    const template = document.createElement('template')
    template.innerHTML = html
    return template.content
}

function host(html: string): HTMLElement {
    const element = document.createElement('div')
    element.innerHTML = html
    return element
}

// The internal fence markers are consumed before the string is returned.
function expectNoMarkers(notrim: string): void {
    expect(notrim).not.toContain('risu-fence-start:')
    expect(notrim).not.toContain('risu-fence-end:')
}

async function render(source: string, { markers = true } = {}): Promise<Rendered> {
    const notrim = await parser.ParseMarkdown(source, null, 'notrim')
    if (markers) {
        expectNoMarkers(notrim)
    }
    return { notrim, sanitized: parser.trimMarkdown(notrim) }
}

function cbsThenRender(source: string): Promise<Rendered> {
    return render(parser.risuChatParser(source, { chatID: -1 }))
}

const CODE_ELEMENTS = 'pre, code, [class*="risu-error"]'

function codeText(root: ParentNode): string {
    return Array.from(root.querySelectorAll(CODE_ELEMENTS)).map((element) => element.textContent).join('|')
}

// Inertness: neither the pre-sanitize string nor the sanitized string yields the element,
// and the payload text is shown inside a code element.
function expectInert(rendered: Rendered, selector: string, payload: string): void {
    expect(fragment(rendered.notrim).querySelector(selector), 'notrim').toBeNull()
    expect(host(rendered.sanitized).querySelector(selector), 'sanitized').toBeNull()
    expect(codeText(fragment(rendered.notrim)), 'notrim code text').toContain(payload)
    expect(codeText(host(rendered.sanitized)), 'sanitized code text').toContain(payload)
}

function loadGolden(): { baseSha: string, rows: GoldenRow[] } {
    const file = path.join(process.cwd(), 'src/ts/parser/tests/fixtures/fenceRender.golden.json')
    return JSON.parse(readFileSync(file, 'utf8'))
}

describe('sanitizer control', () => {
    test('T-S0 guard: the live sanitizer keeps img and drops handlers and script', () => {
        const dirty = '<img src=https://a.invalid/s onerror=x><script>y</script>'
        expect(fragment(dirty).querySelector('script')).not.toBeNull()
        expect(fragment(dirty).querySelector('img')?.hasAttribute('onerror')).toBe(true)
        const clean = host(parser.trimMarkdown(dirty))
        expect(clean.querySelector('img')).not.toBeNull()
        expect(clean.querySelector('img')?.hasAttribute('onerror')).toBe(false)
        expect(clean.querySelector('script')).toBeNull()
    })
})

describe('a fence body is escaped text', () => {
    test.each(['json', 'js', 'zz', 'risuerror'])('T-B1 reproducer: a %s fence body with text before a closing placeholder tag and an img shows as text', async (lang) => {
        const payload = 'x</pre-hljs-placeholder><img src=https://a.invalid/b>'
        const rendered = await render('```' + lang + '\n' + payload + '\n```\n')
        expectInert(rendered, 'img', 'x</pre-hljs-placeholder><img src=https://a.invalid/b>')
    })

    test.each(['json', 'js', 'zz', 'risuerror'])('T-B1b guard: a %s fence body that starts with a closing placeholder tag and an img shows as text', async (lang) => {
        const payload = '</pre-hljs-placeholder><img src=https://a.invalid/b>'
        const rendered = await render('```' + lang + '\n' + payload + '\n```\n')
        expectInert(rendered, 'img', payload)
    })

    test('T-D1 reproducer: a json body starting with the replace pattern $& leaves no img', async () => {
        const rendered = await render('```json\n$&<img src=https://a.invalid/d>\n```\n')
        expectInert(rendered, 'img', '$&<img src=https://a.invalid/d>')
    })

    test("T-D2 reproducer: a $' body in an unknown-language fence does not copy a later fence's raw body", async () => {
        const rendered = await render("```zz\n$'\n```\n\n```js\n<img src=https://a.invalid/d2>\n```\n")
        expectInert(rendered, 'img', "$'")
        expect(codeText(host(rendered.sanitized))).toContain('<img src=https://a.invalid/d2>')
    })

    test('T-D3 reproducer: {{codeblock::js::a $& b}} shows its body once, not a spliced placeholder', async () => {
        const rendered = await cbsThenRender('{{codeblock::js::a $& b}}')
        const code = host(rendered.sanitized).querySelector('pre code')
        expect(code?.textContent).toBe('a $&amp; b')
        expect(fragment(rendered.notrim).querySelector('code')?.textContent).toBe('a $&amp; b')
    })

    test('T-D4 reproducer: a $` in code does not copy the text before the block', async () => {
        const backtick = await render('lead text\n\n```txt\na $` b\n```\n')
        expect(host(backtick.sanitized).querySelector('pre code')?.textContent).toBe('a $` b\n')
    })

    test('T-D4 reproducer: $$ in code displays literally', async () => {
        const dollars = await render('```bash\necho $$\n```\n')
        expect(host(dollars.sanitized).querySelector('pre code')?.textContent).toBe('echo $$\n')
    })

    test.each([
        ['an attribute-closing info', '```x"><img/src=https://a.invalid/c>\nbody\n```\n'],
        ['a closing-tag info', '```</pre-hljs-placeholder><img/src=https://a.invalid/c2>\nbody\n```\n'],
    ])('T-C1 guard: %s creates no element', async (_name, source) => {
        const rendered = await render(source)
        expect(fragment(rendered.notrim).querySelector('img')).toBeNull()
        expect(host(rendered.sanitized).querySelector('img')).toBeNull()
        expect(codeText(host(rendered.sanitized))).toContain('body')
    })

    test.each([
        ['an attribute-closing info', '```x"><img/src=https://a.invalid/c>\nbody\n```\n'],
        ['a closing-tag info', '```</pre-hljs-placeholder><img/src=https://a.invalid/c2>\nbody\n```\n'],
    ])('T-C1b reproducer: %s is never echoed into the output', async (_name, source) => {
        const rendered = await render(source)
        expect(rendered.notrim).not.toContain('a.invalid/c')
        expect(rendered.sanitized).not.toContain('a.invalid/c')
    })

    test('T-O1 reproducer: a literal opener outside a fence cannot reach the closing tag inside one', async () => {
        const rendered = await render('<pre-hljs-placeholder lang="js">\n\n```json\n</pre-hljs-placeholder><img src=https://a.invalid/o>\n```\n')
        expect(fragment(rendered.notrim).querySelector('img')).toBeNull()
        expect(host(rendered.sanitized).querySelector('img')).toBeNull()
        expect(codeText(host(rendered.sanitized))).toContain('<img src=https://a.invalid/o>')
    })

    test('T-P1 reproducer: postTranslationParse keeps a fence body inert', async () => {
        const notrim = await parser.postTranslationParse('```json\nx</pre-hljs-placeholder><img src=https://a.invalid/p>\n```\n')
        expectNoMarkers(notrim)
        const rendered = { notrim, sanitized: parser.trimMarkdown(notrim) }
        expectInert(rendered, 'img', '<img src=https://a.invalid/p>')
    })
})

describe('fence info and language names', () => {
    test.each(['j$s', 'a/b', "js'x", 'c++'])('T-V1 guard: info %s renders a plain escaped code block', async (info) => {
        const rendered = await render('```' + info + '\na < b\n```\n')
        expect(rendered.notrim).toContain('<pre><code>a &lt; b\n</code></pre>')
        expect(rendered.notrim).not.toContain('x-hl-lang')
    })

    test('T-V2 reproducer: a CBS lang with an injected attribute renders like an unknown language', async () => {
        const injected = await cbsThenRender('{{codeblock::js" x="y::a<b}}')
        const unknown = await cbsThenRender('{{codeblock::zz::a<b}}')
        expect(injected.notrim).not.toContain('x-hl-lang')
        expect(injected.notrim).toBe(unknown.notrim)
        expect(injected.sanitized).toBe(unknown.sanitized)
    })

    test('T-V2 reproducer: a typed placeholder with an injected attribute renders like an unknown language', async () => {
        const injected = await render('<pre-hljs-placeholder lang="js" x="y">a</pre-hljs-placeholder>')
        const unknown = await render('<pre-hljs-placeholder lang="zz">a</pre-hljs-placeholder>')
        expect(injected.notrim).not.toContain('x-hl-lang')
        expect(injected.notrim).toBe(unknown.notrim)
        expect(injected.sanitized).toBe(unknown.sanitized)
    })

    test('T-V4 reproducer: a typed lang attribute holding a newline renders as an escaped plain block', async () => {
        const rendered = await render('<pre-hljs-placeholder lang="j\ns"><img src=https://a.invalid/n></pre-hljs-placeholder>')
        expect(fragment(rendered.notrim).querySelector('img')).toBeNull()
        expect(host(rendered.sanitized).querySelector('img')).toBeNull()
        expect(host(rendered.sanitized).querySelector('pre code')?.textContent).toBe('<img src=https://a.invalid/n>')
        expect(rendered.notrim).not.toContain('x-hl-lang')
    })
})

describe('empty bodies', () => {
    test('T-E1 reproducer: empty js, zz and risuerror fences render their element with no code', async () => {
        const js = await render('```js\n```\n')
        expect(js.notrim).toContain('<pre class="hljs" x-hl-lang="js"><code></code></pre>')
        expect(host(js.sanitized).querySelector('pre.hljs code')?.textContent).toBe('')
        const zz = await render('```zz\n```\n')
        expect(zz.notrim).toContain('<pre><code></code></pre>')
        expect(host(zz.sanitized).querySelector('pre code')).not.toBeNull()
        const error = await render('```risuerror\n```\n')
        expect(error.notrim).toContain(`<div class="risu-error"><h1>${language.error}</h1></div>`)
        expect(host(error.sanitized).querySelector('[class*="risu-error"]')).not.toBeNull()
    })

    test('T-E2 reproducer: an empty js fence before a js fence does not glue the two', async () => {
        const rendered = await render('```js\n```\n\n```js\nb\n```\n')
        const blocks = Array.from(host(rendered.sanitized).querySelectorAll('pre'))
        expect(blocks).toHaveLength(2)
        expect(blocks[0].textContent).toBe('')
        expect(blocks[1].textContent?.trim()).toBe('b')
        expect(rendered.sanitized).not.toContain('pre-hljs-placeholder')
    })

    test('T-E3 reproducer: an empty {{codeblock::js::}} before a js fence leaves one block showing only b', async () => {
        const rendered = await cbsThenRender('{{codeblock::js::}}\n\n```js\nb\n```\n')
        const blocks = Array.from(host(rendered.sanitized).querySelectorAll('pre'))
        expect(blocks).toHaveLength(1)
        expect(blocks[0].textContent?.trim()).toBe('b')
        expect(host(rendered.sanitized).textContent).not.toContain('pre-hljs-placeholder')
        expect(fragment(rendered.notrim).textContent).not.toContain('pre-hljs-placeholder')
    })
})

describe('typed placeholders', () => {
    test.each(['js', 'zz'])('T-T1 guard: a typed %s placeholder with an img body shows the body as text', async (lang) => {
        const rendered = await render(`<pre-hljs-placeholder lang="${lang}"><img src=https://a.invalid/t></pre-hljs-placeholder>`)
        expectInert(rendered, 'img', '<img src=https://a.invalid/t>')
    })

    test('T-T2 guard: text after an early closer renders as on the unfixed renderer and stays outside the code block', async () => {
        const golden = loadGolden().rows.find((row) => row.id === 'typed:X')!
        const rendered = await render(golden.input)
        expect(rendered.notrim).toBe(golden.notrim)
        expect(rendered.sanitized).toBe(golden.sanitized)
        const dom = host(rendered.sanitized)
        const trailing = dom.querySelector('b#t')
        expect(trailing).not.toBeNull()
        expect(trailing?.closest('pre')).toBeNull()
        expect(dom.querySelector('pre code')?.textContent).toBe('a')
    })

    test('T-N1 reproducer: a CBS body holding a fence with a language leaks no placeholder text', async () => {
        const plain = await cbsThenRender('{{codeblock::md::x\n```js\ny\n```\nz}}')
        expect(host(plain.sanitized).textContent).not.toContain('pre-hljs-placeholder')
        expect(fragment(plain.notrim).textContent).not.toContain('pre-hljs-placeholder')
    })

    test('T-N1b guard: a CBS body holding a fence with a language creates no element from its body', async () => {
        const plain = await cbsThenRender('{{codeblock::md::x\n```js\ny\n```\nz}}')
        const allowed = new Set(['P', 'PRE', 'CODE', 'SPAN', 'BR'])
        for (const element of Array.from(host(plain.sanitized).querySelectorAll('*'))) {
            expect(allowed.has(element.tagName), element.tagName).toBe(true)
        }
        const attack = await cbsThenRender('{{codeblock::md::x\n```js\n<img src=https://a.invalid/n1>\n```\nz}}')
        expect(fragment(attack.notrim).querySelector('img')).toBeNull()
        expect(host(attack.sanitized).querySelector('img')).toBeNull()
    })
})

describe('custom quotes', () => {
    // The mocked store holds a plain object, so the settings under test are set by key.
    const settings = () => stores.DBState.db as unknown as Record<string, unknown>

    afterEach(() => {
        for (const key of ['customQuotes', 'customQuotesData', 'unformatQuotes', 'blockquoteStyling']) {
            delete settings()[key]
        }
    })

    test('T-Q1 guard: a quote replacement holding $\' cannot duplicate a fence span into raw markup', async () => {
        Object.assign(settings(), {
            customQuotes: true,
            customQuotesData: ["$'", '”', '‘', '’'],
            unformatQuotes: false,
            blockquoteStyling: false,
        })
        const rendered = await render('"a" b\n\n```js\n<img src=https://a.invalid/q>\n```\n', { markers: false })
        expect(fragment(rendered.notrim).querySelector('img'), 'notrim').toBeNull()
        expect(host(rendered.sanitized).querySelector('img'), 'sanitized').toBeNull()    })
})

describe('fence pass details', () => {
    test('T-W1 diagnostic: each render with a language fence draws a fresh 16-byte nonce that never reaches the output', async () => {
        const spy = vi.spyOn(globalThis.crypto, 'getRandomValues')
        try {
            const outputs: string[] = []
            const counts: number[] = []
            for (const body of ['one', 'two']) {
                outputs.push((await render('```js\n' + body + '\n```\n')).notrim)
                counts.push(spy.mock.calls.length)
            }
            expect(counts[0]).toBeGreaterThan(0)
            expect(counts[1]).toBeGreaterThan(counts[0])
            const nonces = spy.mock.calls
                .map(([array]) => array)
                .filter((array): array is Uint8Array => array instanceof Uint8Array && array.byteLength === 16)
            expect(nonces.length).toBeGreaterThanOrEqual(2)
            for (const array of nonces) {
                const hex = Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('')
                for (const output of outputs) {
                    expect(output).not.toContain(hex)
                }
            }
        } finally {
            spy.mockRestore()
        }
    })
})

describe('output of ordinary input is unchanged', () => {
    const golden = loadGolden()

    test('T-G guard: the fixture was captured on the unmodified base', () => {
        expect(golden.baseSha).toBe('2558dcc5cbee200abd803516a0ebe6ec7ec7d999')
        expect(golden.rows.length).toBeGreaterThan(70)
    })

    test.each(golden.rows.map((row) => [row.id, row] as const))('T-G guard: %s renders as on base', async (_id, row) => {
        const rendered = row.cbs ? await cbsThenRender(row.input) : await render(row.input)
        expect(rendered.notrim).toBe(row.notrim)
        expect(rendered.sanitized).toBe(row.sanitized)
    })
})
