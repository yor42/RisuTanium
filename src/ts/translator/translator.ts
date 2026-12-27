import { get } from "svelte/store"
import { parseChatML } from "../parser/chatML";
import { getDatabase, type character, type customscript, type groupChat } from "../storage/database.svelte"
import {
    defaultTranslatorPrompt,
    getCurrentTranslatorPresetFromState,
    type TranslatorPreset,
} from "./presets";
import { globalFetch } from "../globalApi.svelte"
import { isTauri, isNodeServer } from "src/ts/platform"
import { alertError } from "../alert"
import { resolveSecret, resolveSecretForProxy } from "../secretRef"
import { currentServiceKey } from "../process/request/secretKey"
import { isKeyReadStop } from "../connections/serviceKeys"
import { language } from "../../lang"
import { withInFlight } from "../process/inFlightWork"
import { loadRequestModule, peekRequestModule, type RequestModule } from "../process/sendChunk"
import { asError } from "../chunkLoader"
import { createModuleFailureMemory, ensureCurrentModules } from "../process/moduleEnsure"
import { hasModuleStubs } from "../process/moduleRefList"
import type { OpenAIChat } from "../process/index.svelte"
import { applyMarkdownToNode, risuChatParser, type simpleCharacterArgument } from "../parser/parser.svelte"
import { ensureRenderer, loadedRenderer } from "../parser/rendererChunk.svelte"
import { selectedCharID } from "../stores.svelte"
import { getModuleRegexScripts } from "../process/modules"
import { getNodetextToSentence, sleep } from "../util"
import { processScriptFull } from "../process/scripts"
import { effectiveRegexFlag } from "../process/effectiveRegexFlag"
import { isGeneratingIn, type RunSubject } from "../process/chatOrigin"
import localforage from "localforage"
import sendSound from '../../etc/send.mp3'

let cache={
    origin: [''],
    trans: ['']
}
// Unbounded for the life of the session otherwise — cap it and evict the oldest
// entries (FIFO) once the limit is hit, so a long session doesn't accumulate one
// entry per unique string translated forever.
const TRANSLATE_CACHE_MAX_ENTRIES = 500

let bergamotTranslate: (text: string, from: string, to: string, html?: boolean) => Promise<string>|null = null

export const LLMCacheStorage = localforage.createInstance({
    name: "LLMTranslateCache"
})

let waitTrans = 0

// What translateLLM returns when the referenced modules did not load. It is never text, so no caller can cache it or
// show it, and it is not an ERR:: string, so no caller alerts a second time.
const TRANSLATE_STOPPED = Symbol('translate-stopped')

// One translation run: a call into runTranslator or translateHTML. The module wait happens at the run's first request
// (a cache hit needs no module) and its outcome covers every later chunk of the run.
interface TranslateRun {
    state: 'unchecked' | 'ready' | 'stopped'
}

// Remembers failed stubs for the translator only. The translator alerts at most once per memory period; on chat open
// the module trigger's own alert for the same failure can come first (two alertError calls, shown as one notice
// because the alert store is replaced). Runs started while the first check loads wait on it and stop quietly.
const translatorMemory = createModuleFailureMemory()

export function getCurrentTranslatorPreset(): TranslatorPreset {
    return getCurrentTranslatorPresetFromState(getDatabase())
}

export async function translate(text:string, reverse:boolean) {
    let db = getDatabase()
    if(!reverse){
        const ind = cache.origin.indexOf(text)
        if(ind !== -1){
            return cache.trans[ind]
        }
    }
    else{
        const ind = cache.trans.indexOf(text)
        if(ind !== -1){
            return cache.origin[ind]
        }
    }

    return runTranslator(text, reverse, db.translator,db.aiModel.startsWith('novellist') ? 'ja' : 'en')
}

/** Translates `text` under an in-flight token that ends however the translator settles. */
export function runTranslator(text:string, reverse:boolean, from:string,target:string, exarg?:{translatorNote?:string}) {
    return withInFlight('translate', () => runTranslatorUntracked(text, reverse, from, target, exarg))
}

