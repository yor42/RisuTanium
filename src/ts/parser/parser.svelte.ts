import DOMPurify from 'dompurify';
import type { Config, ElementHook, UponSanitizeAttributeHook, UponSanitizeElementHook } from 'dompurify';
import type markdownit from 'markdown-it'
import { replaceThoughtsBlocks } from './thoughts';
import { appVer, getCurrentCharacter, getDatabase, type Database, type character, type customscript, type groupChat, type triggerscript } from '../storage/database.svelte';
import { DBState, selIdState } from '../stores.svelte';
import { aiWatermarkingLawApplies, getFileSrc } from '../globalApi.svelte';
import {
    ANDROID_DEFERRED_WHOLE_READ_MIN_BYTES, DEFERRED_IMAGE_PLACEHOLDER_SRC, DEFERRED_IMAGE_SRC_ATTRIBUTE, wholeReadBytesOfUrl,
    type AssetUse,
} from '../storage/assetUrlGate';
import { isTauri, isNodeServer } from "src/ts/platform"
import { getChatVar, setChatVar, getGlobalChatVar } from './chatVar.svelte';
import { processScriptFull } from '../process/scripts';
import { get } from 'svelte/store';
import { selectedCharID } from '../stores.svelte';
import { calcString } from '../process/infunctions';
import { memberRecord } from '../process/groupMembers';
import { findCharacterbyId, getPersonaPrompt, getUserIcon, getUserName, pickHashRand, replaceAsync} from '../util';
import { getInlayRender } from '../process/files/inlays';
import { getModuleAssets, getModuleLorebooks, getModules } from '../process/modules';
import 'highlight.js/styles/atom-one-dark.min.css'
import { language } from 'src/lang';
import 'katex/dist/katex.min.css'
import { getModelInfo } from '../model/modellist';
import { registerCBS, type matcherArg, type PromptView, type RegisterCallback } from '../cbs';
import type { RunSubject } from '../process/chatOrigin';
import { escapeHtmlText } from '../htmlEscape'
import { formatMiB } from '../drive/backupUpstreamSizes'
import { registerGuiReloadHook } from '../guiReloadHooks'
import { untrack } from 'svelte'
import { sha256Hex } from '../assetHash'
import { MEASURE } from '../process/memory/measureFlag'
import { memoVerifyEnabled, noteMemoMismatch, noteSanitize, noteSanitizeSuperseded, type SanitizeSource } from './sanitizeMeasure'
import { noteSanitizeMemoImpureSkip, sanitizeMemoLookup, sanitizeMemoStore } from './sanitizeMemo'
import { applyHiddenImageTheme, hiddenImageColorsFromProvider, hiddenImageSrc, hiddenImageThemeKey, hideCssImageUrls, hideStyleSheetImages, isSpacerImage, type HiddenImageColors } from './hideImages'
import { cbsCallerOf, noteCbsParse } from '../process/chatPhaseRing'
import { dateTimeFormat } from './dateTimeFormat'
import { CbsScanCursor } from './cbsScanCursor'
import { isCbsIdentityText } from './cbsIdentity'
import { ensureRenderer, loadedRenderer, rendererFailure, rendererVersion, RendererNotReadyError, type RendererModule } from './rendererChunk.svelte'
import { isRapidCBSReady, refuseNestedParse, tryRapidCBS } from './rapidcbs'

/** The loaded renderer stack. Throws before any markup is built when the stack is not loaded. */
function requireRenderer(): RendererModule {
    const renderer = loadedRenderer()
    if(renderer === null){
        throw new RendererNotReadyError()
    }
    return renderer
}

function getMarkdownRenderers() {
    return requireRenderer().renderers(fenceMarkers)
}

type Purifier = typeof DOMPurify

/**
 * Swaps image sources on an element for the hidden image placeholder. Runs
 * before the element's attributes are sanitized, so attribute-level sources
 * are left to hideAttributeImage.
 */
function hideElementImages(node: Element, tagName: string){
    const isImageInput = tagName === 'input' && node.getAttribute('type')?.toLowerCase() === 'image'
    if(tagName === 'img' || isImageInput){
        if(!isSpacerImage(node.getAttribute('src') ?? '') || node.hasAttribute('srcset')){
            node.setAttribute('src', hiddenImageSrc)
            node.setAttribute('alt', '')
            // picked up by styles.css for a default size
            node.setAttribute('data-risu-hidden-image', '')
        }
    }
    else if(tagName === 'style'){
        // Raw <style> blocks that skipped encodeStyle, e.g. <style type="text/css">
        node.textContent = hideStyleSheetImages(node.textContent ?? '')
    }
}

/** Returns true when the attribute was fully handled and needs no further processing. */
function hideAttributeImage(node: Element, data: { attrName: string, attrValue: string, keepAttr: boolean }){
    const tagName = node.nodeName.toLowerCase()
    switch(data.attrName){
        case 'style':
            data.attrValue = hideCssImageUrls(data.attrValue)
            return false
        case 'srcset':
        case 'imagesrcset':
            // a srcset candidate always wins over the placeholder in src
            data.keepAttr = false
            return true
        case 'poster':
        case 'background':
            data.attrValue = hiddenImageSrc
            return true
        case 'href':
        case 'xlink:href':
            if(tagName === 'image' || tagName === 'feimage'){
                data.attrValue = hiddenImageSrc
                return true
            }
            return false
    }
    return false
}

// The chat-body instances and the default instance share these hook functions and their registration order.
const trimElementHook: UponSanitizeElementHook = (node: HTMLElement, data) => {
    if (data.tagName === "iframe") {
       const src = node.getAttribute("src") || "";
       if (!src.startsWith("https://www.youtube.com/embed/")) {
          return node.parentNode.removeChild(node);
       }
    }
    if(DBState.db?.hideAllImages){
        hideElementImages(node, data.tagName)
    }
    if(data.tagName === 'img'){
        const loading = node.getAttribute("loading")
        if(!loading){
            node.setAttribute("loading","lazy")
        }
        const decoding = node.getAttribute("decoding")
        if(!decoding){
            node.setAttribute("decoding", "async")
        }
    }
}

export { DEFERRED_IMAGE_PLACEHOLDER_SRC }

// Set for the synchronous body of one `trimMarkdown` call that asked for large asset images to wait for the load queue.
let deferLargeAssetImagesActive = false

// Set only while a memoized `trimMarkdown` miss or its measurement-only shadow check runs; null otherwise, so the
// default instance's hook runs only test it for null. A sanitize that read state outside its input, the defer flag and `hideAllImages` marks
// the record impure, and an impure output is never stored in the sanitize memo.
type SanitizePurity = { pure: boolean }
let sanitizePurity: SanitizePurity | null = null

const deferredImageHook: ElementHook = (node) => {
    if(!deferLargeAssetImagesActive || node.nodeName !== 'IMG'){
        return
    }
    const src = node.getAttribute('src')
    if(!src){
        return
    }
    // The size registry is the only state this hook reads besides the defer flag.
    if(sanitizePurity){
        sanitizePurity.pure = false
    }
    const bytes = wholeReadBytesOfUrl(src)
    if(bytes !== undefined && bytes >= ANDROID_DEFERRED_WHOLE_READ_MIN_BYTES){
        node.setAttribute(DEFERRED_IMAGE_SRC_ATTRIBUTE, src)
        node.setAttribute('src', DEFERRED_IMAGE_PLACEHOLDER_SRC)
    }
}

const trimAttributeHook: UponSanitizeAttributeHook = (node, data) => {
    if(deferLargeAssetImagesActive && data.attrName === DEFERRED_IMAGE_SRC_ATTRIBUTE){
        // Only the hook above may put this attribute in the output; an author's would be promoted as a real source.
        data.keepAttr = false
        return
    }
    if(DBState.db?.hideAllImages && hideAttributeImage(node, data)){
        return
    }
    switch(data.attrName){
        case 'class':{
            if(data.attrValue){
                data.attrValue = data.attrValue.split(' ').map((v) => {
                    if(v.startsWith('hljs')){
                        return v
                    }
                    if(v.startsWith('x-risu-')){
                        return v
                    }
                    return "x-risu-" + v
                }).join(' ')
            }
            break
        }
        case 'href':{
            if(data.attrValue.startsWith('http://') || data.attrValue.startsWith('https://')){
                node.setAttribute('target', '_blank')
                break
            }
            data.attrValue = ''
            break
        }
        case 'rel':{
            data.attrValue = 'noopener noreferrer'
            break
        }
    }
}

const keepLocalMediaSrcHook: UponSanitizeAttributeHook = (node, data) => {
    if (['IMG', 'SOURCE', 'VIDEO', 'AUDIO', 'STYLE'].includes(node.nodeName) && data.attrName === 'src') {
        if (data.attrValue.startsWith('blob:') || data.attrValue.startsWith('asset:')) {
            data.forceKeepAttr = true;
        }
    }
}

// A hook that reads state other than the node, `deferLargeAssetImagesActive` and `DBState.db.hideAllImages` must mark
// `sanitizePurity` impure or add that state to the sanitize memo key, otherwise a memo hit could return an output a
// fresh sanitize would not.
function registerTrimHooks(purifier: Purifier){
    purifier.addHook('uponSanitizeElement', trimElementHook)
    purifier.addHook('afterSanitizeAttributes', deferredImageHook)
    purifier.addHook('uponSanitizeAttribute', trimAttributeHook)
    purifier.addHook('uponSanitizeAttribute', keepLocalMediaSrcHook)
}

registerTrimHooks(DOMPurify)


const replacements = [
    '{', //0xE9B8
    '}', //0xE9B9
    '(', //0xE9BA
    ')', //0xE9BB
    '&lt;', //0xE9BC
    '&gt;', //0xE9BD
    ':', //0xE9BE
    ';', //0xE9BF
]

export function risuUnescape(text:string){
    return text.replace(/[\uE9b8-\uE9bf]/g, (f) => {
        const index = f.charCodeAt(0) - 0xE9B8
        return replacements[index]
    })
}

export function risuEscape(text:string){
    return text.replace(/[{}()]/g, (f) => {
        switch(f){
            case '{': return '\uE9B8'
            case '}': return '\uE9B9'
            case '(': return '\uE9BA'
            case ')': return '\uE9BB'
            default: return f
        }
    })
}

