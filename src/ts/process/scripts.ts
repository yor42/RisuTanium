import { get } from "svelte/store";
import { CharEmotion, selectedCharID } from "../stores.svelte";
import { type character, type customscript, type groupChat, getDatabase, getCurrentCharacter, getCurrentChat, type Chat, type Message } from "../storage/database.svelte";
import { downloadFile } from "../globalApi.svelte";
import { alertError, alertNormal } from "../alert";
import { language } from "src/lang";
import { downloadNotice } from "src/ts/exportNotice";
import { selectSingleFile } from "../util";
import { assetRegex, type CbsConditions, risuChatParser as risuChatParserOrg, type simpleCharacterArgument } from "../parser/parser.svelte";
import type { PromptView } from "../cbs";
import { getModuleAssets, getModuleRegexScripts } from "./modules";
import { HypaProcesser } from "./memory/hypamemory";
import { runLuaEditTrigger } from "./scriptings";
import { pluginV2 } from "../plugins/plugins.svelte";
import { awaitPluginHook } from "../plugins/pluginReload";
import { runTrigger } from "./triggers";
import { createRunSubject, type Origin, type RunSubject } from "./chatOrigin";
import { leadingLazyDotCannotMatch } from "./regexEarlyReject";
import { MEASURE } from "./memory/measureFlag";
import { noteScriptPass, type ScriptCacheOutcome } from "./chatPhaseRing";
import { noteEditDisplayTrigger } from "./editDisplayMeasure";
import { firstMessageOf } from "./firstMessage";
import { effectiveRegexFlag } from "./effectiveRegexFlag";
import { CBS_TEXT_LIMIT, isCbsEngineError, refusesCbsResult } from "./cbsLimits";

const dreg = /{{data}}/g
const randomness = /\|\|\|/g

export type ScriptMode = 'editinput'|'editoutput'|'editprocess'|'editdisplay'

const MAX_SCRIPT_CBS_PASSES = 5

type pScript = {
    script: customscript,
    flags: string
    moveFlags: string
    order: number
    actions: string[]
}

export async function processScript(char:character|groupChat, data:string, mode:ScriptMode, cbsConditions:CbsConditions = {}, origin?:Origin, subject?:RunSubject, promptView?:PromptView, signal?:AbortSignal){
    return (await processScriptFull(char, data, mode, -1, cbsConditions, origin, subject, undefined, promptView, 'use', undefined, signal)).data
}

export async function exportRegex(s?:customscript[]){
    let db = getDatabase()
    const script = s ?? db.globalscript
    const data = Buffer.from(JSON.stringify({
        type: 'regex',
        data: script
    }), 'utf-8')
    const saved = await downloadFile(`regexscript_export.json`,data)
    if(!saved){
        return
    }
    alertNormal(downloadNotice(language.successExport))
}

export async function importRegex(o?:customscript[]):Promise<customscript[]>{
    o = o ?? []
    const file = await selectSingleFile(['json'])
    const filedata = file?.data
    if(!filedata){
        return o
    }
    let db = getDatabase()
    try {
        const imported= JSON.parse(Buffer.from(filedata).toString('utf-8'))
        if(imported.type === 'regex' && imported.data){
            const datas:customscript[] = imported.data
            const script = o
            for(const data of datas){
                script.push(data)
            }
            return o
        }
        else{
            alertError(language.errors.fileInvalidOrCorrupted)
        }

    } catch (error) {
        alertError(error)
    }
    return o
}

let bestMatchCache = new Map<string, string>()

/**
 * The send's prompt pass (calls carrying a `promptView`) caches in its own map,
 * so display and streaming traffic cannot evict it. Every other call shares the
 * second, smaller map, which evicts the oldest entry first at 200 entries.
 *
 * The prompt-pass map is bounded by bytes, not by count. A key is a 128-bit
 * digest of the cache key text, so it never holds the chat text; an entry whose
 * result equals the pass input holds `null` and returns the caller's own text.
 * Each entry is charged a fixed 256 bytes (the entry object, its key and its
 * group pointer; this also bounds the count at 32,768, and once changed results
 * fill the budget it refuses unchanged entries too: a maintainer decision), plus
 * two bytes per character of a changed result. At 8 MiB the entries of any other
 * chat or script set (a different fingerprint) are evicted first; if the new
 * entry still does not fit it is not admitted, and no entry of the current
 * fingerprint is ever evicted.
 */
const PROMPT_PASS_BUDGET_BYTES = 8 * 1024 * 1024
const PROMPT_PASS_ENTRY_BYTES = 256
const SCRIPT_CACHE_CAP = 200