async function runTranslatorUntracked(text:string, reverse:boolean, from:string,target:string, exarg?:{translatorNote?:string}) {
    const arg = {

        from: reverse ? from : target,

        to: reverse ? target : from,

        host: 'translate.googleapis.com',

        translatorNote: exarg?.translatorNote
    }
    const texts = text.split('\n')
    let chunks:[string,boolean][] = [['', true]]

    for(let i = 0; i < texts.length; i++){
        if( texts[i].startsWith('{{img')
            || texts[i].startsWith('{{raw')
            || texts[i].startsWith('{{video')
            || texts[i].startsWith('{{audio')
            && texts[i].endsWith('}}')
            || texts[i].length === 0){
            chunks.push([texts[i], false])
            chunks.push(["", true])
        }
        else{
            chunks[chunks.length-1][0] += texts[i]
        }
    }

    let fullResult:string[] = []
    const run: TranslateRun = { state: 'unchecked' }

    for(const chunk of chunks){
        if(chunk[1]){
            const trimed = chunk[0].trim();
            if(trimed.length === 0){
                fullResult.push(chunk[0])
                continue
            }
            const result = await translateMain(trimed, arg, run);

            if(result === TRANSLATE_STOPPED){
                // Leaves before the session cache push below, so a stopped run serves nothing stale next time.
                return text
            }

            if(result.startsWith('ERR::')){
                alertError(result)
                return text
            }


            fullResult.push(result.trim())
        }
        else{
            fullResult.push(chunk[0])
        }
    }

    const result = fullResult.join("\n").trim()

    cache.origin.push(reverse ? result : text)

    cache.trans.push(reverse ? text : result)

    while(cache.origin.length > TRANSLATE_CACHE_MAX_ENTRIES){
        cache.origin.shift()
        cache.trans.shift()
    }

    return result

}

/**
 * Translates `text` into the display language with one translator request, for text that is spoken rather than shown.
 * Unlike runTranslator it does not split on newlines and leaves the session cache alone. It returns `text` when the
 * run stopped or produced nothing usable, and alerts on an ERR:: result as runTranslator does; a thrown failure is left
 * to the caller.
 */
export function translateWholeText(text:string, opts:{translatorNote?:string} = {}):Promise<string> {
    return withInFlight('translate', async () => {
        const db = getDatabase()
        const trimmed = text.trim()
        if(trimmed.length === 0){
            return text
        }
        const arg = {
            from: db.translatorType === 'llm'
                ? db.translatorInputLanguage
                : (db.aiModel.startsWith('novellist') ? 'ja' : 'en'),
            to: db.translator || 'en',
            host: 'translate.googleapis.com',
            translatorNote: opts.translatorNote
        }
        const result = await translateMain(trimmed, arg, { state: 'unchecked' })
        if(result === TRANSLATE_STOPPED || typeof result !== 'string'){
            return text
        }
        if(result.startsWith('ERR::')){
            alertError(result)
            return text
        }
        return result.trim().length > 0 ? result.trim() : text
    })
}

