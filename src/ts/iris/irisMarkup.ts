/**
 * The kinds of code a proposed background text contains, for the disclosure list on a review card. It reports what the
 * raw text holds, not what will render: every check is a literal presence test on the raw text or on one of its decoded
 * variants (character references, CSS escapes, both), so context can add a listing and never remove one. It never models
 * CBS, macros, inlays, scripts, plugins, the sanitizer or any render step, and the proposed text never runs here.
 *
 * An opaque carrier is content that the render chain decodes or expands and this scan does not read. Each carrier lists
 * every class its content can carry: the hex body of a `risu-style` element is decoded, run through CBS and scoped, so
 * it can carry style and CBS (a `<risu-style` marker lists `style`, `encodedStyle` and `cbs`); CBS expansions can carry
 * anything (the CBS marker lists `cbs`); a `data:` payload is a static image, media or WebVTT text on the elements that keep
 * it (a `<track` is listed as style), and inside a stylesheet it is style code. Over-listing is accepted: a word in a comment, a quoted value or a tool call
 * lists the same as live code.
 *
 * Pure, with imports only of the link decoding (`irisLinks.ts`) and the CBS identity check (a leaf module), so
 * classifying loads nothing of the parser, CBS, scripts or stores. It never throws.
 */
import { isCbsIdentityText } from '../parser/cbsIdentity'
import { cssUnescape, decodeCharacterReferences } from './irisLinks'

/** The listed classes, in the order the list shows them. */
export type MarkupClass = 'script' | 'embed' | 'form' | 'style' | 'address' | 'encodedStyle' | 'cbs'

const SCRIPT_TAG = /<script/i
// A letter run (not part of a longer run) followed by optional whitespace and `=`; it is an event handler name when `on`
// starts inside it with a letter after. Anchoring at the run start keeps the scan linear on long letter runs.
const ATTRIBUTE_NAME_RUN = /(?<![a-z])([a-z]+)\s*=/gi
const SCRIPT_SCHEME = /javascript:|vbscript:/i
const EMBED_TAG = /<(?:iframe|object|embed)/i
const FORM_TAG = /<form/i
const ACTION_ATTRIBUTE = /action\s*=/i
// `<track` carries a `data:` WebVTT payload that can hold a stylesheet; it is listed with the style code.
const STYLE_WORD = /style|<link|@import|<track/i
const ADDRESS = /https?:|[\\/]{2}/i
const ENCODED_STYLE_TAG = /<risu-style/i
const TOOL_CALL_TAG = /<tool_call>/i

/** The text without U+0000 to U+0020, which the URL parser and the attribute reader skip inside names and schemes. */
function strip(view: string): string {
    return view.replace(/[\u0000- ]/g, '')
}

function hasEventHandler(view: string): boolean {
    for (const match of view.matchAll(ATTRIBUTE_NAME_RUN)) {
        if (match[1].slice(0, -1).toLowerCase().includes('on')) {
            return true
        }
    }
    return false
}

/**
 * The classes `text` contains, in list order. The views are the raw text, its character-reference decoding `R(t)`, its
 * CSS unescape `C(t)` and `C(R(t))`; a class is listed when any view matches.
 */
export function classifyBackground(text: string): MarkupClass[] {
    const read = decodeCharacterReferences(text)
    const views = [...new Set([text, read, cssUnescape(text), cssUnescape(read)])]
    const stripped = views.map(strip)
    const some = (test: (view: string) => boolean): boolean => views.some(test)
    const found: MarkupClass[] = []
    if (some((view) => SCRIPT_TAG.test(view) || hasEventHandler(view)) || stripped.some((view) => SCRIPT_SCHEME.test(view))) {
        found.push('script')
    }
    if (some((view) => EMBED_TAG.test(view))) {
        found.push('embed')
    }
    if (some((view) => FORM_TAG.test(view) || ACTION_ATTRIBUTE.test(view))) {
        found.push('form')
    }
    if (some((view) => STYLE_WORD.test(view))) {
        found.push('style')
    }
    if (stripped.some((view) => ADDRESS.test(view))) {
        found.push('address')
    }
    const encoded = some((view) => ENCODED_STYLE_TAG.test(view))
    if (encoded) {
        found.push('encodedStyle')
    }
    if (encoded || some((view) => !isCbsIdentityText(view)) || (TOOL_CALL_TAG.test(text) && text.includes('$&'))) {
        found.push('cbs')
    }
    return found
}