function renderMarkdown(md:markdownit, data:string, { literalText = false, forTranslation = false, inlineParagraph = false, fenceCapture = undefined as FenceCapture | undefined } = {}){
    // Resolved before any span is rendered: a missing stack must not read as a KaTeX failure below.
    const renderer = requireRenderer()
    let quotes = ['“', '”', '‘', '’']
    if(DBState.db?.customQuotes){
        quotes = DBState.db.customQuotesData ?? quotes
    }
    // literalText: html:false would escape the MathML, so each `$$` match becomes a
    // private-use placeholder and is restored after rendering.
    const mathResults: { match: string, mathml: string | null }[] = []
    if(literalText){
        data = data.replace(/[\uE9C0\uE9C1]/g, '')
    }
    data = data.replace(/\$\$(.*?)\$\$/gs, (
        match:string,
        content:string,
    ) => {

        try {
            content = content
                .replace(/\uE9b8/gu, '{')
                .replace(/\uE9b9/gu, '}')
                .replace(/\uE9ba/gu, '(')
                .replace(/\uE9bb/gu, ')')
            const rendered = renderer.renderKatexMathml(content)
            if(literalText){
                mathResults.push({ match, mathml: rendered })
                return '\uE9C0' + (mathResults.length - 1) + '\uE9C1'
            }
            return rendered
        } catch (error) {
            console.error('KaTeX render error:', error)
            if(literalText){
                mathResults.push({ match, mathml: null })
                return '\uE9C0' + (mathResults.length - 1) + '\uE9C1'
            }
            return match
        }
    })
    const db = DBState.db
    const omitMarkdownBreakNewline = forTranslation && db.combineTranslation &&
        db.translatorType !== 'llm' && !(db.translatorType === 'bergamot' && db.htmlTranslation)
    let text = risuUnescape(md.render(data.replace(/“|”/g, '"').replace(/‘|’/g, "'"), { omitMarkdownBreakNewline, fenceCapture }))

    if(inlineParagraph){
        // A lone paragraph is the text node's own content: its wrapper would split the paragraph the node sits in.
        // Anything else keeps its blocks (a scene break, a list), which an inline render would drop.
        const single = /^<p>([\s\S]*)<\/p>\n?$/.exec(text)
        if(single && !single[1].includes('<p>')){
            text = single[1]
        }
    }

    if(literalText){
        // Inside a tag (attribute values) the raw match is always escaped text.
        text = text.split(/(<[^>]*>)/).map((segment, segmentIndex) => {
            const inTag = segmentIndex % 2 === 1
            return segment.replace(/\uE9C0(\d+)\uE9C1/g, (placeholder, index) => {
                const result = mathResults[Number(index)]
                if(!result){
                    return placeholder
                }
                if(inTag || result.mathml === null){
                    return escapeHtmlText(result.match)
                }
                return result.mathml
            })
        }).join('')
    }

    if(DBState.db?.unformatQuotes){
        text = text.replace(/\uE9b0/gu, quotes[0]).replace(/\uE9b1/gu, quotes[1])
        text = text.replace(/\uE9b2/gu, quotes[2]).replace(/\uE9b3/gu, quotes[3])
    }
    else if(DBState.db?.blockquoteStyling){
        text = text.replace(/\uE9b0(.+?)\uE9b1/gum, (full, content) => {
            content = content.replace(/\uE9b2/gu, '<mark risu-mark="quote1">' + quotes[2]).replace(/\uE9b3/gu, quotes[3] + '</mark>')
            return `<br><br><mark risu-mark="blockquote2">${quotes[0]}${content}${quotes[1]}</mark><br><br>`
        }).replace(/\uE9b2(.+?)\uE9b3/gum, (full, content) => {
            return `<br><br><mark risu-mark="blockquote1">${quotes[2]}${content}${quotes[3]}</mark><br><br>`
        })

        //clean up any unmatched quote marks
        text = text.replace(/\uE9b0/gu,  quotes[0]).replace(/\uE9b1/gu, quotes[1])
        text = text.replace(/\uE9b2/gu, quotes[2]).replace(/\uE9b3/gu, quotes[3])
        
    }
    else{
        text = text.replace(/\uE9b0/gu, '<mark risu-mark="quote2">' + quotes[0]).replace(/\uE9b1/gu, quotes[1] + '</mark>')
        text = text.replace(/\uE9b2/gu, '<mark risu-mark="quote1">' + quotes[2]).replace(/\uE9b3/gu, quotes[3] + '</mark>')
    }

    return text
}

/**
 * Fence bodies are rendered by the markdown-it fence rule as marker-delimited spans
 * carrying a per-render nonce; the language of each span lives only in `langs`.
 */
interface FenceCapture {
    nonce: string
    langs: string[]
}

function fenceStartMarker(nonce:string, index:number){
    return `<risu-fence-start:${nonce}:${index}>`
}

function fenceEndMarker(nonce:string, index:number){
    return `</risu-fence-end:${nonce}:${index}>`
}

const fenceMarkers = { start: fenceStartMarker, end: fenceEndMarker }

function highlightBlock(rawLang:string, code:string):Promise<string>{
    return requireRenderer().highlightBlock(rawLang, code, getMarkdownRenderers().md.utils.escapeHtml)
}

async function renderHighlightableMarkdown(data:string, forTranslation = false) {
    const nonceBytes = new Uint8Array(16)
    crypto.getRandomValues(nonceBytes)
    const capture: FenceCapture = {
        nonce: Array.from(nonceBytes, (byte) => byte.toString(16).padStart(2, '0')).join(''),
        langs: [],
    }
    let rendered = renderMarkdown(getMarkdownRenderers().mdHighlight, data, { forTranslation, fenceCapture: capture })

    if(capture.langs.length > 0){
        // The spans are cut out by position and the pieces joined, never substituted
        // through String.replace, so no code text can be read as a replacement pattern.
        // A missing marker or a leftover nonce shows the whole render as escaped text.
        let assembled = ''
        let cursor = 0
        for(let index = 0; index < capture.langs.length; index++){
            const startMarker = fenceStartMarker(capture.nonce, index)
            const endMarker = fenceEndMarker(capture.nonce, index)
            const start = rendered.indexOf(startMarker, cursor)
            const end = start < 0 ? -1 : rendered.indexOf(endMarker, start + startMarker.length)
            if(start < 0 || end < 0){
                return getMarkdownRenderers().md.utils.escapeHtml(rendered)
            }
            assembled += rendered.slice(cursor, start)
                + await highlightBlock(capture.langs[index], rendered.slice(start + startMarker.length, end))
            cursor = end + endMarker.length
        }
        assembled += rendered.slice(cursor)
        if(assembled.includes(capture.nonce)){
            return getMarkdownRenderers().md.utils.escapeHtml(rendered)
        }
        rendered = assembled
    }

    // Placeholder tags that are literal text (typed, or `{{codeblock}}` output) still use the tag form.
    const placeholders = Array.from(rendered.matchAll(/<pre-hljs-placeholder lang="(.+?)">(.+?)<\/pre-hljs-placeholder>/gms))
    for (const placeholder of placeholders){
        const html = await highlightBlock(placeholder[1], placeholder[2])
        // A function replacer keeps `$` sequences in the code literal.
        rendered = rendered.replace(placeholder[0], () => html)
    }

    return rendered

}

export const assetRegex = /{{(raw|path|img|image|video|audio|bgm|bg|emotion|asset|video-img|source)::(.+?)}}/gms

function getAssetSrc(assetArr: readonly string[][], assetPaths: AssetPaths) {
    for (const asset of assetArr) {
        const key = asset[0].toLocaleLowerCase()
        assetPaths[key] ??= {
            srcPaths: [],
            ext: asset[2]
        }
        if(assetPaths[key].ext === asset[2]){
            assetPaths[key].srcPaths.push(asset[1])
        }
    }
}

function getEmoSrc(emoArr: string[][], emoPaths: AssetPaths) {
    for (const emo of emoArr) {
        emoPaths[emo[0].toLocaleLowerCase()] = {
            srcPaths: [emo[1]]
        }
    }
}

// Only short URLs (a file or asset-protocol URL, a service-worker URL, an
// asset-route URL) accumulate here. A `data:` result is never added, whichever
// branch of getFileSrc made it: it holds the whole payload, so pinning it here
// would make this Map unbounded; getFileSrc reads it afresh on each call. A
// `blob:` result is never added either: its asset can be deleted, which
// revokes the URL, and a pinned copy would then outlive it. An empty
// result (no URL could be made) is not kept either, so the next call asks
// again. The key carries the use: a URL made for a media element must never
// answer a `'whole'` request for the same path, which may have been withheld.
const fileSrcCache = new Map<string, string>()

async function getFileSrcCached(path:string, use:AssetUse){
    const cacheKey = `${use}\u0000${path}`
    const cached = fileSrcCache.get(cacheKey)
    if(cached){
        return cached
    }
    const src = await getFileSrc(path, use)
    if(src && !src.startsWith('data:') && !src.startsWith('blob:')){
        fileSrcCache.set(cacheKey, src)
    }
    return src
}

/**
 * What a `{{type::name}}` asset URL is used for; `asset` is a media element only
 * for a video extension. `raw` and `path` put the URL into author markup whose
 * element is unknown, so they are `'whole'` and withheld above the Android limit
 * like an image.
 */
function assetUseOfCbs(type:string, ext:string|undefined):AssetUse{
    switch(type){
        case 'video':
        case 'video-img':
        case 'audio':
        case 'bgm':
            return 'media'
        case 'asset':
            return ext && videoExtensions.includes(ext) ? 'media' : 'whole'
    }
    return 'whole'
}

/** Escapes text for use inside a double-quoted HTML attribute. */
function escapeAttribute(text:string){
    return text
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
}

type AssetPaths = {[key:string]:{
    srcPaths:string[]
    ext?:string
}}