async function translateMain(text:string, arg:{from:string, to:string, host:string, translatorNote?:string}, run:TranslateRun){
    let db = getDatabase()
    if(db.translatorType === 'llm'){
        const tr = arg.to || 'en'
        return translateLLM(text, {to: tr, from: arg.from, translatorNote: arg.translatorNote}, run)
    }
    if(db.translatorType === 'deepl'){
        const body = {
            text: [text],
            target_lang: arg.to.toLocaleUpperCase(),
        }
        let url = db.deeplOptions.freeApi ? "https://api-free.deepl.com/v2/translate" : "https://api.deepl.com/v2/translate"
        let deeplKey: string
        try {
            deeplKey = await resolveSecretForProxy(await currentServiceKey('deeplOptions.key', db))
        } catch (error) {
            if(isKeyReadStop(error)){
                return 'ERR::' + error.message
            }
            throw error
        }
        const f = await globalFetch(url, {
            headers: {
                "Authorization": "DeepL-Auth-Key " + deeplKey,
                "Content-Type": "application/json"
            },
            body: body
        })

        if(!f.ok){
            return 'ERR::DeepL API Error' + (await f.data)
        }
        return f.data.translations[0].text

    }
    if(db.translatorType === 'deeplX'){
        if(!db.noWaitForTranslate){
            if(waitTrans - Date.now() > 0){
                const waitTime = waitTrans - Date.now()
                waitTrans = Date.now() + 3000
                await sleep(waitTime)
            }
        }

        let url = db.deeplXOptions.url ?? 'http://localhost:1188'

        if(url.endsWith('/')){
            url = url.slice(0, -1)
        }

        if(!url.endsWith('/translate')){
            url += '/translate'
        }

        let headers = { "Content-Type": "application/json" }

        const body = {text: text, target_lang: arg.to.toLocaleUpperCase(), source_lang: arg.from.toLocaleUpperCase()}

    
        try {
            const storedToken = await currentServiceKey('deeplXOptions.token', db)
            if(storedToken.trim() !== '') {
                headers["Authorization"] = "Bearer " + await resolveSecret(storedToken)
            }
        } catch (error) {
            if(isKeyReadStop(error)){
                return 'ERR::' + error.message
            }
            throw error
        }
        
        //Since the DeepLX API is non-CORS restricted, we can use the plain fetch function
        const f = await globalFetch(url, { method: "POST", headers: headers, body: body, plainFetchForce:true })

        if(!f.ok){ return 'ERR::DeepLX API Error' + (await f.data) }

        return f.data.data;
    }
    if(db.translatorType == "bergamot") {
        if(!bergamotTranslate){
            const bergamotTranslator = await import('./bergamotTranslator')
            bergamotTranslate = bergamotTranslator.bergamotTranslate
        }

        return bergamotTranslate(text, arg.from, arg.to, false);
    }
    if(db.useExperimentalGoogleTranslator){

        const hqAvailable = isTauri || isNodeServer || userScriptFetch

        if(hqAvailable){
            try {
                const ua = navigator.userAgent
                const d = await globalFetch(`https://translate.google.com/m?tl=${arg.to}&sl=${arg.from}&q=${encodeURIComponent(text)}`, {
                    headers: {
                        "User-Agent": ua,
                        "Accept": "*/*",
                    },
                    method: "GET",
                })
                const parser = new DOMParser()
                const dom = parser.parseFromString(d.data, 'text/html')
                const result = dom.querySelector('.result-container')?.textContent?.trim()
                if(result){
                    return result
                }
            } catch (error) {
                
            }
        }
    }


    const url = `https://${arg.host}/translate_a/single?client=gtx&dt=t&sl=${db.translatorInputLanguage}&tl=${arg.to}&q=` + encodeURIComponent(text)



    const f = await fetch(url, {

        method: "GET",

    })

    const res = await f.json()

    

    if(typeof(res) === 'string'){

        return res as unknown as string

    }

    if((!res[0]) || res[0].length === 0){
        return text
    }

    const result = (res[0].map((s) => s[0]).filter(Boolean).join('') as string).replace(/\* ([^*]+)\*/g, '*$1*').replace(/\*([^*]+) \*/g, '*$1*');
    return result
}

export async function translateVox(text:string) {    
    return jaTrans(text)
}


async function jaTrans(text:string) {
    return await runTranslator(text, true, 'en','ja')
}

export function isExpTranslator(){
    const db = getDatabase()
    return db.translatorType === 'llm' || db.translatorType === 'deepl' || db.translatorType === 'deeplX'
}

export function translateHTML(html: string, reverse:boolean, charArg:simpleCharacterArgument|string = '', chatID:number, regenerate = false, subject?:RunSubject): Promise<string> {
    return withInFlight('translate', () => translateHTMLUntracked(html, reverse, charArg, chatID, regenerate, subject))
}

// Translated text is literal text. Escaping only `&` and `<` keeps it text when the
// edit-display result is parsed as markup, so only markup a display script adds
// becomes elements. Quotes and `>` stay as written so display-script regexes that
// match them keep matching.
function escapeTranslatedForMarkup(text: string): string {
    return text.replace(/&/g, "&amp;").replace(/</g, "&lt;")
}

/**
 * True while the text being translated belongs to a chat with a reply being
 * written: the subject's chat when one is passed, else the chat on screen. A
 * chat opened while another chat writes translates as it does when idle.
 */
function textBelongsToWritingChat(subject?: RunSubject): boolean {
    if(subject){
        return isGeneratingIn({ chaId: subject.origin.chaId, chatId: subject.origin.chatId })
    }
    const shown = getDatabase().characters?.[get(selectedCharID)]
    const shownChatId = shown?.chats?.[shown.chatPage]?.id
    return !!shown?.chaId && !!shownChatId && isGeneratingIn({ chaId: shown.chaId, chatId: shownChatId })
}

