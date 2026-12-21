import markdownit from 'markdown-it'
import katex from 'katex'
import hljs from 'highlight.js/lib/core'
import css, { type CssAtRuleAST } from '@adobe/css-tools'
import cssSelectorParser from 'postcss-selector-parser'
import { language } from 'src/lang'
import { sceneBreakPlugin } from './sceneBreak'
import { hideStyleRuleImages } from './hideImages'

// The third-party renderer stack. This module is a leaf: nothing eager imports it statically, it imports nothing from
// the parser except the import-free hideImages leaf, and it is reached only through the renderer loader in rendererChunk.svelte.ts.

const markdownItOptions = {
    html: true,
    breaks: true,
    linkify: false,
    typographer: true,
    quotes: '\u{E9b0}\u{E9b1}\u{E9b2}\u{E9b3}', //placeholder characters to convert to real quotes
}

export interface MarkdownRenderers {
    md: markdownit
    mdHighlight: markdownit
    mdLiteral: markdownit
}

/** The markers of a fenced block, owned by the parser that also reads them back. */
export interface FenceMarkers {
    start: (nonce:string, index:number) => string
    end: (nonce:string, index:number) => string
}

let markdownRenderers: MarkdownRenderers | undefined

/** Built on first use: constructing and configuring the three instances stays out of the load itself. */
export function renderers(markers: FenceMarkers): MarkdownRenderers {
    if(markdownRenderers){
        return markdownRenderers
    }
    const md = markdownit(markdownItOptions)
    const mdHighlight = markdownit(markdownItOptions)

    // Renders text that is not markup: html:false makes markdown-it escape `<`, and
    // the entity rule is off so `&name;` stays text.
    const mdLiteral = markdownit({ ...markdownItOptions, html: false })

    md.disable(['code'])
    mdHighlight.disable(['code'])
    mdLiteral.disable(['code', 'entity'])

    md.use(sceneBreakPlugin)
    mdHighlight.use(sceneBreakPlugin)
    mdLiteral.use(sceneBreakPlugin)

    // The DOM translator uses the break element itself as the line boundary.
    for (const renderer of [md.renderer, mdHighlight.renderer]) {
        for (const name of ['softbreak', 'hardbreak'] as const) {
            const renderBreak = renderer.rules[name]!
            renderer.rules[name] = (tokens, index, options, env, self) => {
                const html = renderBreak(tokens, index, options, env, self)
                return env.omitMarkdownBreakNewline ? html.replace(/\n$/, '') : html
            }
        }
    }

    // A fenced block with a language becomes a marker-delimited span when the render carries
    // a capture; renderHighlightableMarkdown turns each span into its final block. The language
    // is read the way markdown-it reads it and is kept in the capture, never in the markup.
    const defaultFence = mdHighlight.renderer.rules.fence!
    mdHighlight.renderer.rules.fence = (tokens, index, options, env, self) => {
        const token = tokens[index]
        const info = token.info ? mdHighlight.utils.unescapeAll(token.info).trim() : ''
        const lang = info ? info.split(/(\s+)/g)[0] : ''
        const capture: { nonce:string, langs:string[] } | undefined = env?.fenceCapture
        if(!capture || !lang){
            return defaultFence(tokens, index, options, env, self)
        }
        const captured = capture.langs.push(lang) - 1
        return markers.start(capture.nonce, captured) + token.content + markers.end(capture.nonce, captured) + '\n'
    }
    markdownRenderers = { md, mdHighlight, mdLiteral }
    return markdownRenderers
}

/** Throws when KaTeX cannot render `content`, so the caller decides what the failed span becomes. */
export function renderKatexMathml(content:string):string{
    return katex.renderToString(content, {
        displayMode: false,
        throwOnError: true,
        output: 'mathml'
    })
}