// The character layer and the emotion map are rebuilt on every reset. The module layer is built from the module asset
// array and kept while the next reset gets the same array object with the same length; it is never mutated after it is
// built. The three layers and the key are assigned together, so a reset that throws changes none of them.
let assetsCache: AssetPaths | null = null
let emoAssetsCache: AssetPaths | null = null
let moduleAssetsCache: AssetPaths = {}
let moduleAssetsSource: readonly string[][] | null = null
let moduleAssetsSourceLength = -1

export function resetAssetsCache(charAssets: string[][], emoAssets: string[][], moduleAssets: readonly string[][]) {
    const assetPaths: AssetPaths = {}
    const charEmoPaths: AssetPaths = {}

    getAssetSrc(charAssets, assetPaths)

    let modulePaths = moduleAssetsCache
    if (moduleAssets !== moduleAssetsSource || moduleAssets.length !== moduleAssetsSourceLength) {
        modulePaths = {}
        getAssetSrc(moduleAssets, modulePaths)
    }

    getEmoSrc(emoAssets, charEmoPaths)

    assetsCache = assetPaths
    emoAssetsCache = charEmoPaths
    moduleAssetsCache = modulePaths
    moduleAssetsSource = moduleAssets
    moduleAssetsSourceLength = moduleAssets.length
}

// Rebuilds the caches from the selected character. It never nulls them: a null cache is refilled lazily from the
// character being parsed, which may not be the selected one. A group or no selection leaves the caches alone.
function rebuildSelectedAssetsCache() {
    const charId = selIdState.selId
    const char = DBState.db.characters?.[charId]
    if (!char || char.type !== 'character') {
        return
    }

    const charAssets = char.additionalAssets ?? []
    const emoAssets = char.emotionImages ?? []
    const moduleAssets = getModuleAssets()

    resetAssetsCache(charAssets, emoAssets, moduleAssets)
}

// The first run is a microtask after this module loads. Under a dynamic import of the modules module this module can
// load while that import is still mid-load: its own import bindings are uninitialised and reading the module rows
// throws a ReferenceError. That one run is skipped and the caches stay null, to be refilled lazily by
// parseAdditionalAssets or rebuilt by the next selection change or GUI reload. Any other error, and a ReferenceError
// on a later run, still surfaces.
$effect.root(() => {
    let firstRun = true
    $effect(() => {
        const isFirstRun = firstRun
        firstRun = false
        try {
            rebuildSelectedAssetsCache()
        } catch (error) {
            if (!isFirstRun || !(error instanceof ReferenceError)) {
                throw error
            }
        }
    })
})

// A module install replaces a list slot in place. That write bumps no list version, and the effect reads the module rows through the `getModules()` memo, so it holds no dependency on the slot and does not see the install. The
// pointer bump that follows an install runs this hook. It runs untracked because the pointer is set from inside
// effects (the module effect in the stores module); a tracked rebuild would subscribe those effects to every asset edit.
// The rebuild is cheap while the module asset lists are unchanged: only the character layer is rebuilt.
registerGuiReloadHook(() => untrack(rebuildSelectedAssetsCache))

const imageCBS = ['img', 'image', 'emotion', 'asset', 'bg', 'raw', 'path', 'source']
const videoExtensions = ['mp4', 'webm', 'avi', 'm4p', 'm4v']

async function parseAdditionalAssets(data:string, char:simpleCharacterArgument|character, mode:'normal'|'back', arg:{ch:number}){
    const assetWidthString = (DBState.db.assetWidth && DBState.db.assetWidth !== -1 || DBState.db.assetWidth === 0) ? `max-width:${DBState.db.assetWidth}rem;` : ''

    if (char.type === 'character' && (!assetsCache || !emoAssetsCache)) {
        resetAssetsCache(char.additionalAssets ?? [], char.emotionImages, getModuleAssets())
    }

    const assetPaths = assetsCache ?? {}
    const modulePaths = moduleAssetsCache
    const emoPaths = emoAssetsCache ?? {}

    let needsSourceAccess = false
    let cx: number|null = null

    data = await replaceAsync(data, assetRegex, async (full:string, type:string, name:string) => {
        name = name.toLocaleLowerCase()

        // Swap image-related assets for the hidden image placeholder when hideAllImages is enabled.
        // raw, path and source are bare urls that end up in src attributes or CSS url()s
        if(DBState.db.hideAllImages && imageCBS.includes(type)){
            switch(type){
                case 'raw':
                case 'path':
                case 'source':
                    return hiddenImageSrc
                case 'bg':
                    return ''
                case 'image':
                    return `<div class="risu-inlay-image"><img src="${hiddenImageSrc}" alt="" style="${assetWidthString}"/></div>\n`
                default:
                    return `<img src="${hiddenImageSrc}" alt="" style="${assetWidthString} "/>`
            }
        }

        if(type === 'emotion'){
            const srcPath = emoPaths?.[name]?.srcPaths?.[0]
            const path = srcPath ? await getFileSrcCached(srcPath, 'whole') : null
            if(!path){
                return ''
            }
            return `<img src="${path}" alt="${escapeAttribute(name)}" style="${assetWidthString} "/>`
        }

        if(type === 'source'){
            needsSourceAccess = true
            switch(name){
                case 'char':{
                    return '\uE9b4CHAR\uE9b4'
                }
                case 'user': {
                    return '\uE9b4USER\uE9b4'
                }
            }
        }

        // A name the character holds always wins; a module asset never blends into a character asset of the same name
        // and extension.
        let match = assetPaths[name] ?? modulePaths[name]

        if(!match){
            if(DBState.db.legacyMediaFindings){
                return ''
            }

            if(assetPaths){
                match = getClosestMatch(char, name, assetPaths)
            }

            if(!match){
                return ''
            }
        }

        let pSrc = match.srcPaths[0]

        if(match.srcPaths.length > 1){
            if(cx === null){
                const chatID = arg.ch
                cx = pickHashRand(chatID, (char.chaId || 'global') + chatID)
            }
            const selIndex = Math.floor(cx * match.srcPaths.length)
            pSrc = match.srcPaths[selIndex]
        }

        const p = await getFileSrcCached(pSrc, assetUseOfCbs(type, match.ext))
        switch(type){
            case 'raw':
            case 'path':
                return p
            case 'img':
                return `<img src="${p}" alt="${escapeAttribute(name)}" style="${assetWidthString} "/>`
            case 'image':
                return `<div class="risu-inlay-image"><img src="${p}" alt="${escapeAttribute(name)}" style="${assetWidthString}"/></div>\n`
            case 'video':
                return `<video controls autoplay loop><source src="${p}" type="video/mp4"></video>\n`
            case 'video-img':
                return `<video autoplay muted loop><source src="${p}" type="video/mp4"></video>\n`
            case 'audio':
                return `<audio controls autoplay loop><source src="${p}" type="audio/mpeg"></audio>\n`
            case 'bg':
                if(mode === 'back'){
                    return `<div style="width:100%;height:100%;background: linear-gradient(rgba(0, 0, 0, 0.8), rgba(0, 0, 0, 0.8)),url(${p}); background-size: cover;"></div>`
                }
                break
            case 'asset':{
                if(match.ext && videoExtensions.includes(match.ext)){
                    return `<video autoplay muted loop><source src="${p}" type="video/mp4"></video>\n`
                }
                return `<img src="${p}" alt="${escapeAttribute(name)}" style="${assetWidthString} "/>\n`
            }
            case 'bgm':
                return `<div risu-ctrl="bgm___auto___${p}" style="display:none;"></div>\n`
        }
        return ''
    })

    if(needsSourceAccess){
        // No character selected (Home, Utility, Hybrid): there is no character image to show.
        const chara = getCurrentCharacter()
        data = data.replace(/\uE9b4CHAR\uE9b4/g,
            chara?.image ? (await getFileSrc(chara.image)) : ''
        )

        data = data.replace(/\uE9b4USER\uE9b4/g,
            getUserIcon() ? (await getFileSrc(getUserIcon())) : ''
        )
    }
    
    return data
}

// Which asset is closest to a name depends only on the names. The result is remembered per assets array and
// re-validated against the live names on every call; path, extension and the distance limit are always read live.
type ClosestMatchSnapshot = {
    names: string[]
    hits: Map<string, {index:number, dist:number}>
}
const CLOSEST_MATCH_HITS_MAX = 512
const closestMatchSnapshots = new WeakMap<string[][], ClosestMatchSnapshot>()
let closestMatchScans = 0

export function closestMatchScanCountForTests(){
    return closestMatchScans
}

function getClosestMatchSnapshot(assets:string[][]):ClosestMatchSnapshot{
    let snapshot = closestMatchSnapshots.get(assets)
    if(snapshot){
        const names = snapshot.names
        let same = names.length === assets.length
        for(let i=0;same && i<names.length;i++){
            if(names[i] !== assets[i][0]){
                same = false
            }
        }
        if(same){
            return snapshot
        }
    }
    snapshot = { names: assets.map((asset) => asset[0]), hits: new Map() }
    closestMatchSnapshots.set(assets, snapshot)
    return snapshot
}

function getClosestMatch(char: simpleCharacterArgument|character, name:string, _assetPaths:AssetPaths){
    if(!char.additionalAssets) return null

    const assets = char.additionalAssets
    const snapshot = getClosestMatchSnapshot(assets)
    const hit = snapshot.hits.get(name)

    let closestDist = 999999
    let targetPath = ''
    let targetExt = ''

    if(hit){
        closestDist = hit.dist
        targetPath = assets[hit.index][1]
        targetExt = assets[hit.index][2]
    }
    else{
        closestMatchScans++
        let closestIndex = -1
        const trimmedName = trimmer(name)
        for(let i=0;i<assets.length;i++) {
            const asset = assets[i]
            const key = asset[0].toLocaleLowerCase()
            const dist = getDistance(trimmedName, trimmer(key))
            if(dist < closestDist){
                closestIndex = i
                closestDist = dist
                targetPath = asset[1]
                targetExt = asset[2]
            }
        }
        if(closestIndex >= 0){
            if(snapshot.hits.size >= CLOSEST_MATCH_HITS_MAX){
                snapshot.hits.clear()
            }
            snapshot.hits.set(name, {index: closestIndex, dist: closestDist})
        }
    }

    if(closestDist > DBState.db.assetMaxDifference){
        return null
    }

    // A near miss never writes the pool: overwriting the closest name's entry would shrink its
    // multi-path pool to one path for every later exact-name lookup.
    return {
        srcPaths: [targetPath],
        ext: targetExt
    }
}