async function translateHTMLUntracked(html: string, reverse:boolean, charArg:simpleCharacterArgument|string = '', chatID:number, regenerate = false, subject?:RunSubject): Promise<string> {
    if(!html){
        return html
    }
    let alwaysExistChar: character | groupChat | simpleCharacterArgument;
    if(charArg !== ''){
        if(typeof(charArg) === 'string'){
            const db = getDatabase()
            const charId = get(selectedCharID)
            alwaysExistChar = db.characters[charId]
        }
        else{
            alwaysExistChar=charArg
        }
    } else {
        alwaysExistChar = {
            type: 'simple',
            customscript: [],
            virtualscript: null,
            emotionImages: [],
            chaId: 'simple'
        }
    }
    let db = getDatabase()
    if(textBelongsToWritingChat(subject)){
        if(isExpTranslator()){
            if(!(db.translatorType === 'llm' && await getLLMCache(html) !== null)){
                return html
            }
        }
    }
    if(db.translatorType === 'llm'){
        const tr = db.translator || 'en'
        const from = db.translatorInputLanguage
        const r = await translateLLM(html, {to: tr, from: from, regenerate}, { state: 'unchecked' })
        if(r === TRANSLATE_STOPPED){
            return html
        }
        if(db.playMessageOnTranslateEnd){
            const audio = new Audio(sendSound);
            audio.play().catch(() => {});
        }

        return applyEdittransRegex(r, charArg, alwaysExistChar, chatID)
    }
    if(db.translatorType == "bergamot" && db.htmlTranslation) {
        const from = db.aiModel.startsWith('novellist') ? 'ja' : 'en'
        const to = db.translator || 'en'

        if(!bergamotTranslate){
            const bergamotTranslator = await import('./bergamotTranslator')
            bergamotTranslate = bergamotTranslator.bergamotTranslate
        }
 
        return applyEdittransRegex(await bergamotTranslate(html, from, to, true), charArg, alwaysExistChar, chatID)
    }
    // The DOM walk renders markdown into text nodes; the stack is awaited before any node is written.
    if(loadedRenderer() === null){
        await ensureRenderer()
    }
    const dom = new DOMParser().parseFromString(html, 'text/html');
    console.log(html)

    let promises: Promise<void>[] = [];
    let translationChunks: {
        chunks: string[],
        resolvers: ((text:string) => void)[]
    }[] = [{
        chunks: [],
        resolvers: []
    }]
    

    async function translateTranslationChunks(force:boolean = false, additionalChunkLength = 0){
        if(translationChunks.length === 0 || !needSuperChunkedTranslate()){
            return
        }

        const currentChunk = translationChunks[translationChunks.length-1]
        const text: string = currentChunk.chunks.join('\n■\n')

        if(!force && text.length + additionalChunkLength < 5000){
            return
        }

        translationChunks.push({
            chunks: [],
            resolvers: []
        })

        if(!text){
            return
        }

        const translated = await translate(text, reverse)

        const split = translated.split('■')

        console.log(split.length, currentChunk.chunks.length)

        if(split.length !== currentChunk.chunks.length){
            //try translating one by one
            for(let i = 0; i < currentChunk.chunks.length; i++){
                currentChunk.resolvers[i](
                    await translate(currentChunk.chunks[i]
                , reverse))
            }
        }
        
        for(let i = 0; i < split.length; i++){
            console.log(split[i])
            currentChunk.resolvers[i](split[i])
        }


    }

    async function translateNodeText(node:Node, reprocessDisplayScript:boolean = false) {
        if(node.textContent.trim().length !== 0){
            if(needSuperChunkedTranslate()){
                const prm = new Promise<string>((resolve) => {
                    translateTranslationChunks(false, node.textContent.length)
                    translationChunks[translationChunks.length-1].resolvers.push(resolve)
                    translationChunks[translationChunks.length-1].chunks.push(node.textContent)
                })
    
                node.textContent = await prm
                return
            }

            const translateChunks = (node.textContent || '').split(/\n\n+/g);
            let translatedChunksPromises: Promise<string>[] = [];
            for (const chunk of translateChunks) {
                const translatedPromise = translate(chunk, reverse);
                translatedChunksPromises.push(translatedPromise);
            }

            const translatedChunks = await Promise.all(translatedChunksPromises);
            let translated = translatedChunks.join("\n\n");
            if (!reprocessDisplayScript) {
                node.textContent = translated;
                return;
            }
            
            const escapedTranslated = escapeTranslatedForMarkup(translated);
            const { data: processedTranslated } = await processScriptFull(
                alwaysExistChar,
                escapedTranslated,
                "editdisplay",
                chatID,
                {},
                undefined,
                subject
            );
            // If the translation is the same, don't replace the node
            if (escapedTranslated == processedTranslated) {
                node.textContent = translated;
                applyMarkdownToNode(node)
                return;
            }

            // Replace the old node with the new one. Elements are created in the
            // document being translated (dom), never the live one: markup parsed
            // in the live document is active before it is serialized.
            const newNode = dom.createElement(
                node.nodeType === Node.TEXT_NODE ? "span" : node.nodeName
            );
            newNode.innerHTML = processedTranslated;
            node.parentNode.replaceChild(newNode, node);
            applyMarkdownToNode(newNode);
        }
    }

    // Recursive function to translate all text nodes
    async function translateNode(node: Node, parent?: Node): Promise<void> {
        if (node.nodeType === Node.TEXT_NODE) {
            // Translate the text content of the node
            if(node.textContent && parent){
                const parentName = parent.nodeName.toLowerCase();
                if(parentName === 'script' || parentName === 'style'){
                    return
                }
                if(promises.length > 10){
                    await Promise.all(promises)
                    promises = []
                }
                promises.push(translateNodeText(node))
            }
        } else if(node.nodeType === Node.ELEMENT_NODE) {
            // Translate child nodes
            //skip if it's a script or style tag
            if(node.nodeName.toLowerCase() === 'script' || node.nodeName.toLowerCase() === 'style'){
                return
            }
            // combineTranslation feature
            if (
                db.combineTranslation &&
                node.nodeName.toLowerCase() === "p" &&
                node instanceof HTMLElement
            ) {
                const children = Array.from(node.childNodes);
                const blacklist = ["img", "iframe", "script", "style", "div", "button", "audio", "video"];
                const hasBlacklistChild = children.some((child) =>
                    blacklist.includes(child.nodeName.toLowerCase())
                );
                if (!hasBlacklistChild && (node as Element)?.getAttribute('translate') !== 'no'){
                    const text = getNodetextToSentence(node);
                    const sentences = text.split("\n");
                    if (sentences.length > 1) {
                        // Multiple sentences seperated by <br> tags
                        // reconstruct the p tag
                        node.innerHTML = "";
                        for (const sentence of sentences) {
                            const newNode = dom.createElement("span");
                            newNode.textContent = sentence;
                            node.appendChild(newNode);
                            await translateNodeText(newNode, true);
                            node.appendChild(dom.createElement("br"));
                        }
                    } else {
                        // Single sentence
                        node.textContent = sentences[0];
                        await translateNodeText(node, true);
                    }
                    return;
                }
            }

            for (const child of Array.from(node.childNodes)) {
                if(node.nodeType === Node.ELEMENT_NODE && (node as Element)?.getAttribute('translate') === 'no'){
                    continue
                }
                await translateNode(child, node);
            }
        }
    }
    

    // Start translation from the body element
    await translateNode(dom.body);

    await translateTranslationChunks(true, 0)

    await Promise.all(promises)
    // Serialize the DOM back to HTML
    const serializer = new XMLSerializer();
    let translatedHTML = serializer.serializeToString(dom);
    // Remove the outer <html|body|head> tags
    translatedHTML = translatedHTML.replace(/<\/?(html|body|head)[^>]*>/g, '');

    translatedHTML = applyEdittransRegex(translatedHTML, charArg, alwaysExistChar, chatID);

    // console.log(html)
    // console.log(translatedHTML)
    // Return the translated HTML, excluding the outer <body> tags if needed
    return translatedHTML
}