// Returns the final markup for one code block. Every path escapes `code`: a
// language that cannot be used, a module that fails to load and a highlight
// error all give the plain escaped block, never the raw body.
export async function highlightBlock(rawLang:string, code:string, escapeHtml:(text:string) => string):Promise<string>{
    const plainBlock = () => `<pre><code>${escapeHtml(code)}</code></pre>`
    try {
        if(!/^[A-Za-z0-9_+#.-]+$/.test(rawLang)){
            return plainBlock()
        }
        let lang = rawLang
        //import language if not already loaded
        //we do not refactor this to a function because we want to keep vite to only import the languages that are needed
        let languageModule: typeof import('highlight.js/lib/languages/*')|null = null
        let fileExt = ''

        switch(lang){
            case 'bash':{
                fileExt = 'sh'
                lang = 'bash'
                if(!hljs.getLanguage('bash')){
                    languageModule = await import('highlight.js/lib/languages/bash')
                }
                break
            }
            case 'c':
            case 'cpp':{
                fileExt = lang
                lang = 'cpp'
                if(!hljs.getLanguage('cpp')){
                    languageModule = await import('highlight.js/lib/languages/cpp')
                }
                break
            }
            case 'cs':
            case 'csharp':{
                fileExt = 'cs'
                lang = 'csharp'
                if(!hljs.getLanguage('csharp')){
                    languageModule = await import('highlight.js/lib/languages/csharp')
                }
                break
            }
            case 'css':{
                fileExt = 'css'
                lang = 'css'
                if(!hljs.getLanguage('css')){
                    languageModule = await import('highlight.js/lib/languages/css')
                }
                break
            }
            case 'dart':{
                fileExt = 'dart'
                lang = 'dart'
                if(!hljs.getLanguage('dart')){
                    languageModule = await import('highlight.js/lib/languages/dart')
                }
                break
            }
            case 'html':
            case 'svg':
            case 'xml':{
                fileExt = lang
                lang = 'xml'
                if(!hljs.getLanguage('xml')){
                    languageModule = await import('highlight.js/lib/languages/xml')
                }
                break
            }
            case 'java':{
                fileExt = 'java'
                lang = 'java'
                if(!hljs.getLanguage('java')){
                    languageModule = await import('highlight.js/lib/languages/java')
                }
                break
            }
            case 'js':
            case 'jsx':
            case 'javascript':{
                fileExt = 'js'
                lang = 'javascript'
                if(!hljs.getLanguage('javascript')){
                    languageModule = await import('highlight.js/lib/languages/javascript')
                }
                break
            }
            case 'json':{
                fileExt = 'json'
                lang = 'json'
                if(!hljs.getLanguage('json')){
                    languageModule = await import('highlight.js/lib/languages/json')
                }
                break
            }
            case 'lua':{
                fileExt = 'lua'
                lang = 'lua'
                if(!hljs.getLanguage('lua')){
                    languageModule = await import('highlight.js/lib/languages/lua')
                }
                break
            }
            case 'markdown':
            case 'md':{
                fileExt = 'md'
                lang = 'markdown'
                if(!hljs.getLanguage('markdown')){
                    languageModule = await import('highlight.js/lib/languages/markdown')
                }
                break
            }
            case 'py':
            case 'python':{
                fileExt = 'py'
                lang = 'python'
                if(!hljs.getLanguage('python')){
                    languageModule = await import('highlight.js/lib/languages/python')
                }
                break
            }
            case 'rust':{
                fileExt = 'rs'
                lang = 'rust'
                if(!hljs.getLanguage('rust')){
                    languageModule = await import('highlight.js/lib/languages/rust')
                }
                break
            }
            case 'shell':{
                fileExt = 'sh'
                lang = 'shell'
                if(!hljs.getLanguage('shell')){
                    languageModule = await import('highlight.js/lib/languages/shell')
                }
                break
            }
            case 'ts':
            case 'tsx':
            case 'typescript':{
                fileExt = 'ts'
                lang = 'typescript'
                if(!hljs.getLanguage('typescript')){
                    languageModule = await import('highlight.js/lib/languages/typescript')
                }
                break
            }
            case 'txt':
            case 'vtt':{
                fileExt = lang
                lang = 'plaintext'
                if(!hljs.getLanguage('plaintext')){
                    languageModule = await import('highlight.js/lib/languages/plaintext')
                }
                break
            }
            case 'yaml':{
                fileExt = 'yml'
                lang = 'yaml'
                if(!hljs.getLanguage('yaml')){
                    languageModule = await import('highlight.js/lib/languages/yaml')
                }
                break
            }
            case 'risuerror':{
                lang = 'error'
                fileExt = 'error'
                break
            }
            default:{
                lang = 'none'
                fileExt = 'none'
            }
        }
        if(languageModule){
            hljs.registerLanguage(lang, languageModule.default)
        }
        if(lang === 'none'){
            return plainBlock()
        }
        if(lang === 'error'){
            return `<div class="risu-error"><h1>${language.error}</h1>${escapeHtml(code)}</div>`
        }
        const highlighted = hljs.highlight(code, {
            language: lang,
            ignoreIllegals: true
        }).value
        return `<pre class="hljs" x-hl-lang="${fileExt}"><code>${highlighted}</code></pre>`
    } catch (error) {
        return plainBlock()
    }
}

// The processor keeps no state between runs, so one instance serves every selector.
const styleSelectorProcessor = cssSelectorParser((root) => {
    root.walkClasses((classes) => {
        if(classes.type === 'class' && !classes.value.startsWith('x-risu-')){
            classes.value = 'x-risu-' + classes.value
        }
    })
})

function decodeStyleRule(rule:CssAtRuleAST){
    if(rule.type === 'rule'){
        if(rule.selectors){
            for(let i=0;i<rule.selectors.length;i++){
                let slt:string = rule.selectors[i]
                if(slt){

                    slt = styleSelectorProcessor.processSync(slt)

                    rule.selectors[i] = ".chattext " + slt
                }
            }
        }
    }
    if(rule.type === 'media' || rule.type === 'supports' || rule.type === 'document' || rule.type === 'host' || rule.type === 'container' ){
        for(let i=0;i<rule.rules.length;i++){
            rule.rules[i] = decodeStyleRule(rule.rules[i])
        }
    }
    if(rule.type === 'import'){
       if(rule.import.startsWith('data:')){
            rule.import = 'data:,'
       }
    }
    return rule
}

/** Scopes one stylesheet to the chat text, hiding its image urls when `hideImages` is set. Throws on a CSS parse error. */
export function scopeStyleSheet(text:string, hideImages:boolean):string{
    const ast = css.parse(text)
    const rules = ast?.stylesheet?.rules
    if(rules){
        for(let i=0;i<rules.length;i++){
            rules[i] = decodeStyleRule(rules[i])
            if(hideImages){
                hideStyleRuleImages(rules[i])
            }
        }
        ast.stylesheet.rules = rules
    }
    return css.stringify(ast, {
        indent: '',
        compress: true,
    })
}