/** Shared by every entry stored under one fingerprint; entries point at it rather than each holding the string. */
interface FingerprintGroup {
    readonly fingerprint: string
}

interface PromptPassEntry {
    /** `null`: the result equals the pass input. */
    readonly result: string | null
    readonly group: FingerprintGroup
}

let promptPassCache = new Map<string, PromptPassEntry>()
let promptPassBytes = 0
let promptPassGroups = new Map<string, FingerprintGroup>()
let scriptCache = new Map<string, string>()

const scriptPassCounters = { cacheHits: 0, scans: 0, earlyRejects: 0 }

/**
 * Test-only counts of script-cache hits, of the linear scans that find a
 * referenced message when its reference carries no locator, and of the regex
 * runs `leadingLazyDotCannotMatch` skipped.
 */
export function scriptPassCountersForTests(): { cacheHits: number, scans: number, earlyRejects: number } {
    return { ...scriptPassCounters }
}

export function resetScriptPassCountersForTests(): void {
    scriptPassCounters.cacheHits = 0
    scriptPassCounters.scans = 0
    scriptPassCounters.earlyRejects = 0
}

/**
 * Finds a message in a chat's message array by identity when the index it was
 * recorded at does not hold it. `-1`: not found where the pass last mapped it,
 * and the message is treated as gone.
 */
export interface MessageLocator {
    find(messages: Message[], message: Message): number
}

/**
 * The message `@@inject` and `@@repeat_back` act on: the message object and
 * the index it had when the call started. The branches find it again by
 * identity in the subject's chat, so an edit to the chat during the call
 * cannot redirect them to another message.
 */
export interface MessageRef {
    message: Message
    index: number
    /** Shared by every call of one pass over a chat, so that a shifted chat costs one map build rather than one scan per call. Without one, a scan finds the message. */
    locator?: MessageLocator
}

function locateMessage(messages: Message[], ref: MessageRef): number {
    if(messages[ref.index] === ref.message){
        return ref.index
    }
    if(ref.locator){
        return ref.locator.find(messages, ref.message)
    }
    scriptPassCounters.scans++
    for(let i = 0; i < messages.length; i++){
        if(messages[i] === ref.message){
            return i
        }
    }
    return -1
}

/**
 * A fixed-length digest of the asset names the dynamic-asset block matches against, character names first and
 * module names after. A rename, removal or merge of either side changes it, so a cache key that carries it
 * cannot serve text built from the old names. A collision only reproduces the stale hit the digest prevents.
 */