function needSuperChunkedTranslate(){
    return getDatabase().translatorType === 'deeplX'
}

async function translateLLM(text:string, arg:{to:string, from:string, regenerate?:boolean,translatorNote?:string}, run:TranslateRun):Promise<string | typeof TRANSLATE_STOPPED>{
    if(!arg.regenerate){
        const cacheMatch = await LLMCacheStorage.getItem(text)
        if(cacheMatch !== null){
            return cacheMatch as string
        }
    }
    if(run.state === 'unchecked'){
        // No signal is passed: a run that waits on another run's load must not inherit that run's abort.
        run.state = hasModuleStubs() && !(await ensureCurrentModules({ memory: translatorMemory })) ? 'stopped' : 'ready'
    }
    if(run.state === 'stopped'){
        return TRANSLATE_STOPPED
    }
    const styleDecodeRegex = /\<risu-style\>(.+?)\<\/risu-style\>/gms
    let styleDecodes:string[] = []
    // The cache is looked up with the text as passed in, so it is stored under that too.
    const cacheKey = text
    text = text.replace(styleDecodeRegex, (match, p1) => {
        styleDecodes.push(p1)
        return `<style-data style-index="${styleDecodes.length-1}"></style-data>`
    })
    // A stored tool call is kept out of the request and put back whole in the result.
    text = text.replace(/<tool_call>(.*?)<\/tool_call>/gs, (match) => {
        styleDecodes.push(match)
        return `<style-data style-index="${styleDecodes.length-1}"></style-data>`
    })

    const db = getDatabase()
    const charIndex = get(selectedCharID)
    const currentChar = db.characters[charIndex]
    let translatorNote = ""
    console.log(arg.translatorNote)
    if(arg.translatorNote){
        translatorNote = arg.translatorNote
    }
    else if (currentChar?.type === "character") {
        translatorNote = currentChar.translatorNote ?? ""
    } else {
        translatorNote = ""
    }
    console.log(translatorNote)

    let formated:OpenAIChat[] = []
    const preset = getCurrentTranslatorPreset()
    let prompt = preset.prompt || defaultTranslatorPrompt
    let parsedPrompt = parseChatML(prompt.replaceAll('{{slot::from}}', arg.from).replaceAll('{{slot}}', arg.to).replaceAll('{{solt::content}}', text).replaceAll('{{slot::content}}', text).replaceAll('{{slot::tnote}}', translatorNote))
    if(parsedPrompt){
        formated = parsedPrompt
    }
    else{
        prompt = prompt.replaceAll('{{slot}}', arg.to).replaceAll('{{slot::tnote}}', translatorNote).replaceAll('{{slot::from}}', arg.from)
        formated = [
            {
                'role': 'system',
                'content': prompt
            },
            {
                'role': 'user',
                'content': text
            }
        ]
    }
    // A request chunk that cannot load leaves the text untranslated and uncached, so the next translate loads it again.
    let request: RequestModule
    try{
        request = peekRequestModule() ?? await loadRequestModule((error) => alertError(asError(error)))
    }
    catch{
        return TRANSLATE_STOPPED
    }
    const rq = await request.requestChatData({
        formated,
        bias: {},
        useStreaming: false,
        noMultiGen: true,
        maxTokens: preset.maxResponse,
    }, 'translate')

    if(rq.type === 'fail'){
        alertError(rq.result)
        return text
    }
    if(rq.type === 'streaming' || rq.type === 'multiline'){
        alertError(language.errors.unexpectedResponseType)
        return text
    }
    const result = rq.result.replace(/<style-data style-index="(\d+)" ?\/?>/g, (match, p1) => {
        return styleDecodes[parseInt(p1)] ?? ''
    }).replace(/<\/style-data>/g, '')
    await LLMCacheStorage.setItem(cacheKey, result)
    return result
}