//Levenshtein distance, new with 1d array
export function getDistance(a:string, b:string) {
    const h = a.length + 1
    const w = b.length + 1
    let d = new Int16Array(h * w)
    for(let i=0;i<h;i++){
        d[i * w] = i
    }
    for(let i=0;i<w;i++){
        d[i] = i
    }
    for(let i=1; i<h; i++){
        for(let j=1;j<w;j++){
            d[i * w + j] = Math.min(
                d[(i-1) * w + j-1] + (a.charAt(i-1)===b.charAt(j-1) ? 0 : 1),
                d[(i-1) * w + j]+1, d[i * w + j-1]+1
            )
        }
    }
    return d[h * w - 1]
}

function trimmer(str:string){
    const ext = ['webp', 'png', 'jpg', 'jpeg', 'gif', 'mp4', 'webm', 'avi', 'm4p', 'm4v', 'mp3', 'wav', 'ogg']
    for(const e of ext){
        if(str.endsWith('.' + e)){
            str = str.substring(0, str.length - e.length - 1)
        }
    }

    return str.trim().replace(/[_ -.]/g, '')
}

const WITHHELD_NAME_MAX_CODE_POINTS = 200

/**
 * A file name as inert text inside markup that the markdown renderer and the sanitizer still pass over:
 * whitespace runs (line breaks included) become one space, a name over the cap is cut and ends in `...`,
 * and every ASCII punctuation character becomes a numeric entity, so no HTML, markdown, math or
 * typographer rule finds a trigger in it.
 */