function assetNamesSignature(charNames: string[], moduleNames: string[]): string {
    const text = charNames.join('\u0000') + '\u0001' + moduleNames.join('\u0000')
    let h1 = 0xdeadbeef
    let h2 = 0x41c6ce57
    for(let i = 0; i < text.length; i++){
        const c = text.charCodeAt(i)
        h1 = Math.imul(h1 ^ c, 2654435761)
        h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

function generateScriptCacheKey(scripts: customscript[], data: string, mode: ScriptMode, chatID = -1, cbsConditions: CbsConditions = {}, subject?: RunSubject, promptView?: PromptView, assetSignature = '') {
    let hash = data + '|||' + mode + '|||' + assetSignature + '|||';
    for (const script of scripts) {
        if(script.type !== mode){
            continue
        }
        hash += `${typeof script.flag === 'string' && script.flag.includes('<cbs>') ? risuChatParser(script.in, { chatID: chatID, cbsConditions, subject, promptView }) : script.in}|||${script.out}${chatID}|||${script.flag ?? ''}|||${script.ableFlag ? 1 : 0}`;
    }
    return hash;
}

/**
 * The character and chat a call outside the prompt pass parses for, as part of its key in the shared cache. An OUT is
 * parsed after the key is built and reads chat variables and `{{char}}` from the subject's chat, or from the selected
 * chat without a subject, so equal text and scripts alone do not give equal results.
 */
function sharedCacheContext(subject: RunSubject | undefined): string {
    if(subject){
        return `${subject.origin.chaId}\u0000${subject.origin.chatId}\u0000`
    }
    const owner = getDatabase().characters?.[get(selectedCharID)]
    return `${owner?.chaId ?? ''}\u0000${owner?.chats?.[owner.chatPage]?.id ?? owner?.chatPage ?? ''}\u0000`
}

const flagActionRegex = /<(.+?)>/g

/**
 * Whether running the scripts of `mode` over `data` gives a result the cache
 * key determines, with no side effect a hit would skip. The test reads the key's
 * own inputs only, so an entry under the key holds the same text whichever
 * prompt-pass call stored it. A script `out` or the text itself holding `{` or `<` may
 * carry a tag or a legacy `<char>` form, which reads chat, variables, owner or
 * persona; the actions and `@@` outs below read other messages or write. A
 * script whose `out` or `flag` is not a string comes from malformed imported
 * data; it is not key-determined, and its own run decides what it does.
 */
function isKeyDeterminedPass(scripts: customscript[], mode: ScriptMode, data: string): boolean {
    if(data.includes('{') || data.includes('<')){
        return false
    }
    for(const script of scripts){
        if(script.type !== mode){
            continue
        }
        const out = script.out
        if(typeof out !== 'string'){
            return false
        }
        if(out.includes('{') || out.includes('<')){
            return false
        }
        if(out.startsWith('@@') && !out.startsWith('@@move_top') && !out.startsWith('@@move_bottom')){
            return false
        }
        const flag = script.flag
        if(flag !== undefined && typeof flag !== 'string'){
            return false
        }
        if(flag && flag.includes('<')){
            for(const match of flag.matchAll(flagActionRegex)){
                for(const meta of match[1].split(',')){
                    const action = meta.trim()
                    if(action === 'cbs' || action === 'repeat_back' || action === 'inject'){
                        return false
                    }
                }
            }
        }
    }
    return true
}

/**
 * A 128-bit digest (the public-domain cyrb128 mix) of a prompt-pass cache key
 * text, as 32 lower-case hex characters. It needs no async crypto, which a
 * plain-HTTP page lacks. It is not cryptographic: a collision would serve
 * another key's entry, a risk the maintainer accepted for the saving of holding
 * the chat text in every key.
 */
function promptPassDigest(text: string): string {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
    for(let i = 0; i < text.length; i++){
        const k = text.charCodeAt(i)
        h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
        h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
        h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
        h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
    h1 ^= h2 ^ h3 ^ h4
    h2 ^= h1
    h3 ^= h1
    h4 ^= h1
    return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('')
}

/**
 * Test-only: the digest a prompt-pass key is built from.
 */
export function promptPassDigestForTests(text: string): string {
    return promptPassDigest(text)
}

/**
 * Names the chat and the same-mode script set a prompt pass ran under, for
 * eviction only: it steers which entries go first when the budget is full and
 * never decides what a hit serves. The message index (`chatID`) is not part of
 * it, because every message of one chat is the same chat; the key already
 * carries it per script.
 */
function promptPassFingerprint(scripts: customscript[], mode: ScriptMode, subject: RunSubject | undefined): string {
    let text = (subject ? subject.origin.chaId + '\u0000' + subject.origin.chatId : '') + '\u0001' + mode
    for(const script of scripts){
        if(script.type !== mode){
            continue
        }
        text += `\u0001${String(script.in)}\u0000${script.out}\u0000${script.flag ?? ''}\u0000${script.ableFlag ? 1 : 0}`
    }
    return promptPassDigest(text)
}

function promptPassEntryCost(result: string | null): number {
    return PROMPT_PASS_ENTRY_BYTES + (result === null ? 0 : 2 * result.length)
}

/**
 * Stores a prompt-pass result unless the budget forbids it. Never evicts an
 * entry of `fingerprint`; a sweep removes every entry of another one.
 */
function admitPromptPass(key: string, result: string | null, fingerprint: string){
    if(promptPassCache.has(key)){
        return
    }
    const cost = promptPassEntryCost(result)
    if(cost > PROMPT_PASS_BUDGET_BYTES){
        return
    }
    if(promptPassBytes + cost > PROMPT_PASS_BUDGET_BYTES && promptPassGroups.size > (promptPassGroups.has(fingerprint) ? 1 : 0)){
        for(const [entryKey, entry] of promptPassCache){
            if(entry.group.fingerprint !== fingerprint){
                promptPassBytes -= promptPassEntryCost(entry.result)
                promptPassCache.delete(entryKey)
            }
        }
        const current = promptPassGroups.get(fingerprint)
        promptPassGroups = new Map()
        if(current){
            promptPassGroups.set(fingerprint, current)
        }
    }
    if(promptPassBytes + cost > PROMPT_PASS_BUDGET_BYTES){
        return
    }
    let group = promptPassGroups.get(fingerprint)
    if(!group){
        group = { fingerprint }
        promptPassGroups.set(fingerprint, group)
    }
    promptPassCache.set(key, { result, group })
    promptPassBytes += cost
}

/**
 * Test-only: what the prompt-pass map holds and the bytes charged for it.
 */
export function promptPassCacheStatsForTests(): { entries: number, bytes: number, keys: string[] } {
    return { entries: promptPassCache.size, bytes: promptPassBytes, keys: [...promptPassCache.keys()] }
}

function cacheScript(hash:string, result:string){
    scriptCache.set(hash, result)

    if(scriptCache.size > SCRIPT_CACHE_CAP){
        scriptCache.delete(scriptCache.keys().next().value)
    }

}

function getScriptCache(hash:string){
    return scriptCache.get(hash)
}

export function resetScriptCache(){
    promptPassCache = new Map()
    promptPassBytes = 0
    promptPassGroups = new Map()
    scriptCache = new Map()
}

/**
 * `sendSubject` is the caller's own address into the database. With it, the
 * module regex list, the parses and the dynamic assets read the owner and chat
 * it resolves, never the selection, and the Lua edit triggers choose their
 * scripts through it. It supersedes `origin`, which on its own only builds a
 * subject for the same reads. With neither, the selection is read.
 *
 * `messageRef` is honoured only together with a subject, and decides what
 * `@@inject` and `@@repeat_back` act on:
 * - `undefined`: the branches address `chatID` in the selection's chat, as
 *   they do with no subject.
 * - `null`: the call has no such message yet (a reply that is not in the
 *   chat), so `@@inject` does nothing and `@@repeat_back` reads as it does
 *   for a message that does not exist.
 * - a reference: the message is found by identity in the subject's chat. With
 *   a locator, one the pass's map no longer places is treated as gone, as for
 *   `null`; without one, it is searched for wherever it now sits, and is gone
 *   only when it is no longer in the chat.
 *
 * `promptView` marks a call that builds the prompt. Its parses and
 * `@@repeat_back` then skip the messages the prompt does not send, and the
 * prompt-pass cache serves and stores it only when `isKeyDeterminedPass`
 * holds, and not at all when no script of the mode can act on it. Without
 * one the call reads and stores in the shared cache of every other call, which is smaller and never serves or evicts a prompt-pass entry.
 *
 * `cache` is `'bypass'` for a call whose text is never looked up again, such as
 * a streamed partial reply: it neither reads nor stores in either cache.
 *
 * `moduleScripts` is the module regex list of one prompt build and one subject.
 * It is filled by the first pass that runs with it and reused by the rest, so a
 * change to the module selection after that (a plugin's `setDatabase` of
 * `enabledModules`, `modules` or `moduleIntergration`, or a user toggle) applies
 * from the next build. Without it every pass derives the list itself.
 *
 * `signal` is a caller's abandon notice. Once it aborts, the pass stops at its
 * next statement after the Lua edit trigger and after each v2 handler: it calls
 * no further handler, runs no regex action and stores no cache entry. The caller
 * has stopped waiting, so what the pass returns after that is discarded.
 */
export function processScriptFull(char:character|groupChat|simpleCharacterArgument, data:string, mode:ScriptMode, chatID = -1, cbsConditions:CbsConditions = {}, origin?:Origin, sendSubject?:RunSubject, messageRef?:MessageRef|null, promptView?:PromptView, cache:'use'|'bypass' = 'use', moduleScripts?:PromptModuleScripts, signal?:AbortSignal): ReturnType<typeof runScriptPass>{
    // Not `async`: in a normal build the caller gets the body's own promise,
    // so an `await` of it resumes after the same microtask ticks as before.
    if(!MEASURE){
        return runScriptPass(char, data, mode, chatID, cbsConditions, origin, sendSubject, messageRef, promptView, cache, moduleScripts, undefined, signal)
    }
    const startT = performance.now()
    const probe: ScriptPassProbe = { cache: 'aborted', scans: 0, earlyRejects: 0 }
    return runScriptPass(char, data, mode, chatID, cbsConditions, origin, sendSubject, messageRef, promptView, cache, moduleScripts, probe, signal)
        .finally(() => noteScriptPass(mode, startT, probe.cache, probe.scans, probe.earlyRejects))
}

export type PromptModuleScripts = { list?: customscript[] }

/**
 * What a measured `processScriptFull` call reports to the chat phase ring. The
 * scan and early-reject counts are the changes of `scriptPassCounters` across
 * the synchronous script loop, so a call running at the same time cannot add to
 * them.
 */
interface ScriptPassProbe {
    cache: ScriptCacheOutcome
    scans: number
    earlyRejects: number
}

async function runScriptPass(char:character|groupChat|simpleCharacterArgument, data:string, mode:ScriptMode, chatID:number, cbsConditions:CbsConditions, origin:Origin|undefined, sendSubject:RunSubject|undefined, messageRef:MessageRef|null|undefined, promptView:PromptView|undefined, cache:'use'|'bypass', moduleScripts:PromptModuleScripts|undefined, probe?:ScriptPassProbe, signal?:AbortSignal){
    let db = getDatabase()
    let emoChanged = false
    const subject = sendSubject ?? (origin ? createRunSubject(origin) : undefined)
    const refPass = subject && messageRef !== undefined ? { subject, ref: messageRef } : undefined
    // True while the text stands in for an engine error: such text is shown, never saved. Checked before the edit hooks,
    // which may add text around the sentence.
    let showsEngineError = isCbsEngineError(data)
    data = await runLuaEditTrigger(char, mode, data, { index:chatID }, origin, sendSubject, signal)
    // An abandoned pass ends before anything below can store its result: the cache would hold a
    // result without the Lua edit, and the regex actions would write after the caller stopped waiting.
    if(signal?.aborted){
        return {data, emoChanged: false}
    }

    if(mode === 'editdisplay' && (!subject || subject.resolve()?.chat === getCurrentChat())){
        const currentChar = getCurrentCharacter()
        // No character selected (Home, Utility, Hybrid): there is no display trigger to run.
        if(currentChar && currentChar.type !== 'group'){
            try{
                const perf = performance.now()
                const d = await runTrigger(currentChar, 'display', {
                    chat: getCurrentChat(),
                    displayMode: true,
                    displayData: data
                })
    
                data = d?.displayData ?? data
                if(MEASURE){
                    noteEditDisplayTrigger(performance.now() - perf)
                }
                console.log('Trigger time', performance.now() - perf)
            }
            catch(e){
                console.error(e)
            }
        }
    }

    if(pluginV2[mode].size > 0){
        // A reload during an input or request edit ends the send. A reply's passes go on, or the reply would be lost.
        const endsSendOnReload = mode === 'editinput' || mode === 'editprocess'
        for(const plugin of pluginV2[mode]){
            const res = endsSendOnReload ? await awaitPluginHook(undefined, () => plugin(data)) : await plugin(data)
            if(signal?.aborted){
                return {data, emoChanged: false}
            }
            if(res !== null && res !== undefined){
                data = res
            }
        }
    }

    // Only an `editdisplay` call without a prompt view shows the engine's ERROR sentence; every other call keeps its text.
    const isPlainDisplay = mode === 'editdisplay' && promptView === undefined
    // An edit hook may also return the sentence itself.
    showsEngineError ||= isCbsEngineError(data)
    // Shared by every parse site of the call, because growth compounds over the initial parse and each matching script.
    let cbsGrowthLeft = CBS_TEXT_LIMIT
    let cbsStarted = false
    let cbsStopped = false
    const parseCBS = (text: string): string => {
        let current = text
        for(let pass = 0; pass < MAX_SCRIPT_CBS_PASSES && !cbsStopped; pass++){
            const first = !cbsStarted
            cbsStarted = true
            let next: string
            try {
                // A new object each pass: the parser counts depth on the object it is given.
                next = risuChatParser(current, { chatID, cbsConditions, subject, promptView })
            } catch (error) {
                // An ordinary parser error on the first pass of a site is thrown on: it rejects the call at the initial
                // parse and skips the script at a script site.
                if(pass === 0 && !(error instanceof RangeError)){
                    throw error
                }
                console.error(error)
                cbsStopped ||= error instanceof RangeError
                return current
            }
            const growth = next.length - current.length
            const failed = next !== current && isCbsEngineError(next)
            if(failed || growth > cbsGrowthLeft){
                console.warn('CBS passes stopped: the text grew too large or the engine reported a limit')
                cbsStopped = true
                if(failed && isPlainDisplay){
                    showsEngineError = true
                    return next
                }
                // Outside the prompt the first parse of the call stands at any size; any other parse over the limit is dropped.
                return first && !failed && !promptView ? next : current
            }
            if(next === current){
                return next
            }
            // A prompt text follows the rule of a stored message. The call goes on: a later script may remove the large part.
            if(promptView && refusesCbsResult(current, next)){
                return current
            }
            cbsGrowthLeft -= Math.max(0, growth)
            if(!next.includes('{') && !next.includes('<')){
                return next
            }
            current = next
        }
        return current
    }
    data = parseCBS(data)
    const passInput = data
    const moduleRegexScripts = moduleScripts ? (moduleScripts.list ??= getModuleRegexScripts(subject)) : getModuleRegexScripts(subject)
    const scripts = (db.presetRegex ?? []).concat(char.customscript).concat(moduleRegexScripts)
    const promptPass = promptView !== undefined
    const dynamicAssetBlockCanRun = !!db.dynamicAssets && (char.type === 'simple' || char.type === 'character') && !!char.additionalAssets && char.additionalAssets.length > 0
        && mode !== 'editinput' && mode !== 'editprocess' && (db.dynamicAssetsEditDisplay || mode !== 'editdisplay')
    // A prompt pass with no script of its mode and no dynamic-asset rewrite returns its input as it is, so it builds no key and stores nothing.
    if(promptPass && !dynamicAssetBlockCanRun && !scripts.some((s) => s.type === mode)){
        if(MEASURE && probe){
            probe.cache = scripts.length === 0 ? 'empty' : 'uncached'
        }
        return {data, emoChanged}
    }
    // A stopped call is never stored, so it is never served either.
    const useCache = !cbsStopped && cache === 'use' && (!promptPass || isKeyDeterminedPass(scripts, mode, data))
    const charAssetNames = dynamicAssetBlockCanRun ? (char as character | simpleCharacterArgument).additionalAssets!.map((v) => v[0]) : []
    const moduleAssetNames = dynamicAssetBlockCanRun ? getModuleAssets(subject).map((v) => v[0]) : []
    const assetSignature = dynamicAssetBlockCanRun ? assetNamesSignature(charAssetNames, moduleAssetNames) : ''
    const keyText = useCache ? generateScriptCacheKey(scripts, data, mode, chatID, cbsConditions, subject, promptView, assetSignature) : ''
    // The prompt pass caches only results its key text determines, so its key needs no context.
    const hash = !useCache ? '' : promptPass ? promptPassDigest(keyText) : sharedCacheContext(subject) + keyText
    let hit: string | undefined
    if(useCache){
        if(promptPass){
            const entry = promptPassCache.get(hash)
            if(entry){
                hit = entry.result === null ? passInput : entry.result
            }
        }
        else{
            // Truthiness, not presence: an empty result of the shared map is a miss.
            const cached = getScriptCache(hash)
            if(cached){
                hit = cached
            }
        }
    }
    if(MEASURE && probe){
        probe.cache = hit !== undefined ? 'hit' : scripts.length === 0 ? 'empty' : useCache ? 'miss' : 'uncached'
    }
    if(hit !== undefined){
        scriptPassCounters.cacheHits++
        return {data: hit, emoChanged: false}
    }
    const storePass = (result: string) => {
        if(cbsStopped){
            return
        }
        if(promptPass){
            admitPromptPass(hash, result === passInput ? null : result, promptPassFingerprint(scripts, mode, subject))
        }
        else{
            cacheScript(hash, result)
        }
    }

    // Dynamic assets are matched after the script loop, so only a pass without them can stop here.
    if(scripts.length === 0 && !dynamicAssetBlockCanRun){
        if(useCache){
            storePass(data)
        }
        return {data, emoChanged}
    }
    function executeScript(pscript:pScript){
        const script = pscript.script
        
        if(script.in === ''){
            return
        }

        if(script.type === mode){

            let outScript2 = script.out.replaceAll("$n", "\n")
            let outScript = outScript2.replace(dreg, "$&")
            // As upstream, a move entry drops `g` whichever branch below runs it, inject included.
            const isMove = outScript.startsWith('@@move_top') || outScript.startsWith('@@move_bottom') ||
                pscript.actions.includes('move_top') || pscript.actions.includes('move_bottom')
            const flag = isMove ? pscript.moveFlags : pscript.flags
            if(outScript.endsWith('>') && !pscript.actions.includes('no_end_nl')){
                outScript += '\n'
            }

            let input = script.in
            if(pscript.actions.includes('cbs')){
                input = risuChatParser(input, { chatID: chatID, cbsConditions, subject, promptView })
            }

            const reg = new RegExp(input, flag)
            const rejected = leadingLazyDotCannotMatch(input, flag, data)
            if(rejected){
                scriptPassCounters.earlyRejects++
            }
            if(outScript.startsWith('@@') || pscript.actions.length > 0){
                if(!rejected && reg.test(data)){
                    if(outScript.startsWith('@@emo ')){
                        const emoName = script.out.substring(6).trim()
                        let charemotions = get(CharEmotion)
                        let tempEmotion = charemotions[char.chaId]
                        if(!tempEmotion){
                            tempEmotion = []
                        }
                        if(tempEmotion.length > 4){
                            tempEmotion.splice(0, 1)
                        }
                        if(char.type !== 'simple'){
                            for(const emo of char.emotionImages){
                                if(emo[0] === emoName){
                                    const emos:[string, string,number] = [emo[0], emo[1], Date.now()]
                                    tempEmotion.push(emos)
                                    charemotions[char.chaId] = tempEmotion
                                    CharEmotion.set(charemotions)
                                    emoChanged = true
                                    break
                                }
                            }
                        }
                    }
                    else if((outScript.startsWith('@@inject') || pscript.actions.includes('inject')) && chatID !== -1){
                        if(refPass){
                            // The write and its mark are one synchronous stretch; a message
                            // that is not in the chat leaves the data as it is.
                            const ctx = refPass.subject.resolve()
                            const at = ctx && refPass.ref ? locateMessage(ctx.chat.message, refPass.ref) : -1
                            if(ctx && at !== -1){
                                // A refused text is not written; the match is still removed.
                                if(!showsEngineError && !refusesCbsResult(ctx.chat.message[at].data, data)){
                                    ctx.chat.message[at].data = data
                                    refPass.subject.mark('chat')
                                }
                                const replaced = data.replace(reg, "")
                                if(replaced !== data){
                                    data = parseCBS(replaced)
                                }
                            }
                        }
                        else{
                            // No subject: only a message that exists in the selected chat is
                            // written; a missing character, chat or index leaves the data as it is.
                            const selchar = db.characters[get(selectedCharID)]
                            const target = selchar?.chats?.[selchar.chatPage]?.message?.[chatID]
                            if(target){
                                if(!showsEngineError && !refusesCbsResult(target.data, data)){
                                    target.data = data
                                }
                                const replaced = data.replace(reg, "")
                                if(replaced !== data){
                                    data = parseCBS(replaced)
                                }
                            }
                        }
                    }
                    else if(
                        outScript.startsWith('@@move_top') || outScript.startsWith('@@move_bottom') ||
                        pscript.actions.includes('move_top') || pscript.actions.includes('move_bottom')
                    ){
                        // The test above advances lastIndex of a global or sticky regex; every
                        // match the replace below removes must also be found here.
                        reg.lastIndex = 0
                        const beforeMove = data
                        const isGlobal = flag.includes('g')
                        const matchAll = isGlobal ? data.matchAll(reg) : [data.match(reg)]
                        data = data.replace(reg, "")
                        const template = outScript.replace('@@move_top ', '').replace('@@move_bottom ', '')
                        const moved:string[] = []
                        for(const matched of matchAll){
                            if(matched){
                                const inData = matched[0]
                                moved.push(template
                                    .replace(/(?<!\$)\$[0-9]+/g, (v)=>{
                                        const index = parseInt(v.substring(1))
                                        if(index < matched.length){
                                            return matched[index]
                                        }
                                        return v
                                    })
                                    .replace(/\$\&/g, inData)
                                    .replace(/(?<!\$)\$<([^>]+)>/g, (v, groupName:string) => {
                                        // Like String.replace: without named groups the text stays literal,
                                        // with them a group that did not participate is empty.
                                        if(matched.groups){
                                            return matched.groups[groupName] ?? ''
                                        }
                                        return v
                                    }))
                            }
                        }
                        // Built once: moved[0] is the first match; move_top ends with the last match on top.
                        if(outScript.startsWith('@@move_top') || pscript.actions.includes('move_top')){
                            data = moved.reverse().map((out) => out + '\n').join('') + data
                        }
                        else{
                            data = data + moved.map((out) => '\n' + out).join('')
                        }
                        if(data !== beforeMove){
                            data = parseCBS(data)
                        }
                    }
                    else{
                        const replaced = data.replace(reg, outScript)
                        // A script that changed nothing leaves the text as parsed already.
                        if(replaced !== data){
                            data = parseCBS(replaced)
                        }
                    }
                }
                else{
                    if((outScript.startsWith('@@repeat_back') || pscript.actions.includes('repeat_back'))  && chatID !== -1){
                        const v = outScript.split(' ', 2)[1]
                        let owner:character|groupChat
                        let chat:Chat
                        let at = chatID
                        if(refPass){
                            const ctx = refPass.subject.resolve()
                            if(!ctx){
                                return
                            }
                            owner = ctx.owner
                            chat = ctx.chat
                            at = refPass.ref ? locateMessage(chat.message, refPass.ref) : -1
                            // Without such a message the read at `chatID` is what remains:
                            // with `chatID > 0` it finds nothing and appends nothing, at 0
                            // there is nothing to walk back over.
                            if(at === -1){
                                if(chatID > 0){
                                    return
                                }
                                at = chatID
                            }
                        }
                        else{
                            owner = db.characters[get(selectedCharID)]
                            chat = owner.chats[owner.chatPage]
                        }
                        let lastChat = firstMessageOf(owner, chat)
                        let pointer = at - 1
                        let earlierFound = false
                        while(pointer >= 0){
                            if(chat.message[pointer].role === chat.message[at].role && !promptView?.hidden(chat.message[pointer])){
                                lastChat = chat.message[pointer].data
                                earlierFound = true
                                break
                            }
                            pointer--
                        }
                        // With no earlier sent message of the role, the first message is the
                        // fallback only when it was sent.
                        if(!earlierFound && promptView && !promptView.firstSent){
                            return
                        }

                        const beforeRepeat = data
                        const r = lastChat.match(reg)
                        if(!v){
                            data = data + r[0]
                        }
                        else if(r[0]){
                            switch(v){
                                case 'end':
                                    data = data + r[0]
                                    break
                                case 'start':
                                    data = r[0] + data
                                    break
                                case 'end_nl':
                                    data = data + "\n" + r[0]
                                    break
                                case 'start_nl':
                                    data = r[0] + "\n" + data
                                    break
                            }

                        }
                        if(data !== beforeRepeat){
                            data = parseCBS(data)
                        }
                    }
                }
            }
            else if(!rejected){
                const replaced = data.replace(reg, outScript)
                // A script that changed nothing leaves the text as parsed already.
                if(replaced !== data){
                    data = parseCBS(replaced)
                }
            }
        }
    }

    let parsedScripts:pScript[] = []
    let orderChanged = false
    for (const script of scripts){
        try {
            const eff = effectiveRegexFlag(script.flag, script.ableFlag)
            parsedScripts.push({
                script,
                flags: eff.flags,
                moveFlags: eff.moveFlags,
                order: eff.order,
                actions: eff.actions
            })
            orderChanged ||= eff.orderSet
        } catch (error) {
            console.error(error)
        }
    }

    if(orderChanged){
        parsedScripts.sort((a, b) => b.order - a.order) //sort by order
    }
    const scansBefore = MEASURE ? scriptPassCounters.scans : 0
    const rejectsBefore = MEASURE ? scriptPassCounters.earlyRejects : 0
    for (const script of parsedScripts){
        try {
            executeScript(script)
        } catch (error) {
            console.error(error)
        }
    }
    if(MEASURE && probe){
        probe.scans = scriptPassCounters.scans - scansBefore
        probe.earlyRejects = scriptPassCounters.earlyRejects - rejectsBefore
    }

    

    if(db.dynamicAssets && (char.type === 'simple' || char.type === 'character') && char.additionalAssets && char.additionalAssets.length > 0){
        if((!db.dynamicAssetsEditDisplay && mode === 'editdisplay')
            || mode === 'editinput' || mode === 'editprocess'){
            if(useCache){
                storePass(data)
            }
            return {data, emoChanged}
        }
        const assetNames = charAssetNames.concat(moduleAssetNames)

        // Built on the first fuzzy lookup of the pass only: cache hits, exact names and passes without asset tags never need it.
        let processerPromise: Promise<HypaProcesser> | null = null
        const getProcesser = () => {
            processerPromise ??= (async () => {
                const built = new HypaProcesser()
                await built.addText(assetNames)
                return built
            })()
            return processerPromise
        }
        const matches = data.matchAll(assetRegex)

        for(const match of matches){
            const type = match[1]
            const assetName = match[2]
            const cacheKey = char.chaId + '::' + assetSignature + '::' + assetName
            if(type !== 'emotion' && type !== 'source'){
                if(bestMatchCache.has(cacheKey)){
                    data = data.replaceAll(match[0], `{{${type}::${bestMatchCache.get(cacheKey)}}}`)
                }
                else if(!assetNames.includes(assetName)){
                    const searched = await (await getProcesser()).similaritySearch(assetName)
                    const bestMatch = searched[0]
                    if(bestMatch){
                        data = data.replaceAll(match[0], `{{${type}::${bestMatch}}}`)
                        bestMatchCache.set(cacheKey, bestMatch)
                    }
                }
            }
        }
    }

    if(useCache){
        storePass(data)
    }

    return {data, emoChanged}
}


const rgx = /(?:{{|<)(.+?)(?:}}|>)/gm
export const risuChatParser = risuChatParserOrg