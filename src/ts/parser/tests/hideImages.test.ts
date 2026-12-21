// @vitest-environment jsdom
// DOMPurify 3.4.8+ strips every element on happy-dom, see assetSrcSanitize.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { writable } from 'svelte/store'
import { ParseMarkdown, resetAssetsCache, trimMarkdown } from '../parser.svelte'
import {
    applyHiddenImageTheme, hiddenImageColorsFromProvider, hiddenImageDataUri, hiddenImageSrc, hiddenImageThemeKey, hideCssImageUrls, hideStyleSheetImages,
    renderHiddenImageSvg,
} from '../hideImages'
import { getFileSrc } from '../../globalApi.svelte'
import { getInlayRender } from '../../process/files/inlays'

//#region module mocks

const mockState = vi.hoisted(() => ({
  db: {
    hideAllImages: true,
    colorScheme: undefined as { darkbg?: string, darkBorderc?: string, textcolor2?: string } | undefined,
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
}))

vi.mock(
  import('../../storage/database.svelte'),
  () =>
    ({
      appVer: '1234.5.67',
      getCurrentCharacter: () => ({ image: 'avatar.png' }),
      getCurrentChat: () => ({}),
      getDatabase: () => ({ modules: [], enabledModules: [], userIcon: 'user.png' }),
    } as typeof import('../../storage/database.svelte'))
)

vi.mock(import('../../globalApi.svelte'), () => ({
  aiWatermarkingLawApplies: () => false,
  getFileSrc: vi.fn(),
  readImage: vi.fn(),
}))

vi.mock('../../process/files/inlays', () => ({ getInlayRender: vi.fn(async () => null) }))

vi.mock(import('../../stores.svelte'), () => {
  return {
    DBState: mockState,
    selIdState: {
      selId: 0,
    },
    selectedCharID: writable(0),
  } as unknown as typeof import('../../stores.svelte')
})

//#endregion

// The explicit <body> keeps a leading <style> in the body, as in trimMarkdownStyle.test.ts
const parse = (html: string) => new DOMParser().parseFromString(`<body>${html}`, 'text/html').body
const placeholderUrl = `url("${hiddenImageSrc}")`
const leaked = 'https://example.com/leak.png'
// The painted scheme comes from the registered provider when the color scheme module is loaded, else from the saved copy.
const themedUri = () => hiddenImageDataUri(hiddenImageColorsFromProvider() ?? mockState.db.colorScheme)

beforeEach(() => {
    mockState.db.hideAllImages = true
    mockState.db.colorScheme = undefined
    vi.mocked(getFileSrc).mockReset()
    vi.mocked(getFileSrc).mockResolvedValue(leaked)
    vi.mocked(getInlayRender).mockReset()
    vi.mocked(getInlayRender).mockResolvedValue(null)
})

describe('hide-all leak routes in trimMarkdown', () => {
    it.each([
        ['img src and srcset', `<img src="${leaked}" srcset="${leaked} 2x">`],
        ['img with srcset only', `<img srcset="${leaked} 2x">`],
        ['picture source', `<picture><source srcset="${leaked}"><img src="${leaked}"></picture>`],
        ['imagesrcset', `<link imagesrcset="${leaked} 1x"><p>x</p>`],
        ['video poster', `<video poster="${leaked}"></video>`],
        ['svg image href', `<svg><image href="${leaked}" width="10" height="10"></image></svg>`],
        ['svg feImage xlink:href', `<svg><filter><feImage xlink:href="${leaked}"></feImage></filter></svg>`],
        ['input type image', `<input type="image" src="${leaked}">`],
        ['table background attribute', `<table background="${leaked}"><tr><td>x</td></tr></table>`],
    ])('%s', (_name, html) => {
        expect(trimMarkdown(html)).not.toContain(leaked)
    })

    it('marks the replaced img for the placeholder size rule', () => {
        const img = parse(trimMarkdown(`<img src="${leaked}" srcset="${leaked} 2x">`)).querySelector('img')
        expect(img.hasAttribute('srcset')).toBe(false)
        expect(img.getAttribute('src')).toBe(themedUri())
        expect(img.hasAttribute('data-risu-hidden-image')).toBe(true)
        expect(img.getAttribute('alt')).toBe('')
        expect(img.getAttribute('loading')).toBe('lazy')
    })

    it.each([
        ['gradient then url', `background-image:linear-gradient(red, blue), url(${leaked})`],
        ['content url', `content:url(${leaked})`],
        ['list-style-image', `list-style-image:url(${leaked})`],
        ['escaped function name', `background:\\75 rl(${leaked});color:red`],
        ['image-set', `background-image:-webkit-image-set(url(${leaked}) 1x)`],
    ])('inline style: %s', (_name, style) => {
        const out = trimMarkdown(`<div style="${style}">x</div>`)
        expect(out).not.toContain(leaked)
    })

    it('keeps the rest of an inline style', () => {
        const body = parse(trimMarkdown(`<p style="background:\\75 rl(${leaked});color:red">a</p>`))
        expect(body.querySelector('p').getAttribute('style')).toContain('color:red')
        const quoted = parse(trimMarkdown(`<p style="content:'url(x.png)';color:red">a</p>`))
        expect(quoted.querySelector('p').getAttribute('style')).toBe(`content:'url(x.png)';color:red`)
        const unquoted = parse(trimMarkdown(`<p style="background:url(a&quot;b);color:red">a</p>`))
        expect(unquoted.querySelector('p').getAttribute('style')).toContain('color:red')
    })

    it('replaces inline style urls with the themed placeholder and keeps fragment references', () => {
        const body = parse(trimMarkdown(`<div style="background: #000 url('${leaked}') no-repeat;"></div><svg><rect style="fill:url(#g)"></rect></svg>`))
        expect(body.querySelector('div').getAttribute('style')).toContain(themedUri())
        expect(body.querySelector('rect').getAttribute('style')).toBe('fill:url(#g)')
    })

    it('replaces urls in a raw <style type> block that skipped encodeStyle', () => {
        const out = trimMarkdown(`<div>x</div><style type="text/css">.a{background:url(${leaked})}@font-face{font-family:x;src:url(x.woff2)}</style>`)
        expect(out).not.toContain(leaked)
        expect(out).toContain('url(x.woff2)')
        expect(out).toContain(themedUri())
    })

    it('keeps the transparent spacer gif', () => {
        const spacer = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
        const out = trimMarkdown(`<img src="${spacer}"><div style="background:url(${spacer})"></div>`)
        expect(parse(out).querySelector('img').getAttribute('src')).toBe(spacer)
        expect(out).toContain(spacer)
    })
})

describe('hide-all style blocks through ParseMarkdown', () => {
    const render = async (input: string) => parse(await ParseMarkdown(input, null, 'back'))

    it('replaces urls in <style> blocks', async () => {
        const body = await render(`<style>.card { background-image: url("${leaked}"); }</style><div class="card"></div>`)
        expect(body.querySelector('style').textContent).toContain(themedUri())
        expect(body.innerHTML).not.toContain(leaked)
    })

    it('keeps fonts and cursors on the parsed path', async () => {
        const body = await render(`<style>@font-face{font-family:x;src:url(x.woff2)}.a{cursor:url(c.png),auto;background:url(${leaked})}</style><p class="a">x</p>`)
        const text = body.querySelector('style').textContent
        expect(text).toContain('url(x.woff2)')
        expect(text).toContain('url(c.png)')
        expect(text).not.toContain(leaked)
    })

    it('does not serve a body decoded with hideAllImages off once it is on', async () => {
        const input = `<style>.memoflip{background:url("${leaked}")}</style><div class="memoflip">x</div>`
        mockState.db.hideAllImages = false
        const plain = await ParseMarkdown(input, null, 'back')
        expect(plain).toContain(leaked)
        mockState.db.hideAllImages = true
        const hidden = await ParseMarkdown(input, null, 'back')
        expect(hidden).not.toContain(leaked)
        mockState.db.hideAllImages = false
        expect(await ParseMarkdown(input, null, 'back')).toContain(leaked)
    })
})

describe('hideCssImageUrls', () => {
    it('replaces quoted, unquoted and nested urls', () => {
        expect(hideCssImageUrls(`background:url(${leaked}) center/cover`)).toBe(`background:${placeholderUrl} center/cover`)
        expect(hideCssImageUrls(`background-image:linear-gradient(red, blue), url('a(1).png')`)).toBe(`background-image:linear-gradient(red, blue), ${placeholderUrl}`)
        expect(hideCssImageUrls(`content:URL("data:image/png;base64,AAAA")`)).toBe(`content:${placeholderUrl}`)
    })

    it('replaces image-set as a whole', () => {
        expect(hideCssImageUrls(`background-image:-webkit-image-set("a.png" 1x, url(b.png) 2x)`)).toBe(`background-image:${placeholderUrl}`)
    })

    it('keeps fragment references', () => {
        expect(hideCssImageUrls('fill:url(#grad)')).toBe('fill:url(#grad)')
    })

    it('does not take a quote inside a comment or an unquoted url as the start of a string', () => {
        expect(hideCssImageUrls(`/* url(' */ color:red`)).toBe(`/* url(' */ color:red`)
        expect(hideCssImageUrls(`/* url(' */ background:url(${leaked});color:red`)).toBe(`/* url(' */ background:${placeholderUrl};color:red`)
        expect(hideCssImageUrls(`background:url(a"b);color:red`)).toBe(`background:${placeholderUrl};color:red`)
        expect(hideCssImageUrls(`background:url(a'b(c);color:red`)).toBe(`background:${placeholderUrl};color:red`)
        expect(hideCssImageUrls(`background:-webkit-image-set(url(a"b) 1x);color:red`)).toBe(`background:${placeholderUrl};color:red`)
    })

    it('leaves url( inside CSS strings alone', () => {
        expect(hideCssImageUrls(`content:'url(x.png)'`)).toBe(`content:'url(x.png)'`)
        expect(hideCssImageUrls(`content:"url(x.png)";background:url(${leaked})`)).toBe(`content:"url(x.png)";background:${placeholderUrl}`)
        expect(hideCssImageUrls(`content:"a\\"url(x.png)"`)).toBe(`content:"a\\"url(x.png)"`)
    })

    it('reads escaped function names the way CSS does', () => {
        // each of these is url( to the browser
        for(const name of ['\\url', 'u\\rl', '\\75 rl', '\\000075rl', '\\55 RL', 'u\\72\\6c']){
            expect(hideCssImageUrls(`background:${name}(${leaked});color:red`)).toBe(`background:${placeholderUrl};color:red`)
        }
        expect(hideCssImageUrls(`background-image:\\69mage-set("a.png" 1x)`)).toBe(`background-image:${placeholderUrl}`)
        expect(hideCssImageUrls(`background-image:-webkit-image-\\73 et("a.png" 1x)`)).toBe(`background-image:${placeholderUrl}`)
    })

    it('scans the argument of an escaped url( as an unquoted url', () => {
        expect(hideCssImageUrls(`background:\\url(a/*b);background-image:url(${leaked})`)).toBe(`background:${placeholderUrl};background-image:${placeholderUrl}`)
        expect(hideCssImageUrls(`background:image-set(\\url(a/*b) 1x);color:red`)).toBe(`background:${placeholderUrl};color:red`)
    })

    it('leaves names that only contain an escaped url alone', () => {
        // myurl( and 1url( are other functions, and 2url is a dimension
        const values = [`background:my\\75 rl(${leaked})`, `background:\\31 url(${leaked})`, `width:2\\75 rl(${leaked})`, `content:"\\75 rl(${leaked})"`]
        for(const value of values){
            expect(hideCssImageUrls(value)).toBe(value)
        }
    })
})

describe('hideStyleSheetImages', () => {
    it('keeps fonts and imports and hides the rest, cursors included', () => {
        const out = hideStyleSheetImages(`@import url("a.css");@font-face{font-family:x;src:url(x.woff2)}.a{cursor:url(c.png),auto;background:url(${leaked})}`)
        expect(out).toContain('@import url("a.css");')
        expect(out).toContain('src:url(x.woff2)')
        expect(out).not.toContain('c.png')
        expect(out).not.toContain(leaked)
    })

    it('keeps fonts and imports when the sheet is cut off', () => {
        const out = hideStyleSheetImages(`@import url("a.css");@font-face{font-family:x;src:url(x.woff2)}.a{background:url(${leaked})`)
        expect(out).toContain('@import url("a.css");')
        expect(out).toContain('src:url(x.woff2)')
        expect(out).not.toContain(leaked)
    })

    it('does not let braces, quotes or comments inside an unquoted url shield urls', () => {
        const preludes = ['@import url(a{.css);', '@import url(a"b.css);', '@import url(a/*.css);', '@font-face{src:url(a}b.woff)}']
        for(const prelude of preludes){
            const out = hideStyleSheetImages(`${prelude}.a{background:url(${leaked})}.b{content:"}";color:blue`)
            expect(out.startsWith(prelude)).toBe(true)
            expect(out).not.toContain(leaked)
        }
    })

    it('does not let a quoted @import shield urls', () => {
        const out = hideStyleSheetImages(`.a{content:"@import";background:url(${leaked})`)
        expect(out).toContain('content:"@import"')
        expect(out).not.toContain(leaked)
    })

    it('does not drop later rules over a stray quote or a url in a string', () => {
        const sheets = [
            `.a{/* url(' */color:red}.b{background:url(${leaked})}.c{color:blue`,
            `.a{background:url(a"b)}.b{background:url(${leaked})}.c{color:blue`,
            `.a{content:'url(${leaked})'}.b{background:url(${leaked})}.c{color:blue`,
        ]
        for(const sheet of sheets){
            const out = hideStyleSheetImages(sheet)
            expect(out).toContain(`.b{background:${placeholderUrl}}`)
            expect(out.endsWith('.c{color:blue')).toBe(true)
        }
        expect(hideStyleSheetImages(sheets[0])).toContain(`.a{/* url(' */color:red}`)
        expect(hideStyleSheetImages(sheets[2])).toContain(`.a{content:'url(${leaked})'}`)
    })

    it('hides escaped urls', () => {
        expect(hideStyleSheetImages(`.a{background:\\75 rl(${leaked})}`)).not.toContain(leaked)
        const unparsed = hideStyleSheetImages(`.a{background:\\url(a/*b)}.b{background:u\\rl(${leaked})}.c{color:blue`)
        expect(unparsed).toContain(`.a{background:${placeholderUrl}}.b{background:${placeholderUrl}}`)
        expect(unparsed.endsWith('.c{color:blue')).toBe(true)
    })

    it('returns sheets with escapes but no image function as they are', () => {
        const sheet = `.a::before { content: "\\201C"; }\n.b {}\n.c { font-family: \\75 rl; }`
        expect(hideStyleSheetImages(sheet)).toBe(sheet)
    })

    it('reaches into nested at-rules and keyframes', () => {
        const out = hideStyleSheetImages(`@media (min-width:1px){.a{background:url(${leaked})}}@keyframes k{from{background:url(${leaked})}}`)
        expect(out).not.toContain(leaked)
    })
})

describe('ParseMarkdown with hideAllImages', () => {
    const render = async (input: string) => parse(await ParseMarkdown(input, null, 'back'))

    it('replaces img sources and drops srcset', async () => {
        const body = await render(`<img src="${leaked}" srcset="${leaked} 2x">`)
        const img = body.querySelector('img')
        expect(img.getAttribute('src')).toBe(themedUri())
        expect(img.hasAttribute('srcset')).toBe(false)
        expect(img.hasAttribute('data-risu-hidden-image')).toBe(true)
    })

    it('keeps the plain placeholder path in pretranslate output', async () => {
        // pretranslate output is the translation input and cache key
        const out = await ParseMarkdown(`<img src="${leaked}">`, null, 'pretranslate')
        expect(parse(out).querySelector('img').getAttribute('src')).toBe(hiddenImageSrc)
        expect(out).not.toContain('data:image/svg+xml')
        // the display pass themes it
        expect(parse(trimMarkdown(out)).querySelector('img').getAttribute('src')).toBe(themedUri())
    })

    it('replaces svg images and video posters', async () => {
        const body = await render(`<svg><image href="${leaked}" width="10" height="10"></image></svg><video poster="${leaked}"></video>`)
        expect(body.innerHTML).not.toContain(leaked)
    })
})

describe('asset and inlay placeholders under hideAllImages', () => {
    const makeChar = (additionalAssets: string[][], emotionImages: string[][] = []) => ({
        type: 'character',
        chaId: 'char-hide-images',
        additionalAssets,
        emotionImages,
        customscript: [],
        image: 'avatar.png',
    } as unknown as Parameters<typeof ParseMarkdown>[1])

    const withChar = async (input: string) => {
        const char = makeChar([['fox', 'assets/fox.png', 'png']], [['happy', 'assets/happy.png']])
        resetAssetsCache((char as { additionalAssets: string[][] }).additionalAssets, (char as { emotionImages: string[][] }).emotionImages, [])
        return ParseMarkdown(input, char, 'back')
    }

    it.each(['img', 'asset', 'emotion'])('{{%s}} becomes a placeholder img', async (type) => {
        const name = type === 'emotion' ? 'happy' : 'fox'
        const out = await withChar(`{{${type}::${name}}}`)
        expect(out).not.toContain(leaked)
        const img = parse(out).querySelector('img')
        expect(img.getAttribute('src')).toBe(themedUri())
        expect(img.getAttribute('alt')).toBe('')
        expect(img.hasAttribute('data-risu-hidden-image')).toBe(true)
    })

    it('{{image}} becomes a wrapped placeholder img', async () => {
        const out = await withChar('{{image::fox}}')
        const body = parse(out)
        expect(body.querySelector('.x-risu-risu-inlay-image img').getAttribute('src')).toBe(themedUri())
        expect(out).not.toContain(leaked)
    })

    it('{{raw}} and {{path}} give the placeholder path to src and css urls', async () => {
        const out = await withChar('<img src="{{raw::fox}}"><div style="background:url({{path::fox}})"></div>')
        expect(out).not.toContain(leaked)
        const body = parse(out)
        expect(body.querySelector('img').getAttribute('src')).toBe(themedUri())
        expect(body.querySelector('div').getAttribute('style')).toContain(themedUri())
    })

    it('{{bg}} gives nothing', async () => {
        const out = await withChar('a{{bg::fox}}b')
        expect(out).not.toContain(leaked)
        expect(parse(out).textContent.trim()).toBe('ab')
    })

    it.each(['char', 'user'])('{{source::%s}} does not resolve the avatar', async (who) => {
        mockState.db.hideAllImages = false
        const open = await withChar(`<img src="{{source::${who}}}">`)
        // the same input reaches the avatar lookup when images are shown
        expect(open).toContain(leaked)
        mockState.db.hideAllImages = true
        const out = await withChar(`<img src="{{source::${who}}}">`)
        expect(out).not.toContain(leaked)
        expect(parse(out).querySelector('img').getAttribute('src')).toBe(themedUri())
        // outside an img the element hook cannot mask the avatar url, so only the asset switch hides it
        const text = await withChar(`a {{source::${who}}} b`)
        expect(text).not.toContain(leaked)
    })

    it.each(['inlay', 'inlayed'])('{{%s}} images become a placeholder img', async (kind) => {
        vi.mocked(getInlayRender).mockResolvedValue({ type: 'image', url: leaked } as Awaited<ReturnType<typeof getInlayRender>>)
        const out = await ParseMarkdown(`before {{${kind}::abc}} after`, null, 'back')
        expect(out).not.toContain(leaked)
        const img = parse(out).querySelector('img')
        expect(img.getAttribute('src')).toBe(themedUri())
        if(kind === 'inlayed'){
            expect(img.parentElement.className).toContain('risu-inlay-image')
        }
    })
})

describe('hidden image theming', () => {
    it('draws the placeholder in the given scheme colors', () => {
        const svg = renderHiddenImageSvg({ darkbg: '#123456', darkBorderc: 'rgb(1, 2, 3)', textcolor2: 'red' })
        expect(svg).toContain('fill="#123456"')
        expect(svg).toContain('stroke="rgb(1, 2, 3)"')
        expect(svg).toContain('stroke="red"')
    })

    it('falls back on values that are not plain colors', () => {
        const svg = renderHiddenImageSvg({ darkbg: '"/><script>alert(1)</script>' })
        expect(svg).not.toContain('script')
        expect(svg).toContain('fill="#21222c"')
        expect(hiddenImageThemeKey({ darkbg: '"/><script>' })).toBe(hiddenImageThemeKey({}))
    })

    it('paints trimMarkdown output in the saved scheme and follows a scheme change', () => {
        mockState.db.colorScheme = { darkbg: '#123456' }
        const first = parse(trimMarkdown(`<img src="${leaked}">`)).querySelector('img').getAttribute('src')
        expect(decodeURIComponent(first)).toContain('#123456')
        mockState.db.colorScheme = { darkbg: '#654321' }
        const second = parse(trimMarkdown(`<img src="${leaked}">`)).querySelector('img').getAttribute('src')
        expect(decodeURIComponent(second)).toContain('#654321')
    })

    it('leaves links and text that only contain the path alone', () => {
        const cases = [
            `<a href="https://cdn.example${hiddenImageSrc}">https://cdn.example${hiddenImageSrc}</a>`,
            `<p>${hiddenImageSrc}</p>`,
            `<p>url("${hiddenImageSrc}") src="${hiddenImageSrc}"</p>`,
            `<a href="https://x.example/?image=&quot;${hiddenImageSrc}&quot;">x</a>`,
        ]
        for(const html of cases){
            const out = trimMarkdown(html)
            expect(out).not.toContain('data:image/svg+xml')
            expect(parse(out).innerHTML).toBe(parse(trimMarkdown(html, { themeHiddenImages: false })).innerHTML)
        }
    })

    it('themes every css url form that references the placeholder', () => {
        const forms = [
            `url('${hiddenImageSrc}')`,
            `url(${hiddenImageSrc})`,
            `URL( "${hiddenImageSrc}" )`,
        ]
        for(const form of forms){
            const attr = form.replaceAll('"', '&quot;')
            const body = parse(trimMarkdown(`<div style="background:${attr}"></div><style>.a{background:${form}}</style>`))
            expect(body.querySelector('div').getAttribute('style')).toContain(themedUri())
            expect(body.querySelector('style').textContent).toContain(themedUri())
            expect(body.innerHTML).not.toContain(`${hiddenImageSrc}`)
        }
    })

    it('themes only real css urls, not ones in strings or comments', () => {
        const root = parse(`<div style="/* url(' */ background:url(${hiddenImageSrc});color:red"></div><p style="content:'url(${hiddenImageSrc})'"></p><style>.a{content:"url(${hiddenImageSrc})"}/* url(" */.b{background:url(${hiddenImageSrc})}.c{color:red}</style>`)
        applyHiddenImageTheme(root)
        const uri = hiddenImageDataUri()
        expect(root.querySelector('div').getAttribute('style')).toBe(`/* url(' */ background:url("${uri}");color:red`)
        expect(root.querySelector('p').getAttribute('style')).toBe(`content:'url(${hiddenImageSrc})'`)
        expect(root.querySelector('style').textContent).toBe(`.a{content:"url(${hiddenImageSrc})"}/* url(" */.b{background:url("${uri}")}.c{color:red}`)
    })

    it('does not theme anything while hideAllImages is off', () => {
        mockState.db.hideAllImages = false
        const out = trimMarkdown(`<p>${hiddenImageSrc}</p><img src="${hiddenImageSrc}">`)
        expect(out).not.toContain('data:image/svg+xml')
        const body = parse(out)
        expect(body.querySelector('p').textContent).toBe(hiddenImageSrc)
        expect(body.querySelector('img').getAttribute('src')).toBe(hiddenImageSrc)
    })

    it('leaves output unchanged while hideAllImages is off', () => {
        mockState.db.hideAllImages = false
        const html = `<img src="${leaked}" srcset="${leaked} 2x"><div style="background:url(${leaked})"></div>`
        const body = parse(trimMarkdown(html))
        expect(body.querySelector('img').getAttribute('src')).toBe(leaked)
        expect(body.querySelector('img').getAttribute('srcset')).toBe(`${leaked} 2x`)
        expect(body.querySelector('img').getAttribute('loading')).toBe('lazy')
        expect(body.querySelector('div').getAttribute('style')).toContain(leaked)
    })

    it('swaps the placeholder in image attributes, style attributes and style text', () => {
        const root = parse(`<img src="${hiddenImageSrc}"><video poster="${hiddenImageSrc}"></video><svg><image href="${hiddenImageSrc}"></image></svg><div style="background:url(&quot;${hiddenImageSrc}&quot;)"></div><style>.a{background:url("${hiddenImageSrc}")}</style>`)
        applyHiddenImageTheme(root, { darkbg: '#abcdef' })
        expect(root.innerHTML).not.toContain(hiddenImageSrc)
        const src = root.querySelector('img').getAttribute('src')
        expect(src.startsWith('data:image/svg+xml,')).toBe(true)
        expect(decodeURIComponent(src)).toContain('#abcdef')
        expect(root.querySelector('video').getAttribute('poster')).toBe(src)
        expect(root.querySelector('image').getAttribute('href')).toBe(src)
        expect(root.querySelector('div').getAttribute('style')).toContain(src)
        expect(root.querySelector('style').textContent).toContain(src)
    })

    it('re-sanitizing themed output gives the same output', () => {
        const once = trimMarkdown(`<img src="${leaked}"><div style="background:url(${leaked})"></div>`)
        expect(trimMarkdown(once)).toBe(once)
    })
})