function withheldChipText(name: string): string {
    let text = name.replace(/\s+/g, ' ').trim()
    const codePoints = Array.from(text)
    if(codePoints.length > WITHHELD_NAME_MAX_CODE_POINTS){
        text = codePoints.slice(0, WITHHELD_NAME_MAX_CODE_POINTS).join('') + '...'
    }
    return text.replace(/[!-\/:-@\[-`{-~]/g, (char) => `&#${char.charCodeAt(0)};`)
}

/** The box a withheld file shows: a block inside the image block of an `inlayed` token, an inline span within the text of an `inlay` one. */
function withheldChip(name: string, size: number, inlayType: string, prefix: string, postfix: string): string {
    const element = inlayType === 'inlay' ? 'span' : 'div'
    return `${prefix}<${element} class="x-risu-tool-call">${withheldChipText(name)}<br>${formatMiB(size)}</${element}>${postfix}`
}

async function parseInlayAssets(data:string){
    const inlayMatch = data.match(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g)
    if(inlayMatch){
        for(const inlay of inlayMatch){
            const inlayType = inlay.startsWith('{{inlayed') ? 'inlayed' : 'inlay'
            const id = inlay.substring(inlay.indexOf('::') + 2, inlay.length - 2)
            let prefix = inlayType !== 'inlay' ? `<div class="risu-inlay-image">` : ''
            let postfix = inlayType !== 'inlay' ? `</div>\n\n` : ''

            // The inlay module caches the render of an id until the id is written or removed.
            const render = await getInlayRender(id)
            const url = render?.url
            switch(render?.type){
                case 'signature':
                    // Model-facing data: never shown
                    data = data.replace(inlay, '')
                    break
                case 'image':
                    // Hide inlay images when hideAllImages is enabled
                    if(DBState.db.hideAllImages){
                        data = data.replace(inlay, () => `${prefix}<img src="${hiddenImageSrc}" alt=""/>${postfix}`)
                        break
                    }
                    if(render.source === 'withheld'){
                        data = data.replace(inlay, () => withheldChip(render.name, render.size, inlayType, prefix, postfix))
                        break
                    }
                    data = data.replace(inlay, `${prefix}<img src="${url}"/>${postfix}`)
                    break
                case 'video':
                    if(render.source === 'withheld'){
                        data = data.replace(inlay, () => withheldChip(render.name, render.size, inlayType, prefix, postfix))
                        break
                    }
                    data = data.replace(inlay, `${prefix}<video controls><source src="${url}" type="video/mp4"></video>${postfix}`)
                    break
                case 'audio':
                    if(render.source === 'withheld'){
                        data = data.replace(inlay, () => withheldChip(render.name, render.size, inlayType, prefix, postfix))
                        break
                    }
                    data = data.replace(inlay, `${prefix}<audio controls><source src="${url}" type="audio/mpeg"></audio>${postfix}`)
                    break
            }
            
        }
    }
    return data
}

export interface simpleCharacterArgument{
    type: 'simple'
    additionalAssets?: [string, string, string][]
    customscript: customscript[]
    chaId: string,
    virtualscript?: string
    emotionImages?: [string, string][]
    triggerscript?: triggerscript[]
}

export function parseThoughtsAndTools(data:string){
    const result = replaceThoughtsBlocks(data, (inner) => `<details><summary>${language.cot}</summary>${inner}</details>`)
    return result.replace(/<tool_call>(.+?)<\/tool_call>/gms, (full, txt:string) => {
        return `<div class="x-risu-tool-call">🛠️ ${language.toolCalled.replace('{{tool}}',txt.split('\uf100')?.[1] ?? 'unknown')}</div>\n\n`
    })
}

export async function ParseMarkdown(
    data:string,
    charArg:(character|simpleCharacterArgument | groupChat | string) = null,
    mode:'normal'|'back'|'pretranslate'|'notrim' = 'normal',
    chatID=-1,
    cbsConditions:CbsConditions = {},
    // 'bypass' is for a streamed partial reply: the next chunk replaces its display text, so the script cache neither
    // serves nor keeps it. The last text of a legacy 'off'-mode stream is also parsed this way, so the first later
    // display parse of that message misses once and then stores.
    scriptCache:'use'|'bypass' = 'use',
    // `isCurrent` lets a caller that discards a superseded result skip its final sanitize. Only that step is skipped:
    // the asset and script passes before it keep their side effects.
    { forTranslation = false, isCurrent }: { forTranslation?: boolean, isCurrent?: () => boolean } = {},
) {
    // A failed load is final for this page life: no script pass runs for a row that can never render.
    const unavailable = rendererFailure()
    if(unavailable !== null){
        throw unavailable
    }
    // Started now and awaited only before the style encoding, so the passes below run when they do with a loaded stack.
    const pendingRenderer = loadedRenderer() === null ? ensureRenderer() : null
    pendingRenderer?.catch(() => {})
    let firstParsed = ''
    const additionalAssetMode = (mode === 'back') ? 'back' : 'normal'
    let char = (typeof(charArg) === 'string') ? (findCharacterbyId(charArg)) : (charArg)

    if(char && char.type !== 'group'){
        data = await parseAdditionalAssets(data, char, additionalAssetMode, {
            ch: chatID
        })
        firstParsed = data
    }

    if(char){
        data = (await processScriptFull(char, data, 'editdisplay', chatID, cbsConditions, undefined, undefined, undefined, undefined, scriptCache)).data
    }

    if(firstParsed !== data && char && char.type !== 'group'){
        data = await parseAdditionalAssets(data, char, additionalAssetMode, {
            ch: chatID
        })
    }

    data = await parseInlayAssets(data ?? '')

    data = parseThoughtsAndTools(data)

    if(pendingRenderer !== null){
        await pendingRenderer
    }

    data = encodeStyle(data)
    if(mode === 'normal' || mode === 'notrim'){
        data = await renderHighlightableMarkdown(data, forTranslation)

        if(mode === 'notrim'){
            return data
        }
    }
    if(isCurrent && !isCurrent()){
        if(MEASURE){
            noteSanitizeSuperseded('parse')
        }
        return ''
    }
    // pretranslate output is the LLM translation input and its cache key, so it keeps the short placeholder path.
    // The display pass themes it afterwards.
    return trimMarkdown(data, { measureSource: 'parse', memo: mode === 'back', themeHiddenImages: mode !== 'pretranslate' })
}

const trimPurifyConfig = {
    ADD_TAGS: ["iframe", "style", "risu-style", "x-em", 'annotation', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'mfrac', 'msqrt'],
    ADD_ATTR: ["allow", "allowfullscreen", "frameborder", "scrolling", "risu-btn", "risu-ctrl", 'risu-form', 'risu-trigger', 'risu-mark', 'risu-id', 'x-hl-lang', 'x-hl-text'],
}

const trimPurifyDomConfig: Config & { RETURN_DOM: true } = { ...trimPurifyConfig, RETURN_DOM: true }

// Chat bodies are sanitized on dedicated instances configured once with setConfig, so the config is not
// re-parsed per call. The default instance is never setConfig'd, because its other callers pass per-call configs.
// Creation is lazy so that importing this module needs only `addHook` from the default instance.
let chatHtmlPurifier: Purifier | null = null
let chatDomPurifier: Purifier | null = null

function createTrimPurifier(cfg: Config): Purifier{
    const purifier = DOMPurify(window)
    registerTrimHooks(purifier)
    purifier.setConfig(cfg)
    return purifier
}

function trimHtmlPurifier(): Purifier{
    return chatHtmlPurifier ??= createTrimPurifier(trimPurifyConfig)
}

function trimDomPurifier(): Purifier{
    return chatDomPurifier ??= createTrimPurifier(trimPurifyDomConfig)
}

export function trimPurifiersForTests(){
    return { html: trimHtmlPurifier(), dom: trimDomPurifier(), config: trimPurifyConfig, domConfig: trimPurifyDomConfig }
}

// The two sanitize calls of `sanitizeTrimmed` read one pair, so a caller with another allowlist reuses the same
// style-decoding and image-theming path without touching the chat instances.
interface TrimPurifierPair{
    html: () => Purifier
    dom: () => Purifier
    domConfig: Config & { RETURN_DOM: true }
}

const chatPurifierPair: TrimPurifierPair = {
    html: trimHtmlPurifier,
    dom: trimDomPurifier,
    domConfig: trimPurifyDomConfig,
}

/**
 * Sanitizes `data`. With `deferLargeAssetImages` (Android chat bodies that scan for the result) an `<img>` whose `src` is
 * a whole-read asset URL (or an Android Blob inlay image URL registered with its size) of 8 MiB or more keeps that URL in `data-risu-deferred-src` and shows a placeholder source,
 * and an author's own `data-risu-deferred-src` is dropped. Without it the output is the same for every caller.
 */
export function trimMarkdown(data:string, opts?: {
    deferLargeAssetImages?: boolean
    /** Measurement only: names the caller in the sanitize counter. It never affects the output. */
    measureSource?: SanitizeSource
    /**
     * Opts in to the sanitize memo: the result for the same input and flags is reused. A memo call always reads
     * `hideAllImages`, so a reactive caller keeps that dependency on a hit. Without it nothing is memoized.
     */
    memo?: boolean
    /**
     * With `hideAllImages` on, redraws the hidden image placeholder in the painted color scheme (default true). Output
     * that is translation input or a cache key passes false and keeps the neutral placeholder path.
     */
    themeHiddenImages?: boolean
}){
    const measureStart = MEASURE ? performance.now() : 0
    // Read on every call, hit or miss, so a reactive caller tracks the scheme as it tracks `hideAllImages`.
    const hideAll = !!DBState.db?.hideAllImages
    const colors = hideAll && opts?.themeHiddenImages !== false
        ? (hiddenImageColorsFromProvider() ?? DBState.db?.colorScheme)
        : null
    const variant = colors ? hiddenImageThemeKey(colors) : ''
    const previous = deferLargeAssetImagesActive
    const previousPurity = sanitizePurity
    let memoHit = false
    try{
        // A style body is decoded by the renderer stack: without it nothing is emitted and nothing is memoized. The read
        // of the version makes a reactive caller re-run once the stack has loaded.
        if(typeof data === 'string' && data.includes('<risu-style') && loadedRenderer() === null){
            rendererVersion()
            ensureRenderer().catch(() => {})
            return ''
        }
        if(opts?.memo === true){
            if(typeof data === 'string' && data !== ''){
                const defer = opts.deferLargeAssetImages === true
                const stored = sanitizeMemoLookup(data, defer, hideAll, variant)
                if(stored !== undefined){
                    memoHit = true
                    if(MEASURE && memoVerifyEnabled()){
                        verifyMemoHit(data, defer, stored, opts.measureSource ?? 'other', colors)
                    }
                    return stored
                }
                const record: SanitizePurity = { pure: true }
                sanitizePurity = record
                deferLargeAssetImagesActive = defer
                const output = sanitizeTrimmed(data, colors)
                if(record.pure){
                    sanitizeMemoStore(data, defer, hideAll, output, variant)
                }
                else{
                    noteSanitizeMemoImpureSkip()
                }
                return output
            }
        }
        deferLargeAssetImagesActive = opts?.deferLargeAssetImages === true
        return sanitizeTrimmed(data, colors)
    }
    finally{
        deferLargeAssetImagesActive = previous
        sanitizePurity = previousPurity
        if(MEASURE){
            noteSanitize(opts?.measureSource ?? 'other', data ?? '', performance.now() - measureStart, typeof data === 'string' && data.includes('<risu-style'), opts?.deferLargeAssetImages === true, undefined, memoHit)
        }
    }
}

// Measurement only: re-sanitizes a memo hit and reports a difference. It runs under its own purity record, so its hook
// marks never reach an outer record, and it neither stores nor counts as a sanitize call.
function verifyMemoHit(data: string, defer: boolean, stored: string, source: SanitizeSource, colors: HiddenImageColors | null){
    const outer = sanitizePurity
    const outerDefer = deferLargeAssetImagesActive
    sanitizePurity = { pure: true }
    deferLargeAssetImagesActive = defer
    try{
        if(sanitizeTrimmed(data, colors) !== stored){
            noteMemoMismatch(source)
        }
    }
    finally{
        sanitizePurity = outer
        deferLargeAssetImagesActive = outerDefer
    }
}

function sanitizeTrimmed(data:string, colors: HiddenImageColors | null, purifiers: TrimPurifierPair = chatPurifierPair){

    if(!data){
        return ''
    }

    // Without a <risu-style> to decode or placeholders to theme there is no DOM
    // work left, so the plain string result is already final. Note the tag
    // itself is not trusted input: risu-style is in ADD_TAGS, so cards, model
    // output and user scripts can author one directly. Only its position in the
    // parsed tree is relied on.
    if(!data.includes('<risu-style') && !colors){
        return purifiers.html().sanitize(data)
    }

    // Decoded CSS must never be handed back to the HTML sanitizer as <style>
    // text: DOMPurify drops style nodes whose CSS contains '<' (SAFE_FOR_XML),
    // which silently deletes svg data-uris and markup-like content strings.
    // Take the DOM out of the sanitize we already run and swap the elements in
    // place instead, so the CSS never re-enters the HTML parser at all.
    // RETURN_DOM hands back the sanitized <body>, typed as Node. It is null only
    // for empty input, which the guard above already excludes.
    // The instance already holds this config and ignores the per-call argument; it is passed only so the
    // overload is typed as returning the DOM.
    const root = purifiers.dom().sanitize(data, purifiers.domConfig) as HTMLElement | null
    if(!root){
        return ''
    }

    // Only real <risu-style> elements are decoded. A <risu-style> that survived
    // inside an attribute value is not an element, so it is left as inert text
    // and a <style> tag can never be restored into an attribute context.
    for(const el of Array.from(root.querySelectorAll('risu-style'))){
        const decoded = decodeStyleContent(el.textContent ?? '')
        if(decoded.css === undefined){
            el.replaceWith(root.ownerDocument.createTextNode(decoded.fallback ?? ''))
            continue
        }
        const style = root.ownerDocument.createElement('style')
        // <style> is RAWTEXT, so '</style' is the only sequence that can end the
        // block early and leak the rest of the CSS as markup once this string is
        // parsed again ('\/' is still '/' inside CSS).
        style.textContent = decoded.css.replaceAll(/<\/(?=style)/gi, '<\\/')
        el.replaceWith(style)
    }

    if(colors){
        applyHiddenImageTheme(root, colors)
    }

    return root.innerHTML
}

// Onboarding HTML is the chat config plus exactly the four attributes the onboarding layer reads. They are kept off the
// chat instances, so a chat body can never carry a variable-writing attribute. Names match the constants of
// `src/ts/onboarding.ts`.
const onboardingPurifyConfig = {
    ...trimPurifyConfig,
    ADD_ATTR: [
        ...trimPurifyConfig.ADD_ATTR,
        'risu-change-var-name',
        'risu-change-var-value',
        'risu-change-var-mode',
        'risu-onboarding-action',
    ],
}

const onboardingPurifyDomConfig: Config & { RETURN_DOM: true } = { ...onboardingPurifyConfig, RETURN_DOM: true }

let onboardingHtmlPurifier: Purifier | null = null
let onboardingDomPurifier: Purifier | null = null

const onboardingPurifierPair: TrimPurifierPair = {
    html: () => onboardingHtmlPurifier ??= createTrimPurifier(onboardingPurifyConfig),
    dom: () => onboardingDomPurifier ??= createTrimPurifier(onboardingPurifyDomConfig),
    domConfig: onboardingPurifyDomConfig,
}

export function onboardingPurifiersForTests(){
    return {
        html: onboardingPurifierPair.html(),
        dom: onboardingPurifierPair.dom(),
        config: onboardingPurifyConfig,
        domConfig: onboardingPurifyDomConfig,
    }
}

// No memo and no deferral: the output is the same for every call with the same input and `hideAllImages` state.
function sanitizeOnboarding(data: string){
    const hideAll = !!DBState.db?.hideAllImages
    const colors = hideAll ? (hiddenImageColorsFromProvider() ?? DBState.db?.colorScheme) : null
    return sanitizeTrimmed(data, colors ?? null, onboardingPurifierPair)
}

/**
 * Renders onboarding or floating-button HTML: asset and CBS passes, then the onboarding allowlist. CBS goes through
 * `risuChatParser`, so the parse engine hook applies. There is no markdown pass and no script pass.
 */
export async function parseOnboardingHTML(data: string, char: character){
    const unavailable = rendererFailure()
    if(unavailable !== null){
        throw unavailable
    }
    // Started now and awaited only before the style encoding, as ParseMarkdown does.
    const pendingRenderer = loadedRenderer() === null ? ensureRenderer() : null
    pendingRenderer?.catch(() => {})
    data = await parseAdditionalAssets(data ?? '', char, 'normal', { ch: -1 })
    data = risuChatParser(data, { chara: char })
    data = await parseInlayAssets(data ?? '')
    if(pendingRenderer !== null){
        await pendingRenderer
    }
    data = encodeStyle(data)
    return sanitizeOnboarding(data)
}

const metaCodes = [
    '\u200B', //zero width space
    '\u200C', //zero width non-joiner
    '\u200D', //zero width joiner
    '\uFEFF', //zero width no-break space
    '\u2060', //word joiner
    '\u180E', //mongolian vowel separator
]

const encodedMetadataCache = new Map<string, string>()

function encodeMetadata(modelShortName:string){
    const metadata = '{' + [
        'risuai',
        modelShortName.toLocaleLowerCase().replace(/[^a-z]/g, ''),
    ].join('|') + '}'

    const cached = encodedMetadataCache.get(metadata)
    if(cached !== undefined){
        return cached
    }

    let encodedMetaCode = ''
    for(let i=0;i<metadata.length;i++){
        let byte = (metadata.charCodeAt(i) - 97).toString(6).padStart(2,'0')
        for(let j=0;j<byte.length;j++){
            switch(byte.charAt(j)){
                case '0':{
                    encodedMetaCode += metaCodes[0]
                    break
                }
                case '1':{
                    encodedMetaCode += metaCodes[1]
                    break
                }
                case '2':{
                    encodedMetaCode += metaCodes[2]
                    break
                }
                case '3':{
                    encodedMetaCode += metaCodes[3]
                    break
                }
                case '4':{
                    encodedMetaCode += metaCodes[4]
                    break
                }
                case '5':{
                    encodedMetaCode += metaCodes[5]
                    break
                }
            }
        }
    }

    encodedMetadataCache.set(metadata, encodedMetaCode)
    return encodedMetaCode
}

export function addMetadataToElement(data:string, modelShortName:string){
    if(!aiWatermarkingLawApplies()){
        return data
    }

    const encodedMetaCode = encodeMetadata(modelShortName)
    console.log('Encoded metadata:', encodedMetaCode.length, 'characters')
    console.log('This requires at least', Math.ceil(encodedMetaCode.length / 32), '<p> tags to store')

    let d =  data.replace(/\<p\>/g, (v) => {
        return '<p>' + encodedMetaCode
    })

    return d + encodedMetaCode
}

export async function postTranslationParse(data:string){
    if(loadedRenderer() === null){
        await ensureRenderer()
    }
    let lines = data.split('\n')

    for(let i=0;i<lines.length;i++){
        const trimed = lines[i].trim()
        if(trimed.startsWith('<')){
            lines[i] = trimed
        }
    }

    data = await renderHighlightableMarkdown(lines.join('\n'))
    return data
}

/**
 * Sanitizes HTML with the rules parseMarkdownSafe applies, without rendering
 * markdown. Anything that must be exactly as strict as parseMarkdownSafe output
 * goes through here so the two cannot drift.
 */
export function sanitizeMarkdownSafe(html:string, arg:{
    forbidTags?: string[],
} = {}) {
    return DOMPurify.sanitize(html, {
        FORBID_TAGS: ["a", "style", ...(arg.forbidTags || [])],
        FORBID_ATTR: ["style", "href", "class"]
    })
}

export function parseMarkdownSafe(data:string, arg:{
    forbidTags?: string[],
    forTranslation?: boolean,
} = {}) {
    return sanitizeMarkdownSafe(renderMarkdown(getMarkdownRenderers().md, data, { forTranslation: arg.forTranslation }), arg)
}


const styleRegex = /\<style\>(.+?)\<\/style\>/gms
function encodeStyle(txt:string){
    return txt.replaceAll(styleRegex, (f, c1) => {
        return "<risu-style>" + Buffer.from(c1).toString('hex') + "</risu-style>"
    })
}

export const STYLE_MEMO_MAX = 32
export const STYLE_MEMO_MAX_KEY = 32768
// Post-CBS style text, prefixed by the hideAllImages flag, to its scoped CSS. Only successful decodes are stored, so a parse failure is retried and
// `returnCSSError` is read on every failure.
const styleDecodeMemo = new Map<string, string>()

/**
 * Decodes one <risu-style> body into scoped CSS. Returns the CSS on its own so
 * the caller can put it into a real <style> element instead of a markup string.
 * On a CSS parse error the style is dropped and `fallback` holds the text that
 * takes its place.
 */
function decodeStyleContent(hexText:string):{css?:string, fallback?:string}{
    // Outside the try: a missing stack is not a CSS error and must not become the fallback text.
    const renderer = requireRenderer()
    try {
        let text = Buffer.from(hexText, 'hex').toString('utf-8')
        // The sanitize memo stores only a body CBS leaves unchanged: `isCbsIdentityText` is the check `risuChatParser`
        // itself uses to return its input as is, and it must see the text before CBS runs.
        if(sanitizePurity && !isCbsIdentityText(text)){
            sanitizePurity.pure = false
        }
        // CBS runs on every decode; the memo is keyed by its output, so a changed variable yields a new key.
        text = forkChatParser(text)
        // The scoped CSS depends on `hideAllImages`, so the flag is part of the key.
        const hideImages = !!DBState.db?.hideAllImages
        const memoKey = (hideImages ? 'h' : 'v') + text
        const memoized = styleDecodeMemo.get(memoKey)
        if(memoized !== undefined){
            return { css: memoized }
        }
        const decoded = renderer.scopeStyleSheet(text, hideImages)
        if(text.length <= STYLE_MEMO_MAX_KEY){
            if(styleDecodeMemo.size >= STYLE_MEMO_MAX){
                const oldest = styleDecodeMemo.keys().next()
                if(!oldest.done){
                    styleDecodeMemo.delete(oldest.value)
                }
            }
            styleDecodeMemo.set(memoKey, decoded)
        }
        return { css: decoded }
    } catch (error) {
        // The failure text depends on `returnCSSError`, which is not part of the memo key.
        if(sanitizePurity){
            sanitizePurity.pure = false
        }
        if(DBState.db.returnCSSError){
            return { fallback: `CSS ERROR: ${error}` }
        }
        return { fallback: "" }
    }
}

export async function hasher(data:Uint8Array){
    return sha256Hex(data)
}

export type CbsConditions = {
    firstmsg?:boolean
    chatRole?:string
}

let matcherInitialized = false


const matcherMap = new Map<string, RegisterCallback>()

function initMatcher(){
    if(matcherInitialized) return
    registerCBS({
        registerFunction: function (arg: {
            name: string;
            callback: RegisterCallback | 'doc_only';
            alias: string[];
            description: string;
            deprecated?: { message: string; since?: string; replacement?: string; };
            internalOnly?: boolean;
        }): void | Promise<void> {
            const callback = arg.callback
            if(callback === 'doc_only') {
                return
            }
            const names = [arg.name, ...arg.alias]
            for (const name of names) {
                matcherMap.set(name, callback)
            }
        },
        getDatabase: getDatabase,
        getUserName: getUserName,
        getPersonaPrompt: getPersonaPrompt,
        risuChatParser: forkChatParser,
        makeArray: makeArray,
        safeStructuredClone: safeStructuredClone,
        parseArray: parseArray,
        parseDict: parseDict,
        getChatVar: getChatVar,
        setChatVar: setChatVar,
        getGlobalChatVar: getGlobalChatVar,
        calcString: calcString,
        dateTimeFormat: dateTimeFormat,
        getModules: getModules,
        getModuleLorebooks: getModuleLorebooks,
        pickHashRand: pickHashRand,
        getSelectedCharID: () => {
            return get(selectedCharID)
        },
        getModelInfo: getModelInfo,
        callInternalFunction: function (args: string[]): string {
            return ''
        },
        isTauri: isTauri,
        isNodeServer: isNodeServer,
        isMobile: false,
        appVer: appVer,
    })
    matcherInitialized = true
}

// Whether `matcher` would resolve this name. The caller passes the name as `matcher` normalises it (lower case, with
// whitespace, `_` and `-` removed).
export function isRegisteredCbsName(name:string):boolean{
    initMatcher()
    return matcherMap.has(name)
}

function matcher (p1:string,matcherArg:matcherArg,vars:{[key:string]:string}|null = null ):{
    text:string,
    var:{[key:string]:string}
}|string|null {

    initMatcher()

    try {
        if(p1.startsWith('//')){
            return ''
        }
        if(p1.startsWith('? ')){
            const substring = p1.substring(2)
            return calcString(substring, matcherArg.subject).toString()
        }
        const colonIndex = p1.indexOf(':')
        let splited: string[]
        if(colonIndex !== -1 && p1[colonIndex + 1] === ':'){
            splited = p1.split('::')
        }
        else{
            splited = p1.split(':')
        }
        const name = splited[0].toLocaleLowerCase().replace(/[\s_-]/g, '')
        const args = splited.slice(1)
        const callback = matcherMap.get(name)
        if(callback){
            return callback(p1, matcherArg, args,vars)
        }
    } catch (error) {}

    return null
}

const legacyBlockMatcher = (p1:string,matcherArg:matcherArg) => {
    const bn = p1.indexOf('\n')

    if(bn === -1){
        return null
    }

    const logic = p1.substring(0, bn)
    const content = p1.substring(bn + 1)
    const statement = logic.split(" ", 2)

    switch(statement[0]){
        case 'if':{
            if(["","0","-1"].includes(statement[1])){
                return ''
            }
        
            return content.trim()
        }
    }

    return null
}

type blockMatch = 'ignore'|'parse'|'nothing'|'ifpure'|'pure'|'each'|'function'|'pure-display'|'normalize'|'escape'|'newif'|'newif-falsy'

function parseArray(p1:string): unknown[]{
    try {
        const arr = JSON.parse(p1)
        if(Array.isArray(arr)){
            return arr
        }
        return p1.split('§')
    } catch (error) {
        return p1.split('§')
    }
}

function parseDict(p1 :string): {[key:string]: unknown}{
    try {
        return JSON.parse(p1)
    } catch (error) {
        return {}
    }
}

function makeArray(p1: unknown[]): string{
    return JSON.stringify(p1.map((f) => {
        if(typeof(f) === 'string'){
            return f.replace(/::/g, '\\u003A\\u003A')
        }
        return f
    }))
}

// The body prefixes `blockStartMatcher` accepts as a block opener.
export const CBS_BLOCK_NAMES: readonly string[] = ['#if', '#when', '#pure', '#pure_display', '#puredisplay', '#code', '#escape', '#each', '#func']

function blockStartMatcher(p1:string,matcherArg:matcherArg):{type:blockMatch,type2?:string,funcArg?:string[],mode?:string}{
    if(p1.startsWith('#if') || p1.startsWith('#if_pure ')){
        const statement = p1.split(' ', 2)
        const state = statement[1]
        if(state === 'true' || state === '1'){
            return {
                type:   p1.startsWith('#if_pure') ? 'ifpure' :
                        'parse'
            }
        }
        return {type:'ignore'}
    }

    if(p1.startsWith('#when')){
        if(p1.startsWith('#when ')){
            const statement = p1.split(' ', 2)
            const state = statement[1]
            return {type: (state === 'true' || state === '1') ? 'newif' : 'newif-falsy'}
        }
        else if(p1.startsWith('#when::')){
            const statement = p1.split('::').slice(1)
            if(statement.length === 1){
                const state = statement[0]
                return {type: (state === 'true' || state === '1') ? 'newif' : 'newif-falsy'}
            }
            let mode: 'normal' | 'keep' | 'legacy' = 'normal'

            const isTruthy = (s:string) => {
                return s === 'true' || s === '1'
            }
            while(statement.length > 1){
                const condition = statement.pop()
                const operator = statement.pop()
                switch(operator){
                    case 'not':{
                        if(isTruthy(condition)){
                            statement.push('0')
                        }
                        else{
                            statement.push('1')
                        }
                        break
                    }
                    case 'keep':{
                        mode = 'keep'
                        statement.push(condition)
                        break
                    }
                    case 'legacy':{
                        mode = 'legacy'
                        statement.push(condition)
                        break
                    }
                    case 'and':{
                        const condition2 = statement.pop()
                        if(isTruthy(condition) && isTruthy(condition2)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'or':{
                        const condition2 = statement.pop()
                        if(isTruthy(condition) || isTruthy(condition2)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'is':{
                        const condition2 = statement.pop()
                        if(condition === condition2){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'isnot':{
                        const condition2 = statement.pop()
                        if(condition !== condition2){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'var':{
                        const variable = getChatVar(condition, matcherArg.subject)
                        if(isTruthy(variable)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'toggle':{
                        const variable = getGlobalChatVar('toggle_' + condition, matcherArg.subject)
                        if(isTruthy(variable)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'vis':{ //vis = variable is
                        const variable = getChatVar(statement.pop(), matcherArg.subject)
                        if(variable === condition){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'visnot':{ //visnot = variable is not
                        const variable = getChatVar(statement.pop(), matcherArg.subject)
                        if(variable !== condition){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'tis':{ //tis = toggle is
                        const variable = getGlobalChatVar('toggle_' + statement.pop(), matcherArg.subject)
                        if(variable === condition){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case 'tisnot':{ //tisnot = toggle is not
                        const variable = getGlobalChatVar('toggle_' + statement.pop(), matcherArg.subject)
                        if(variable !== condition){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case '>':{
                        const condition2 = statement.pop()
                        if(parseFloat(condition2) > parseFloat(condition)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case '<':{
                        const condition2 = statement.pop()
                        if(parseFloat(condition2) < parseFloat(condition)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case '>=':{
                        const condition2 = statement.pop()
                        if(parseFloat(condition2) >= parseFloat(condition)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    case '<=':{
                        const condition2 = statement.pop()
                        if(parseFloat(condition2) <= parseFloat(condition)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                    default:{
                        if(isTruthy(condition)){
                            statement.push('1')
                        }
                        else{
                            statement.push('0')
                        }
                        break
                    }
                }
            }

            const finalCondition = statement[0]
            if(isTruthy(finalCondition)){
                switch(mode){
                    case 'keep':{
                        return {type: 'newif', type2: 'keep'}
                    }
                    case 'legacy':{
                        return {type: 'parse'}
                    }
                    default:{
                        return {type: 'newif'}
                    }
                }
            }
            else{
                switch(mode){
                    case 'keep':{
                        return {type: 'newif-falsy', type2: 'keep'}
                    }
                    case 'legacy':{
                        return {type: 'ignore'}
                    }
                    default:{
                        return {type: 'newif-falsy'}
                    }
                }
            }
        }
        else{
            return {type: 'newif-falsy'}
        }
    }
    if(p1 === '#pure'){
        return {type:'pure'}
    }
    if(p1 === '#pure_display' || p1 === '#puredisplay'){
        return {type:'pure-display'}
    }
    if(p1 === '#code'){
        return {type:'normalize'}
    }
    if(p1.startsWith('#escape')){
        const t2 = p1.substring(7).trim()
        const mode = t2 === '::keep' ? 'keep' : undefined
        return {type:'escape', mode}
    }
    if(p1.startsWith('#each')){
        let t2 = p1.substring(5).trim()
        let mode: string | undefined
        if(t2.startsWith('::keep ')){
            mode = 'keep'
            t2 = t2.substring(7).trim()
        }
        if(t2.startsWith('as ')){
            t2 = t2.substring(3).trim()
        }
        return {type:'each', type2:t2, mode}
    }
    if(p1.startsWith('#func')){
        const statement = p1.split(' ')
        if(statement.length > 1){
            return {type:'function',funcArg:statement.slice(1)}
        }

    }

    return {type:'nothing'}
}

function trimLines(p1:string){
    return p1.split('\n').map((v) => {
        return v.trimStart()
    }).join('\n').trim()
}

function blockEndMatcher(p1:string,type:{type:blockMatch,type2?:string,mode?:string},matcherArg:matcherArg):string{
    const p1Trimmed = p1.trim() 
    switch(type.type){
        case 'pure':
        case 'pure-display':
        case 'function':{
            return p1Trimmed
        }
        case 'parse':{
            return trimLines(p1Trimmed)
        }
        case 'each':{
            if(type.mode === 'keep'){
                return p1
            }
            return trimLines(p1Trimmed)
        }
        case 'ifpure':{
            return p1
        }
        case 'newif':
        case 'newif-falsy':{
            const lines =  p1.split("\n")

            if(lines.length === 1){
                const elseIndex = p1.indexOf('{{:else}}')
                if(elseIndex !== -1){
                    if(type.type === 'newif'){
                        return p1.substring(0, elseIndex)
                    }
                    if(type.type === 'newif-falsy'){
                        return p1.substring(elseIndex + 9)
                    }
                }
                else{
                    if(type.type === 'newif'){
                        return p1
                    }
                    if(type.type === 'newif-falsy'){
                        return ''
                    }
                }
            }
            
            const elseLine = lines.findIndex((v) => {
                return v.trim() === '{{:else}}'
            })

            if(elseLine !== -1 && type.type === 'newif'){
                lines.splice(elseLine) //else line and everything after it is removed
            }
            if(elseLine !== -1 && type.type === 'newif-falsy'){
                lines.splice(0, elseLine + 1) //everything before else line is removed
            }
            if(elseLine === -1 && type.type === 'newif-falsy'){
                return ''
            }

            if(type.type2 !== 'keep'){
                while(lines.length > 0 && lines[0].trim() === ''){
                    lines.shift()
                }
                while(lines.length > 0 && lines[lines.length - 1].trim() === ''){
                    lines.pop()
                }
            }
            return lines.join('\n')
        }

        case 'normalize':{
            return p1Trimmed.trim().replaceAll('\n','').replaceAll('\t','')
            .replaceAll(/\\u([0-9A-Fa-f]{4})/g, (match, p1) => {
                return String.fromCharCode(parseInt(p1, 16))
            })
            .replaceAll(/\\(.)/g, (match, p1) => {
                switch(p1){
                    case 'n':
                        return '\n'
                    case 'r':
                        return '\r'
                    case 't':
                        return '\t'
                    case 'b':
                        return '\b'
                    case 'f':
                        return '\f'
                    case 'v':
                        return '\v'
                    case 'a':
                        return '\a'
                    case 'x':
                        return '\x00'
                    default:
                        return p1
                }
            })
        }
        case 'escape':{
            return risuEscape(type.mode === 'keep' ? p1 : p1Trimmed)
        }
        default:{
            return ''
        }
    }
}

// Nonzero while a measured outermost parse runs; nested parses are inside its time and are not counted again.
let cbsMeasureDepth = 0

function measuredRisuChatParser(da:string, arg:Parameters<typeof risuChatParser>[1]):string{
    const startT = performance.now()
    cbsMeasureDepth++
    let result:string
    try{
        result = risuChatParser(da, arg)
    }finally{
        cbsMeasureDepth--
    }
    const ms = performance.now() - startT
    noteCbsParse(cbsCallerOf(arg), ms, typeof da === 'string' ? da.length : 0, isCbsIdentityText(da))
    return result
}

export type RisuChatParserArg = {
    chatID?:number
    db?:Database
    chara?:string|character|groupChat
    rmVar?:boolean,
    var?:{[key:string]:string}
    tokenizeAccurate?:boolean
    consistantChar?:boolean
    visualize?:boolean,
    role?:string
    runVar?:boolean
    functions?:Map<string,{data:string,arg:string[]}>
    callStack?:number
    cbsConditions?:CbsConditions
    subject?:RunSubject
    // Set only by the parses that build the prompt; never read from `cbsConditions`.
    promptView?:PromptView
    // Set only by the display parses. The engine router reads it and nothing else decides eligibility.
    engineGroup?:'display'
}

// Pure: reads `arg` and the chat, writes nothing. The fork and an engine adapter resolve the character through this one function.
export function resolveParseChara(arg:RisuChatParserArg):character|string{
    const aChara = arg.chara
    let chara:character|string = null

    if(aChara){
        if(typeof(aChara) !== 'string' && aChara.type === 'group'){
            // With a target, the group's last speaker comes from the
            // target's own chat, never `aChara`'s -- a gone or ambiguous
            // target reads as no messages (an empty chat), not `aChara`'s
            // own live chat, and never throws.
            const groupChat = arg.subject ? arg.subject.resolve()?.chat : aChara.chats[aChara.chatPage]
            if(groupChat && groupChat.message.length > 0){
                const saying = groupChat.message.at(-1).saying ?? ''
                const gc = findCharacterbyId(saying)
                if(gc.name !== 'Unknown Character'){
                    chara = gc
                }
                else{
                    chara = memberRecord(aChara, saying)?.name ?? null
                }
            }
            else{
                chara = 'bot'
            }
        }
        else{
            chara = aChara
        }
    }
    if(arg.tokenizeAccurate){
        const db = arg.db ?? DBState.db
        const selchar = chara ?? db.characters[get(selectedCharID)]
        if(!selchar){
            chara = 'bot'
        }
    }

    return chara
}

// Engine seam. `null` (the default) sends every parse to the fork. A hook returns the rendered text, or
// `null` to refuse; a throw also counts as a refusal. Both re-render the whole text with the fork.
export type ParseEngineHook = (da:string, arg:RisuChatParserArg) => string|null
let parseEngineHook:ParseEngineHook|null = null

export function setParseEngineHook(hook:ParseEngineHook|null){
    parseEngineHook = hook
}

export function hasParseEngineHook():boolean{
    return parseEngineHook !== null
}

function dispatchParse(da:string, arg:RisuChatParserArg):string{
    const hook = parseEngineHook
    // A non-string input goes to the fork first: it throws as it always did, and an engine would return "".
    if(!hook || typeof da !== 'string'){
        return forkChatParser(da, arg)
    }
    const savedCallStack = arg.callStack
    const savedFunctions = arg.functions
    arg.callStack = (arg.callStack ?? 0) + 1
    if(arg.callStack > 20){
        return 'ERROR: Call stack limit reached'
    }
    try{
        const out = hook(da, {...arg})
        if(typeof out === 'string'){
            return out
        }
    }
    catch(e){}
    // The fork runs on the caller's own object: callers that reuse one options object depend on its depth count.
    arg.callStack = savedCallStack
    arg.functions = savedFunctions
    return forkChatParser(da, arg)
}

export function risuChatParser(da:string, arg:RisuChatParserArg = {}):string{
    if(MEASURE && cbsMeasureDepth === 0){
        return measuredRisuChatParser(da, arg)
    }
    return dispatchParse(da, arg)
}

function forkChatParser(da:string, arg:RisuChatParserArg = {}):string{
    const chatID = arg.chatID ?? arg.promptView?.at ?? -1
    const db = arg.db ?? DBState.db
    const chara = resolveParseChara(arg)

    // A parse that starts during an engine render discards that render, so the JS parse below never applies a write
    // the engine's render also applies.
    refuseNestedParse()

    // The engine renders an outermost string parse; nested registry and `call::` parses stay on the JS parser, and
    // identity text keeps the caller's depth increment below.
    if(typeof da === 'string' && !isCbsIdentityText(da) && !db?.useLegacyCBS && isRapidCBSReady() && !arg.functions && !arg.var && !arg.callStack){
        const out = tryRapidCBS(da, {
            chatID,
            db,
            chara,
            consistantChar: arg.consistantChar ?? false,
            role: arg.role,
            cbsConditions: arg.cbsConditions ?? {},
            runVar: arg.runVar ?? false,
            rmVar: arg.rmVar ?? false,
            tokenizeAccurate: arg.tokenizeAccurate ?? false,
            visualize: arg.visualize ?? false,
            compat: 'panpka',
            subject: arg.subject,
            promptView: arg.promptView,
        })
        if(out !== null){
            return out
        }
    }

    arg.callStack = (arg.callStack ?? 0) + 1

    if(arg.callStack > 20){
        return 'ERROR: Call stack limit reached'
    }

    // Text without a macro, a `{#` or a role tag passes the scan below unchanged. The depth
    // count above still runs first: callers that reuse one options object depend on it.
    if(isCbsIdentityText(da)){
        return da
    }

    let nested:string[] = [""]
    let stackType = new Uint8Array(512)
    let pureModeNest:Map<number,boolean> = new Map()
    let pureModeNestType:Map<number,string> = new Map()
    let blockNestType:Map<number,{
        type:blockMatch,
        type2?:string
        funcArg?:string[]
        mode?:string
    }> = new Map()
    let commentMode = false
    let commentLatest:string[] = [""]
    let commentV = new Uint8Array(512)
    let thinkingMode = false
    let tempVar:{[key:string]:string} = {}
    let functions:Map<string,{
        data:string,
        arg:string[]
    }> = arg.functions ?? (new Map())

    const matcherObj = {
        chatID: chatID,
        chara: chara,
        rmVar: arg.rmVar ?? false,
        db: db,
        var: arg.var ?? null,
        tokenizeAccurate: arg.tokenizeAccurate ?? false,
        displaying: arg.visualize ?? false,
        role: arg.role,
        runVar: arg.runVar ?? false,
        consistantChar: arg.consistantChar ?? false,
        cbsConditions: arg.cbsConditions ?? {},
        callStack: arg.callStack,
        subject: arg.subject,
        promptView: arg.promptView,
        getNested: () => {
            return nested
        },
        setNestedRoot: (val:string) => {
            nested[0] = val
        }
    }

    da = da.replace(/\<(user|char|bot)\>/gi, '{{$1}}')
    const cursor = new CbsScanCursor(da)

    const isPureMode = () => {
        return pureModeNest.size > 0
    }

    while(!cursor.done){
        switch(cursor.char()){
            case '{':{
                if(cursor.peek() !== '{' && cursor.peek() !== '#'){
                    nested[0] += cursor.char()
                    break
                }
                cursor.advance()
                nested.unshift('')
                stackType[nested.length] = 1
                break
            }
            case '#':{
                //legacy if statement, deprecated
                if(cursor.peek() !== '}' || nested.length === 1 || stackType[nested.length] !== 1){
                    nested[0] += cursor.char()
                    break
                }
                cursor.advance()
                const dat = nested.shift()
                const mc = legacyBlockMatcher(dat, matcherObj)
                nested[0] += mc ?? `{#${dat}#}`
                break
            }
            case '}':{
                if(cursor.peek() !== '}' || nested.length === 1 || stackType[nested.length] !== 1){
                    nested[0] += cursor.char()
                    break
                }
                cursor.advance()
                const dat = nested.shift()
                if(dat.startsWith('#') || dat.startsWith(':')){
                    if(isPureMode()){
                        nested[0] += `{{${dat}}}`
                        if (dat !== ':else') {
                            nested.unshift('')
                            stackType[nested.length] = 6
                        }
                        break
                    }
                    const matchResult = blockStartMatcher(dat, matcherObj)
                    if(matchResult.type === 'nothing'){
                        nested[0] += `{{${dat}}}`
                        break
                    }
                    else{
                        nested.unshift('')
                        stackType[nested.length] = 5
                        blockNestType.set(nested.length, matchResult)
                        if( matchResult.type === 'ignore' || matchResult.type === 'pure' ||
                            matchResult.type === 'each' || matchResult.type === 'function' ||
                            matchResult.type === 'pure-display' || matchResult.type === 'escape'
                        ){
                            pureModeNest.set(nested.length, true)
                            pureModeNestType.set(nested.length, "block")
                        }
                        break
                    }
                }
                if(dat.startsWith('/') && !dat.startsWith('//')){
                    if(stackType[nested.length] === 5){
                        const blockType = blockNestType.get(nested.length)
                        if( blockType.type === 'ignore' || blockType.type === 'pure' ||
                            blockType.type === 'each' || blockType.type === 'function' ||
                            blockType.type === 'pure-display' || blockType.type === 'escape'
                        ){
                            pureModeNest.delete(nested.length)
                            pureModeNestType.delete(nested.length)
                        }
                        blockNestType.delete(nested.length)
                        const dat2 = nested.shift()
                        const matchResult = blockEndMatcher(dat2, blockType, matcherObj)
                        if(blockType.type === 'each'){
                            const asIndex = blockType.type2.lastIndexOf(' as ')
                            let sub = blockType.type2.substring(asIndex + 4).trim()
                            let array = parseArray(blockType.type2.substring(0, asIndex))
                            if(asIndex === -1){
                                //compability mode
                                const subind = blockType.type2.lastIndexOf(' ')
                                if(subind === -1){
                                    break
                                }
                                sub = blockType.type2.substring(subind + 1)
                                array = parseArray(blockType.type2.substring(0, subind))
                            }
                            let added = ''
                            for(let i = 0; i < array.length; i++) {
                                added += matchResult.replaceAll(`{{slot::${sub}}}`, typeof(array[i]) === 'string' ? array[i] as string : JSON.stringify(array[i]))
                            }
                            cursor.insertAfterCurrent(blockType.mode === 'keep' ? added : added.trim())
                            break
                        }
                        if(blockType.type === 'function'){
                            console.log(matchResult)
                            functions.set(blockType.funcArg[0], {
                                data: matchResult,
                                arg: blockType.funcArg.slice(1)
                            })
                            break
                        }
                        if(blockType.type === 'pure-display'){
                            nested[0] += matchResult.replaceAll('{{', '\\{\\{').replaceAll('}}', '\\}\\}')
                            break
                        }
                        if(matchResult === ''){
                            break
                        }
                        nested[0] += matchResult
                        break
                    }
                    if(stackType[nested.length] === 6){
                        const sft = nested.shift()
                        nested[0] += sft + `{{${dat}}}`
                        break
                    }
                }
                if(dat.startsWith('call::')){
                    if(arg.callStack && arg.callStack > 20){
                        nested[0] += `ERROR: Call stack limit reached`
                        break
                    }
                    const argData = dat.split('::').slice(1)
                    const funcName = argData[0]
                    const func = functions.get(funcName)
                    console.log(func)
                    if(func){
                        let data = func.data
                        for(let i = 0;i < argData.length;i++){
                            data = data.replaceAll(`{{arg::${i}}}`, argData[i])
                        }
                        arg.functions = functions
                        nested[0] += forkChatParser(data, arg)
                        break
                    }
                }
                const mc = isPureMode() ? null :matcher(dat, matcherObj, tempVar)
                if(!mc && mc !== ''){
                    nested[0] += `{{${dat}}}`
                }
                else if(typeof(mc) === 'string'){
                    nested[0] += mc
                }
                else{
                    nested[0] += mc.text
                    tempVar = mc.var
                    if(tempVar['__force_return__']){
                        return tempVar['__return__'] ?? 'null'
                    }
                }
                break
            }
            default:{
                nested[0] += cursor.char()
                break
            }
        }
        cursor.advance()
    }
    if(commentMode){
        nested = commentLatest
        stackType = commentV
        if(thinkingMode){
            nested[0] += `<div>Thinking...</div>`
        }
        commentMode = false
    }
    if(nested.length === 1){
        return nested[0]
    }
    let result = ''
    while(nested.length > 1){
        let dat = (stackType[nested.length] === 1) ? '{{' : "<"
        dat += nested.shift()
        result = dat + result
    }
    return nested[0] + result
}

export function applyMarkdownToNode(node: Node) {
    requireRenderer()
    if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        if (text) {
            let markdown = renderMarkdown(getMarkdownRenderers().mdLiteral, text, { literalText: true, inlineParagraph: true });
            if (markdown !== text) {
                const span = node.ownerDocument.createElement('span');
                span.innerHTML = markdown;
                
                // inherit inline style from the parent node
                const parentStyle = (node.parentNode as HTMLElement)?.style;
                if(parentStyle){
                    for(let i=0;i<parentStyle.length;i++){
                        span.style.setProperty(parentStyle[i], parentStyle.getPropertyValue(parentStyle[i]))
                    }   
                }
                (node as Element)?.replaceWith(span);
                return
            }
        }
    } else {
        for (const child of node.childNodes) {
            applyMarkdownToNode(child);
        }
    }
}