/**
 * Lets a caller that builds LLM translator input (module display regex, assets, CBS) wait until the chat's
 * referenced modules are resident, using the same failure memory as `translateLLM`: one alert per memory
 * period, and a failed load stops the translator's own check quietly. The result is ignored on purpose.
 *
 * The leading await is load-bearing: it keeps every read below out of the synchronous part of a caller's
 * `$derived.by`, so the module slots are not tracked by it.
 */
export async function waitForTranslatorModules():Promise<void>{
    await Promise.resolve()
    if(hasModuleStubs()){
        await ensureCurrentModules({ memory: translatorMemory })
    }
}

export async function getLLMCache(text:string):Promise<string | null>{
    return await LLMCacheStorage.getItem(text)
}

export async function searchLLMCache(partialKey:string):Promise<{key: string, value: string}[]>{
    const results:{key: string, value: string}[] = []
    await LLMCacheStorage.iterate<string, void>((value, key) => {
        if(key.includes(partialKey)){
            results.push({key, value})
        }
    })
    return results
}

export async function setLLMCache(key:string, value:string):Promise<void>{
    await LLMCacheStorage.setItem(key, value)
}

export async function exportLLMCacheAsJSON():Promise<Record<string, string>>{
    const result:Record<string, string> = {}
    await LLMCacheStorage.iterate<string, void>((value, key) => {
        result[key] = value
    })
    return result
}

