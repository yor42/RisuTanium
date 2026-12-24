// @vitest-environment node
/**
 * The background markup classifier: a pure presence scan of the raw text and its decoded variants. Every expected set is
 * what the rule table lists for the literal tool-argument text; nothing here renders or runs the text. Over-listing rows
 * document what the maintainer accepted (MC-15890, MC-15894).
 */
import { describe, expect, test } from 'vitest'

import { classifyBackground, type MarkupClass } from '../irisMarkup'

const HEX = (text: string): string => Buffer.from(text).toString('hex')
const YT = '<iframe src="https://www.youtube.com/embed/x"></iframe>'
const BS = '\\'

type Row = [id: string, text: string, expected: MarkupClass[]]

function check(rows: Row[]): void {
    for (const [id, text, expected] of rows) {
        test(id, () => {
            expect(classifyBackground(text)).toEqual(expected)
        })
    }
}

describe('T1 one fixture per class', () => {
    check([
        ['script tag', '<script>x</script>', ['script']],
        ['event handler', '<img src="a.png" onerror="x()">', ['script']],
        ['script scheme with a stripped character', '<a href="java\tscript:x">y</a>', ['script']],
        ['embed', '<iframe></iframe>', ['embed']],
        ['form', '<form></form>', ['form']],
        ['form action', '<button action = "x">', ['form']],
        ['style attribute gives the style line only', '<div style="color:red">', ['style']],
        ['address', '<img src="https://h.invalid/a.png">', ['address']],
        ['encoded style also lists style and cbs', '<risu-style>' + HEX('.a{}') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['cbs macro', '{{user}}', ['cbs']],
        ['cbs block', '{#if 1}x{/if}', ['cbs']],
        ['cbs role tag', '<user>', ['cbs']],
        ['a plain element', '<div>', []],
        ['a plain background', '<div class="bg"><p>Hello</p></div>', []],
    ])

    test('every class together is listed in table order', () => {
        const text = '<script>x</script><iframe></iframe><form></form><style></style><img src="https://h.invalid/a.png"><risu-style>00</risu-style>{{user}}'
        expect(classifyBackground(text)).toEqual(['script', 'embed', 'form', 'style', 'address', 'encodedStyle', 'cbs'])
    })

    test('a link or an import is style code; so is a track, which carries a data: WebVTT stylesheet', () => {
        expect(classifyBackground('<link rel="x">')).toEqual(['style'])
        expect(classifyBackground('@import "a";')).toEqual(['style'])
        const track = '<video muted src="data:video/mp4,%00%00"><track default kind="subtitles" src="data:text/vtt,WEBVTT"></video>'
        expect(classifyBackground(track)).toEqual(['style'])
    })
})

describe('H1 to H4 hidden or encoded style and address inputs', () => {
    check([
        ['H1 R4-S1 an @import in an encoded style', '<risu-style>' + HEX('@import url(https://host.invalid/x.css); .a{color:red}') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['H2 R5-S1a an iframe with a style marker in an attribute', '<iframe title="<style x" src="https://x.invalid/"></iframe>', ['embed', 'style', 'address']],
        ['H2 R5-S1b a closing style marker in an attribute', '<a title="</style x" href="https://evil.invalid/">click</a>', ['style', 'address']],
        ['H2 R5-S1c an encoded-style marker in an attribute', '<a title="<risu-style a" href="https://h.invalid/">x</a>', ['style', 'address', 'encodedStyle', 'cbs']],
        ['H2 R5 E-2 a macro inside the style tag name', '<sty{{inlayeddata::SIG}}le>@import url(https://h.invalid/x.css);</sty{{inlayeddata::SIG}}le>', ['style', 'address', 'cbs']],
        ['H3 r1 S1 a comment opened in a tool call, then an embed', '<tool_call><!--</tool_call>' + YT, ['embed', 'address']],
        ['H3 r1 S1 a comment opened in a tool call, then an image', '<tool_call><!--</tool_call><img src="https://h.invalid/a.png">', ['address']],
        ['H3 r1 S1 a tool call in an attribute, then an embed', "<p title='<tool_call>x</tool_call> >" + YT + "'>y</p>", ['embed', 'address']],
        ['H3 r1 E-1 a comment opened in a macro block', '{{#if 0}}<!--{{/if}}' + YT, ['embed', 'address', 'cbs']],
        ['H4 r1 S2 xmp between encoded halves', '<risu-style>' + HEX('.a{}') + '<xmp>zz</xmp>' + HEX('@import url(https://h.invalid/x.css);') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['H4 r1 S2 noembed between encoded halves', '<risu-style>' + HEX('.a{}') + '<noembed>zz</noembed>' + HEX('@import url(https://h.invalid/x.css);') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['H4 r1 S2 iframe between encoded halves', '<risu-style>' + HEX('.a{}') + '<iframe>zz</iframe>' + HEX('@import url(https://h.invalid/x.css);') + '</risu-style>', ['embed', 'style', 'encodedStyle', 'cbs']],
        ['H4 r1 S2 an inner style tag splits the import', '<risu-style>' + HEX('@imp') + '<style>ort url(https:/</style>' + HEX('/h.invalid/x.css);') + '</risu-style>', ['style', 'address', 'encodedStyle', 'cbs']],
    ])
})

describe('H5 and H6 elements the parser rewrites and macros that build markup', () => {
    check([
        ['H5 a style element before a frameset and an embed', '<style>.a{}</style><frameset>' + YT, ['embed', 'style', 'address']],
        ['H5 a style element before a frameset and a styled address', '<style>.a{}</style><div style="background:url(https://h.invalid/a.png)"></div><frameset>', ['style', 'address']],
        ['H5 a style element before a frameset and an image', '<style>.a{}</style><frameset><img src="https://h.invalid/a.png">', ['style', 'address']],
        ['H5 an svg style element before a frameset and an embed', '<svg><style>.a{}</style></svg><frameset>' + YT, ['embed', 'style', 'address']],
        ['H5 control: a bare frameset lists nothing', '<frameset>', []],
        ['H6 r3 S-A a macro builds the style close and an embed', '<p title="<style>X{{u::3c}}/style>{{u::22}}>' + YT + '{{u::3c}}style>Y</style>"></p>', ['embed', 'style', 'address', 'cbs']],
        ['H6 r3 S-A a macro builds the tool-call close', '<tool_call>X{{u::3c}}/tool_call>' + YT + '</tool_call>', ['embed', 'address', 'cbs']],
    ])
})

describe('S1R the CBS inside an encoded style body', () => {
    check([
        ['S1R a macro in the decoded body', '<risu-style>' + HEX('.a::after{content:"{{user}}"}') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['S1R the upper-case element and a block macro', '<RISU-STYLE>' + HEX('.a::after{content:"{{#if 1}}x{{/if}}"}') + '</RISU-STYLE>', ['style', 'encodedStyle', 'cbs']],
    ])
})

describe('S1L an address behind slashes, whitespace or a stripped character', () => {
    check([
        ['three slashes', '<img src="///h.invalid/a.png">', ['address']],
        ['slashes with a tab', '<img src="//\th.invalid/a.png">', ['address']],
        ['slashes with a line feed', '<img src="//\nh.invalid/a.png">', ['address']],
        ['mixed slashes and tabs', '<img src="/\t/\th.invalid/a.png">', ['address']],
        ['slashes with CRLF', '<img src="//\r\nh.invalid/a.png">', ['address']],
        ['E2 a U+FEFF after the slashes', '<img src="//﻿h.invalid/a.png">', ['address']],
    ])
})

describe('S2L an address hidden inside style code is never listed as nothing', () => {
    check([
        ['a comment inside the scheme', '<style>.a{background:url(htt/**/ps:h.invalid/a.png)}</style>', ['style']],
        ['a comment inside the scheme, quoted', '<style>.a{background:url("htt/**/ps:h.invalid/a.png")}</style>', ['style']],
        ['a comment inside a font source', '<style>@font-face{font-family:f;src:url(htt/**/ps:h.invalid/f.woff)}.a{font-family:f}</style>', ['style']],
        ['a comment inside a protocol-relative address in svg', '<svg><style >.a{background:url(/<!---->/h.invalid/a.png)}</style></svg>', ['style']],
        ['a script tag inside the scheme in svg', '<svg><style >.a{background:url(htt<script></script>ps:h.invalid/a.png)}</style></svg>', ['script', 'style']],
        ['an element inside an import in svg', '<svg><style >@im<g></g>port "/<g></g>/h.invalid/x.css";</style></svg>', ['style']],
        ['control: a plain address in style code', '<style>.a{background:url(https:h.invalid/a.png)}</style>', ['style', 'address']],
    ])
})

describe('V1 to V6 values hidden by references and escapes', () => {
    check([
        ['V1 Tab references in the scheme and the slashes', '<img src="ht&Tab;tps:/&Tab;/h.invalid/a.png">', ['address']],
        ['V2 a NewLine reference between the slashes', '<img src="/&NewLine;/h.invalid/a.png">', ['address']],
        ['V3 CSS escapes for the slashes in fill', '<svg><rect fill="url(' + BS + '2f' + BS + '2fh.invalid/p.svg#x)"/></svg>', ['address']],
        ['V4 references that build CSS escapes', '<svg><rect fill="url(h&#x5c;74tps&#x5c;3a&#x5c;2f&#x5c;2fh.invalid/a.svg#p)"/></svg>', ['address']],
        ['V5 a scheme split by a Tab reference', '<a href="java&Tab;script:x">y</a>', ['script']],
        ['V5 a scheme split by a line feed', '<a href="java\nscript:x">y</a>', ['script']],
        ['V6 a backslash-newline between the slashes in fill', '<svg><rect fill="url(/' + BS + '\n/h.invalid/p.svg#x)"/></svg>', ['address']],
    ])
})

describe('B1 case and boundaries', () => {
    check([
        ['upper-case iframe', '<IFRAME src="https://x.invalid/"></IFRAME>', ['embed', 'address']],
        ['upper-case encoded style', '<RISU-STYLE>' + HEX('.a{}') + '</RISU-STYLE>', ['style', 'encodedStyle', 'cbs']],
        ['a frame inside svg is not an iframe', '<svg><frame></svg>', []],
        ['a relative source lists nothing', '<img src="a.png"><img src="/local/b.png">', []],
    ])
})

describe('K1 the tool-call join', () => {
    check([
        ['a tool call with a replacement token', '<tool_call>$&</tool_call>', ['cbs']],
        ['a replacement token alone', 'a $& b', []],
    ])
})

describe('O-1 accepted over-listing documents MC-15890 and MC-15894', () => {
    check([
        ['an embed in a comment', '<!-- <iframe> -->', ['embed']],
        ['an xmlns address', '<svg xmlns="http://www.w3.org/2000/svg"></svg>', ['address']],
        ['the word style in prose', 'the style of a hat', ['style']],
        ['slashes joined across a comment', 'a{b:c}/*//*/', ['address']],
        ['an encoded style with no CBS in its body still lists cbs', '<risu-style>' + HEX('.a{}') + '</risu-style>', ['style', 'encodedStyle', 'cbs']],
        ['an event handler word in prose', 'a condition=1', ['script']],
    ])
})

describe('the classifier stays linear and never throws', () => {
    test('long runs of letters, spaces and escapes classify at once', () => {
        const started = Date.now()
        classifyBackground('on'.repeat(50_000))
        classifyBackground('a'.repeat(100_000))
        classifyBackground('a '.repeat(50_000))
        classifyBackground(BS.repeat(100_000))
        classifyBackground('&#'.repeat(50_000))
        expect(Date.now() - started).toBeLessThan(2000)
    })

    test('an empty text lists nothing', () => {
        expect(classifyBackground('')).toEqual([])
    })
})