export async function importLLMCacheFromJSON(data:Record<string, string>):Promise<{count: number, failed: number}>{
    let count = 0
    let failed = 0
    for(const [key, value] of Object.entries(data)){
        try{
            await LLMCacheStorage.setItem(key, value)
            count++
        }catch{
            failed++
        }
    }
    return {count, failed}
}

export async function clearLLMCache():Promise<void>{
    await LLMCacheStorage.clear()
}


interface pEdittransScript {
    script: customscript
    flag: string
    order: number
    actions: string[]
}

export function applyEdittransRegex(
      text: string,
      charArg: simpleCharacterArgument | string,
      alwaysExistChar: character | groupChat | simpleCharacterArgument,
      chatID = -1
  ): string {
      if (charArg === '') return text

      const db = getDatabase()
      let scripts: customscript[] = []
      scripts = (db.presetRegex ?? []).concat(getModuleRegexScripts() ?? []).concat(alwaysExistChar?.customscript ?? [])

      const parsedScripts: pEdittransScript[] = []
      let orderChanged = false

      for (const script of scripts) {
          if (script.type !== 'edittrans') {
              continue
          }
          if (!script.in) {
              continue
          }

          try {
              const eff = effectiveRegexFlag(script.flag, script.ableFlag, 'edittrans')
              // As upstream, a move action drops `g`, so it moves the first match only.
              const isMove = eff.actions.includes('move_top') || eff.actions.includes('move_bottom')
              parsedScripts.push({ script, flag: isMove ? eff.moveFlags : eff.flags, order: eff.order, actions: eff.actions })
              orderChanged ||= eff.orderSet
          } catch (error) {
              console.error(error)
          }
      }

      if (orderChanged) {
          parsedScripts.sort((a, b) => b.order - a.order) //sort by order
      }

      for (const pscript of parsedScripts) {
          try {
              const script = pscript.script

              let input = script.in
              if (pscript.actions.includes('cbs')) {
                  input = risuChatParser(input, { chatID: chatID })
              }

              const reg = new RegExp(input, pscript.flag)
              const outScript = script.out.replaceAll("$n", "\n")

              if (pscript.actions.includes('move_top') || pscript.actions.includes('move_bottom')) {
                  const isGlobal = pscript.flag.includes('g')
                  const matchAll = isGlobal ? text.matchAll(reg) : [text.match(reg)]
                  text = text.replace(reg, "")
                  const moved: string[] = []
                  for (const matched of matchAll) {
                      if (matched) {
                          const inData = matched[0]
                          moved.push(outScript
                              .replace(/(?<!\$)\$[0-9]+/g, (v) => {
                                  const index = parseInt(v.substring(1))
                                  if (index < matched.length) {
                                      return matched[index]
                                  }
                                  return v
                              })
                              .replace(/\$\&/g, inData)
                              //same as processScriptFull: without named groups the text stays literal,
                              //with them a group that did not participate is empty
                              .replace(/(?<!\$)\$<([^>]+)>/g, (v, groupName: string) => {
                                  if (matched.groups) {
                                      return matched.groups[groupName] ?? ''
                                  }
                                  return v
                              }))
                      }
                  }
                  //built once: moved[0] is the first match; move_top ends with the last match on top
                  if (pscript.actions.includes('move_top')) {
                      text = moved.reverse().map((out) => out + '\n').join('') + text
                  }
                  else {
                      text = text + moved.map((out) => '\n' + out).join('')
                  }
              }
              else {
                  text = text.replace(reg, outScript)
              }
          } catch (error) {
              console.error(error)
          }
      }
      return text
  }
