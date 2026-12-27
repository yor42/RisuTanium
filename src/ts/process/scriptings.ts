import { asBuffer } from 'src/ts/util';
import { getChatVar, getGlobalChatVar, setChatVar } from "../parser/chatVar.svelte";
import { hasher, type simpleCharacterArgument, risuChatParser } from "../parser/parser.svelte";
import type { LuaEngine, LuaFactory } from "wasmoon";
import luaWasmUrl from "wasmoon/dist/glue.wasm?url";
import { getCurrentCharacter, getCurrentChat, getDatabase, setDatabase, type Chat, type character, type Message, type groupChat, type triggerscript } from "../storage/database.svelte";
import { get } from "svelte/store";
import { ReloadChatPointer, selectedCharID } from "../stores.svelte";
import { redrawGuiSoft } from "./softRedraw";
import { alertSelect, alertError, alertInput, alertNormal, alertConfirm, alertToast } from "../alert";
import { HypaProcesser } from "./memory/hypamemory";
import { generateAIImage, type ImageGenerationOptions } from "./stableDiff";
import { isNAICharacterList } from "./naiCharacterPrompts";
import { writeInlayImage } from "./files/inlays";
import { multimodalsOfInlays } from "./files/inlayMultimodals";
import type { OpenAIChat } from "./index.svelte";
import type { StreamResponseChunk } from "./request/request";
import { requestChatDataLazy } from "./sendChunk";
import { v4 } from "uuid";
import { getModuleLorebooks, getModuleTriggers } from "./modules";
import { Mutex } from "../mutex";
import { tokenize } from "../tokenizer";
import { readImage } from "../globalApi.svelte";
import { untrustedNativeFetch } from "../network/untrustedFetch";
import { loadLoreBookV3Prompt, snapshotSubject } from './lorebook.svelte';
import { getPersonaPrompt, getUserName, getUserIcon, parseKeyValue } from '../util';
import { createRunSubject, type Origin, type RunSubject } from "./chatOrigin";
import { clearSupaMemoryIfEmpty, withSupaRepoint } from "./memory/supaResume";
import { clearAltOnFullClear, reattachOrphans } from "./chatTree";
import { countLuaScripts } from "./luaScriptCount";
import { selectedChatUsesLua } from "./luaChatHold";
import { detach } from "./abortRace";
import { firstMessageOf } from "./firstMessage";
import { MEASURE } from "./memory/measureFlag";
import { noteLuaCall } from "./chatPhaseRing";
import { noteEditDisplayCall, noteEditDisplayPass, type EditDisplaySink } from "./editDisplayMeasure";
import { installLuaTimeCap, runLuaChunk, settleLuaCall, type LuaTimeCap } from "./luaTimeCap";
import { createLuaStops } from "./luaStops";
import { dismissUndo, postUndoToast } from "../toast/toastHost.svelte";
import { language } from "../../lang";
import { sendBlockedByReload } from "../plugins/pluginReload";
import { captureAddedAccessors, restoreAccessors, type AccessorRecord } from "./luaWasmGlobals";
let luaFactory:LuaFactory | undefined
let ScriptingSafeIds = new Set<string>()
let ScriptingEditDisplayIds = new Set<string>()
let ScriptingLowLevelIds = new Set<string>()
let lastRequestResetTime = 0
let lastRequestsCount = 0

interface BasicScriptingEngineState {
    code?: string;
    chat?: Chat;
    // The call's own runner (the member in a group call, else the owner) and
    // origin subject, refreshed on every call -- never a value a `declareAPI`
    // closure captured when the engine was first built, which would go stale
    // the moment a later call reuses this same engine for a different
    // character or chat.
    char?: character|groupChat|simpleCharacterArgument;
    subject?: RunSubject | null;
    stopSending?: boolean;
    setVar?: (key:string, value:string) => boolean|void,
    getVar?: (key:string) => string,
}

/**
 * The chat a binding should act on: the origin's chat when the call carries
 * one, re-resolved at the moment of the call (never a reference held from
 * when the engine was built or from an earlier binding in this same call);
 * otherwise `state.chat`, set fresh on every call, for a caller that has no
 * origin to give.
 */
function currentChatFor(state: ScriptingEngineState): Chat | undefined {
    if (state.subject) {
        return state.subject.resolve()?.chat ?? undefined
    }
    return state.chat
}

/**
 * The owner the name/description/first-message/background bindings act on:
 * the origin's owner (the group itself, in a group call) when the call
 * carries one, re-resolved at the moment of the call; otherwise the current
 * selection, for a caller with no origin to give.
 */
function ownerFor(state: ScriptingEngineState): character | groupChat | undefined {
    if (state.subject) {
        return state.subject.resolve()?.owner
    }
    const db = getDatabase()
    const selectedChar = get(selectedCharID)
    return db.characters[selectedChar]
}

/**
 * Marks the call's own origin for save, in the same synchronous stretch as
 * the write it follows -- a write a binding makes before the Lua call's own
 * `await` must already be marked by the time that `await` suspends, not
 * only once the whole call later returns. A call with no origin marks
 * nothing, the same as `currentChatFor`/`ownerFor`'s selection fallback.
 */
function markWriteFor(state: ScriptingEngineState): void {
    state.subject?.mark()
}

/**
 * The chat a persona lookup (`getUserName`/`getUserIcon`/`getPersonaPrompt`)
 * should bind to: `undefined` with no origin, so those functions fall back
 * to the selection; the origin's own chat, or `null` when it did not
 * resolve, so a gone or ambiguous origin reads as no persona bound rather
 * than the selection's.
 */
function personaChatFor(state: ScriptingEngineState): Chat | null | undefined {
    if (!state.subject) {
        return undefined
    }
    return state.subject.resolve()?.chat ?? null
}

/**
 * The origin-bound default for Lua's `getChatVar` binding, used only for a
 * call that carries an origin and was given no explicit `getVar`. Same
 * semantics as `chatVar.svelte.ts`'s `getChatVar`: a `$`-prefixed key in the
 * chat's `scriptstate`, falling back to the call's own character's
 * `defaultVariables` and then the database's `templateDefaultVariables`,
 * then `'null'` -- except the chat is `currentChatFor(state)`, never the
 * selection, so a gone or ambiguous origin makes `chat` undefined and goes
 * through the same `defaultVariables`/`templateDefaultVariables`/`'null'`
 * fallback chain.
 */
function defaultGetVarFor(state: ScriptingEngineState, key: string): string {
    const chat = currentChatFor(state)
    const stateValue = chat?.scriptstate?.['$' + key]
    if (stateValue === undefined || stateValue === null) {
        const runnerVariables = (state.char as character | groupChat | undefined)?.defaultVariables ?? ''
        const defaultVariables = parseKeyValue(runnerVariables).concat(parseKeyValue(getDatabase().templateDefaultVariables))
        const findResult = defaultVariables.find((f) => f[0] === key)
        if (findResult) {
            return findResult[1]
        }
        return 'null'
    }
    return stateValue.toString()
}

/**
 * The origin-bound default for Lua's `setChatVar` binding, used only for a
 * call that carries an origin and was given no explicit `setVar`. Same
 * semantics as `chatVar.svelte.ts`'s `setChatVar` (a no-op, returning false,
 * when the value is unchanged), except the write lands on
 * `currentChatFor(state)` and is marked in the same synchronous stretch,
 * and a gone or ambiguous origin writes nothing.
 */
function defaultSetVarFor(state: ScriptingEngineState, key: string, value: string): boolean {
    const chat = currentChatFor(state)
    if (!chat) {
        return false
    }
    chat.scriptstate ??= {}
    const stateKey = '$' + key
    if (chat.scriptstate[stateKey] === value) {
        return false
    }
    chat.scriptstate[stateKey] = value
    markWriteFor(state)
    return true
}

interface LuaScriptingEngineState extends BasicScriptingEngineState {
    // Edit events the loaded code subscribed to through listenEdit. It belongs to
    // the engine created for that code, so new code starts with an empty set.
    editListeners?: Set<string>;
    engine?: LuaEngine;
    // The engine's time cap; it lives and dies with `engine`.
    cap?: LuaTimeCap;
    type: 'lua';
}

interface PythonScriptingEngineState extends BasicScriptingEngineState {
    pyodide?: PyodideContext
    type: 'py';
}

type ScriptingEngineState = LuaScriptingEngineState | PythonScriptingEngineState;

/**
 * Engines a mode keeps for stale code even when its own setup has fewer
 * scripts; a setup with more scripts raises the cap to its own script count.
 */
export const LUA_ENGINES_PER_MODE_FLOOR = 8

interface ScriptingModeRecord {
    // One call runs at a time per mode, and engines close only under it, so an
    // engine is never closed while a call on it is in flight.
    mutex: Mutex;
    // Per engine kind, keyed by script code. Insertion order is recency order:
    // a hit re-inserts its state, so the oldest state is first.
    engines: Map<'lua'|'py', Map<string, ScriptingEngineState>>;
}

let ScriptingModes = new Map<string, ScriptingModeRecord>()
let luaFactoryPromise: Promise<void> | null = null;

/**
 * How long no Lua call may be in flight before the idle timer checks whether to release: `onLuaIdleTimer` closes every
 * Lua engine and drops the factory (`releaseIdleLua`) so the wasm module can be collected, unless the selected chat
 * uses Lua, which holds the engines. The first tick after a hold only re-arms, so a release lands 5 to 10 minutes after
 * leaving such a chat. The next Lua call builds a new factory; Lua globals start over as after a reload.
 */
export const LUA_IDLE_RELEASE_MS = 5 * 60 * 1000
// Lua calls between the first statement of the Lua path of `runScripted` and its outermost `finally`. A release
// proceeds only at 0.
let luaCallsInFlight = 0
// Every Lua script the time cap stopped (chunk, handler, edit listener or a stray continuation), recorded
// synchronously at the trip by the cap's `onTripSync`. While a script is off, no call of it runs: its calls return what
// a script without the handler returns. Keyed by the exact text only (no mode, character or chat), so an edited text is
// a new script, and an idle release, an eviction or a close leaves the record.
const luaStops = createLuaStops()
const LUA_STOP_NOTICE_MS = 20000
let luaIdleTimer: ReturnType<typeof setTimeout> | undefined
// Set when a tick held because the selected chat uses Lua; the next tick that finds no Lua chat then re-arms once
// (a grace tick) instead of releasing, so a short visit to another chat does not drop the globals. A release clears it.
let luaIdleHeld = false
// The `globalThis` accessors the current factory's build added or replaced; each getter retains the module.
let luaFactoryGlobals: AccessorRecord[] = []
// Set by the first failed factory build and cleared by the next successful one, so a streak of failures posts one
// notice. Only the building caller reads or writes it.
let luaLoadFailureShown = false

export async function runScripted(code:string, arg:{
    char?:character|groupChat|simpleCharacterArgument,
    chat?:Chat
    data?: string|OpenAIChat[],
    setVar?: (key:string, value:string) => boolean|void,
    getVar?: (key:string) => string,
    lowLevelAccess?: boolean,
    meta?: object,
    mode?: string,
    type?: 'lua'|'py'
    origin?: Origin,
    // Distinct Lua scripts the caller's own trigger list can run in this mode;
    // raises the engine cap above the floor for that list. Never persisted.
    liveScripts?: number,
    // Aborts when the caller abandons this run. An abandoned run never starts, or loses its
    // access id at once, so it can no longer change the chat. Never persisted.
    signal?: AbortSignal,
    // Measurement builds only: receives whether the editDisplay listener ran. Never persisted.
    measureSink?: EditDisplaySink,
}){
    const type: 'lua'|'py' = arg.type ?? 'lua'
    const char = arg.char ?? getCurrentCharacter()
    const data = arg.data ?? ''
    const meta = arg.meta ?? {}
    const mode = arg.mode ?? 'manual'

    let chat = arg.chat ?? getCurrentChat()
    let stopSending = false
    let lowLevelAccess = arg.lowLevelAccess ?? false

    if(type === 'lua'){
        luaCallsInFlight++
    }
    try {
    // A script that is off needs no factory, so a call skipped here never builds one. It stays skipped even if the
    // wait ends before its turn under the mode mutex.
    const stoppedAtEntry = type === 'lua' && luaStops.isStopped(code)
    if(type === 'lua' && !stoppedAtEntry){
        await ensureLuaFactory()
    }
    const modeRecord = getOrCreateModeRecord(mode);

    return await modeRecord.mutex.runExclusive(async () => {
        // A run abandoned while it waited for the mode mutex never builds an engine or runs code.
        if(arg.signal?.aborted){
            return { stopSending: false, chat, res: undefined }
        }
        // A script that is off, in any mode, is skipped before any state is resolved, so the skip inserts no state
        // and evicts no other engine. This mode's own state of it is closed here, under the mode's mutex, only if its
        // own cap tripped: an untripped engine keeps its globals.
        if(type === 'lua' && (stoppedAtEntry || luaStops.isStopped(code))){
            forgetTrippedLuaState(modeRecord, code)
            return backedOffResult(mode, data, chat, arg.origin, arg.measureSink)
        }
        const ScriptingEngineState = resolveEngineState(modeRecord, type, code, arg.liveScripts)
        // An engine whose cap tripped outside any run (a script-built continuation) is never reused.
        if (ScriptingEngineState.type === 'lua' && ScriptingEngineState.cap?.tripped) {
            closeEngineState(ScriptingEngineState)
        }

        // A call with an origin and no explicit override resolves `setChatVar`/
        // `getChatVar` through it, never the selection; a call with no origin
        // keeps the selection-bound defaults. An explicit `setVar`/`getVar` always
        // wins over either default: `triggerlua` passes both, and
        // `runLuaEditTrigger` passes a `getVar` for a send subject.
        const setVar = arg.setVar ?? (arg.origin
            ? (key: string, value: string) => defaultSetVarFor(ScriptingEngineState, key, value)
            : setChatVar)
        const getVar = arg.getVar ?? (arg.origin
            ? (key: string) => defaultGetVarFor(ScriptingEngineState, key)
            : getChatVar)

        ScriptingEngineState.chat = chat
        ScriptingEngineState.char = char
        ScriptingEngineState.subject = arg.origin ? createRunSubject(arg.origin) : null
        ScriptingEngineState.stopSending = false
        ScriptingEngineState.setVar = setVar
        ScriptingEngineState.getVar = getVar
        if (code !== ScriptingEngineState.code) {
            const engineStartT = MEASURE ? performance.now() : 0
            let declareAPI:(name: string, func:Function) => void

            if(ScriptingEngineState.type === 'lua'){
                console.log('Creating new Lua engine for mode:', mode) 
                closeEngineState(ScriptingEngineState)
                const factory = luaFactory
                if(!factory){
                    throw new Error('The Lua factory is not ready')
                }
                ScriptingEngineState.engine = await factory.createEngine({injectObjects: true, enableProxy: false})
                // A script stopped by another engine's trip during the build never runs on this engine.
                if(luaStops.isStopped(code)){
                    forgetLuaState(modeRecord, code)
                    return backedOffResult(mode, data, chat, arg.origin, arg.measureSink)
                }
                const luaEngine = ScriptingEngineState.engine
                // The notice names the character whose run built this engine, fixed now rather than read at trip time.
                const builderName = char.type === 'simple' ? '' : char.name
                // Only the trip that records a stop posts a notice: a trip while the script is off records nothing.
                let waitMinutes: number | null = null
                ScriptingEngineState.cap = installLuaTimeCap(luaEngine, {
                    onTripSync: () => {
                        waitMinutes = luaStops.recordStop(code)
                    },
                    onTrip: () => {
                        if(waitMinutes !== null){
                            postLuaStopNotice(code, builderName, waitMinutes)
                        }
                    },
                })
                const editListeners = new Set<string>()
                ScriptingEngineState.editListeners = editListeners
                luaEngine.global.set('__registerEditListener', (eventType: string) => {
                    editListeners.add(eventType)
                })
                declareAPI = (name:string, func:Function) => {
                    luaEngine.global.set(name, func)
                }
            }
            if(ScriptingEngineState.type === 'py'){
                console.log('Creating new Pyodide context for mode:', mode)
                ScriptingEngineState.pyodide?.close()
                ScriptingEngineState.pyodide = new PyodideContext()
                declareAPI = (name:string, func:Function) => {
                    ScriptingEngineState.pyodide?.declareAPI(name, func as any)
                }
            }
            declareAPI('getChatVar', (id:string,key:string) => {
                return ScriptingEngineState.getVar(key)
            })
            declareAPI('setChatVar', (id:string,key:string, value:string) => {
                if(!ScriptingSafeIds.has(id) && !ScriptingEditDisplayIds.has(id)){
                    return
                }
                ScriptingEngineState.setVar(key, value)
            })
            declareAPI('setChatVarChanged', (id:string,key:string, value:string) => {
                if(!ScriptingSafeIds.has(id) && !ScriptingEditDisplayIds.has(id)){
                    return
                }
                if(ScriptingEngineState.setVar(key, value) === true){
                    return true
                }
            })
            declareAPI('getGlobalVar', (id:string, key:string) => {
                return getGlobalChatVar(key, ScriptingEngineState.subject)
            })
            declareAPI('stopChat', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ScriptingEngineState.stopSending = true
            })
            declareAPI('alertError', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                alertError(value)
            })
            declareAPI('alertNormal', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                alertNormal(value)
            })
            declareAPI('alertInput', (id:string, value:string, defaultValue?:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertInput(value, undefined, defaultValue)
            })
            declareAPI('alertSelect', (id:string, value:string[]) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertSelect(value)
            })
            declareAPI('alertConfirm', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return alertConfirm(value).then(res => res ? true : false)
            })

            // The selection of the three chat readers. The JSON mains and the rows APIs both go through these, so
            // a Lua argument selects the same messages on either path.
            const chatAt = (index:number) => currentChatFor(ScriptingEngineState)?.message.at(index)
            const recentChats = (count:number) => {
                const chats = currentChatFor(ScriptingEngineState)?.message ?? []
                const safeCount = Math.max(0, Math.floor(count || 0))
                const start = Math.max(0, chats.length - safeCount)
                return chats.slice(start)
            }
            const fullChats = () => currentChatFor(ScriptingEngineState)?.message ?? []

            const getChatMain = (id:string, index:number) => {
                const chat = chatAt(index)
                if(!chat){
                    return JSON.stringify(null)
                }
                const data = {
                    role: chat.role,
                    data: chat.data,
                    time: chat.time ?? 0,
                    ...(chat.chatId ? {chatId: chat.chatId} : {})
                }
                return JSON.stringify(data)
            }
            declareAPI('getChatMain', MEASURE ? luaMainTimed('getChatMain', getChatMain) : getChatMain)

            declareAPI('getChatData', (id:string, index:number) => {
                const chat = currentChatFor(ScriptingEngineState)?.message.at(index)
                return chat?.data ?? ''
            })

            declareAPI('getChatRole', (id:string, index:number) => {
                const chat = currentChatFor(ScriptingEngineState)?.message.at(index)
                return chat?.role ?? ''
            })

            const getRecentChatsMain = (id:string, count:number) => {
                return JSON.stringify(recentChats(count).map((v) => ({
                    role: v.role,
                    data: v.data,
                    time: v.time ?? 0,
                    ...(v.chatId ? {chatId: v.chatId} : {}),
                })))
            }
            declareAPI('getRecentChatsMain', MEASURE ? luaMainTimed('getRecentChatsMain', getRecentChatsMain) : getRecentChatsMain)

            declareAPI('setChat', (id:string, index:number, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const message = currentChatFor(ScriptingEngineState)?.message?.at(index)
                if(message){
                    message.data = value ?? ''
                    markWriteFor(ScriptingEngineState)
                }
            })
            declareAPI('setChatRole', (id:string, index:number, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const message = currentChatFor(ScriptingEngineState)?.message?.at(index)
                if(message){
                    message.role = value === 'user' ? 'user' : 'char'
                    markWriteFor(ScriptingEngineState)
                }
            })
            declareAPI('cutChat', (id:string, start:number, end:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const target = currentChatFor(ScriptingEngineState)
                if(target){
                    withSupaRepoint(target, () => {
                        target.message = target.message.slice(start,end)
                    })
                    markWriteFor(ScriptingEngineState)
                }
            })
            declareAPI('removeChat', (id:string, index:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const target = currentChatFor(ScriptingEngineState)
                if(target){
                    withSupaRepoint(target, () => {
                        target.message.splice(index, 1)
                    })
                    markWriteFor(ScriptingEngineState)
                }
            })
            declareAPI('addChat', (id:string, role:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                let roleData:'user'|'char' = role === 'user' ? 'user' : 'char'
                const target = currentChatFor(ScriptingEngineState)
                if(target){
                    target.message.push({role: roleData, data: value ?? ''})
                    markWriteFor(ScriptingEngineState)
                }
            })
            declareAPI('insertChat', (id:string, index:number, role:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                let roleData:'user'|'char' = role === 'user' ? 'user' : 'char'
                const target = currentChatFor(ScriptingEngineState)
                if(target){
                    target.message.splice(index, 0, {role: roleData, data: value ?? ''})
                    markWriteFor(ScriptingEngineState)
                }
            })

            declareAPI('getTokens', async (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return await tokenize(value)
            })

            declareAPI('getChatLength', (id:string) => {
                return currentChatFor(ScriptingEngineState)?.message.length ?? 0
            })

            const getFullChatMain = (id:string) => {
                const data = JSON.stringify(fullChats().map((v) => {
                    return {
                        role: v.role,
                        data: v.data,
                        time: v.time ?? 0,
                        ...(v.chatId ? {chatId: v.chatId} : {})
                    }
                }))
                return data
            }
            declareAPI('getFullChatMain', MEASURE ? luaMainTimed('getFullChatMain', getFullChatMain) : getFullChatMain)

            declareAPI('sleep', (id:string, time:number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                return new Promise((resolve) => {
                    setTimeout(() => {
                        resolve(true)
                    }, time)
                })
            })

            declareAPI('cbs', (value) => {
                return risuChatParser(value, { chara: ownerFor(ScriptingEngineState), subject: ScriptingEngineState.subject })
            })
            
            declareAPI('setFullChatMain', (id:string, value:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const realValue = JSON.parse(value)
                const target = currentChatFor(ScriptingEngineState)
                if(!target){
                    return
                }

                // Each previous message is matched at most once, so no id is ever shared. A payload chatId claims
                // the first previous message holding it, and only if that message is unclaimed (no later holder
                // is tried); every other entry (no id, unknown, duplicate or already claimed) is judged by the
                // same index, role and data against unclaimed previous messages, after all id claims. A matched
                // message keeps every field with only role and data replaced, so the alternatives that follow it
                // stay attached. The script never assigns an id, and nothing is searched in chat.alt. The list is
                // built before target.message is assigned once, so a malformed entry throws with the chat untouched.
                const previousPath = target.message.slice()
                const firstById = new Map<string, number>()
                for(let k = 0; k < previousPath.length; k++){
                    const previousId = previousPath[k].chatId
                    if(previousId && !firstById.has(previousId)){
                        firstById.set(previousId, k)
                    }
                }
                const claimed = new Set<number>()
                const matchedAt = new Map<number, number>()
                for(let index = 0; index < realValue.length; index++){
                    const wanted = realValue[index].chatId
                    if(typeof wanted === 'string' && wanted){
                        const k = firstById.get(wanted)
                        if(k !== undefined && !claimed.has(k)){
                            claimed.add(k)
                            matchedAt.set(index, k)
                        }
                    }
                }
                for(let index = 0; index < realValue.length; index++){
                    const previous = previousPath[index]
                    if(!matchedAt.has(index) && previous && !claimed.has(index)
                        && previous.role === realValue[index].role && previous.data === realValue[index].data){
                        claimed.add(index)
                        matchedAt.set(index, index)
                    }
                }
                target.message = realValue.map((v, index) => {
                    const k = matchedAt.get(index)
                    if(k !== undefined){
                        const message:Message = {
                            ...previousPath[k],
                            role: v.role,
                            data: v.data
                        }
                        return message
                    }
                    const message:Message = {
                        role: v.role,
                        data: v.data
                    }
                    return message
                })
                clearSupaMemoryIfEmpty(target)
                if(target.message.length === 0 && previousPath.length > 0){
                    clearAltOnFullClear(target)
                }
                else{
                    reattachOrphans(target, previousPath)
                }
                markWriteFor(ScriptingEngineState)
            })

            declareAPI('logMain', (value:string) => {
                console.log(JSON.parse(value))
            })

            declareAPI('reloadDisplay', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                redrawGuiSoft()
            })

            declareAPI('reloadChat', (id: string, index: number) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                ReloadChatPointer.update((v) => {
                    v[index] = (v[index] ?? 0) + 1
                    return v
                })
            })

            //Low Level Access
            declareAPI('similarity', async (id:string, source:string, value:string[]) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                const processer = new HypaProcesser()
                await processer.addText(value)
                return await processer.similaritySearch(source)
            })

            declareAPI('request', async (id:string, url:string) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }

                if(lastRequestResetTime + 60000 < Date.now()){
                    lastRequestsCount = 0
                    lastRequestResetTime = Date.now()
                }
                
                if(lastRequestsCount > 5){
                    return JSON.stringify({
                        status: 429,
                        data: 'Too many requests. you can request 5 times per minute'
                    })
                }

                lastRequestsCount++

                try {
                    //for security and other reasons, only get request in 120 char is allowed
                    if(url.length > 120){
                        return JSON.stringify({
                            status: 413,
                            data: 'URL to large. max is 120 characters'
                        })
                    }

                    if(!url.startsWith('https://')){
                        return JSON.stringify({
                            status: 400,
                            data: "Only https requests are allowed"
                        })
                    }

                    const bannedURL = [
                        "https://realm.risuai.net",
                        "https://risuai.net",
                        "https://risuai.xyz"
                    ]

                    for(const burl of bannedURL){

                        if(url.startsWith(burl)){
                            return JSON.stringify({
                                status: 400,
                                data: "request to " + url + ' is not allowed'
                            })
                        }
                    }

                    //browser fetch
                    const d = await untrustedNativeFetch(url, {
                        method: "GET"
                    })
                    const text = await d.text()
                    return JSON.stringify({
                        status: d.status,
                        data: text
                    })

                } catch (error) {
                    return JSON.stringify({
                        status: 400,
                        data: 'internal error'
                    })
                }
            })

            declareAPI('generateImage', async (id:string, value:string, negValue:string = '', options?:ImageGenerationOptions & { name?: string }) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                // A gone or ambiguous group member skips rather than
                // falling back to the group -- the runner is only usable
                // here when it is either not a group member at all, or a
                // member that still resolves.
                if(ScriptingEngineState.subject?.origin.memberChaId && ScriptingEngineState.subject.memberStatus() !== 'ok'){
                    return 'Error: Image generation failed'
                }
                const orientation = options?.orientation
                if(orientation !== undefined && orientation !== 'landscape' && orientation !== 'portrait'){
                    return 'Error: Image orientation must be landscape or portrait, received ' + orientation
                }
                if(!isNAICharacterList(options?.characters)){
                    return 'Error: Image characters must be a list with no gaps or named keys'
                }

                // An image request does not pass `requestChatData`: one of a send a plugin reload ended fails here.
                if(sendBlockedByReload(undefined, ScriptingEngineState.subject?.origin)){
                    return 'Error: Image generation failed'
                }
                const runner = ScriptingEngineState.char ?? char
                const gen = await generateAIImage(value, runner as character, negValue, 'inlay', options)
                if(!gen){
                    return 'Error: Image generation failed'
                }
                const imgHTML = new Image()
                imgHTML.src = gen
                const name = typeof options?.name === 'string' && options.name ? options.name : undefined
                const inlay = await writeInlayImage(imgHTML, { name })
                return `{{inlay::${inlay}}}`
            })

            declareAPI('getCharacterImageMain', async (id:string) => {
                try {
                    const character = ownerFor(ScriptingEngineState)

                    if (!character || character.type === 'group' || !character.image) {
                        return ''
                    }

                    const img = await readImage(character.image)
                    const imgObj = new Image()
                    const extention = character.image.split('.').at(-1)

                    imgObj.src = URL.createObjectURL(new Blob([asBuffer(img)], {type: `image/${extention}`}))

                    const imgid = await writeInlayImage(imgObj, { name: character.image, ext: extention, id: character.image})

                    if (imgid) {
                        return `{{inlayed::${imgid}}}`
                    }
                    console.warn('Failed to create character image inlay')
                    return ''
                } catch (error) {
                    console.error('Error in getCharacterImageMain:', error)
                    return ''
                }
            })

            declareAPI('getPersonaImageMain', async (id:string) => {
                try {
                    const icon = getUserIcon(personaChatFor(ScriptingEngineState))

                    if(!icon) {
                        return ''
                    }

                    const img = await readImage(icon)
                    const imgObj = new Image()
                    const extention = icon.split('.').at(-1)

                    imgObj.src = URL.createObjectURL(new Blob([asBuffer(img)], {type: `image/${extention}`}))

                    const imgid = await writeInlayImage(imgObj, { name: icon, ext: extention, id: icon})

                    if (imgid) {
                        return `{{inlayed::${imgid}}}`
                    }
                    
                    console.warn('Failed to create persona image inlay')
                    return ''
                } catch (error) {
                    console.error('Error in getPersonaImageMain:', error)
                    return ''
                }
            })

            declareAPI('hash', async (id:string, value:string) => {
                return await hasher(new TextEncoder().encode(value))
            })

            const parseLuaOptions = (optionsStr?: string) => {
                if (!optionsStr) {
                    return {};
                }

                try {
                    const parsed = JSON.parse(optionsStr);
                    return parsed && typeof parsed === 'object' ? parsed : {};
                } catch {
                    return {};
                }
            };

            const collectLuaStreamText = async (stream: ReadableStream<StreamResponseChunk>) => {
                const reader = stream.getReader();
                let text = '';

                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) {
                            break;
                        }
                        if (value && typeof value['0'] === 'string') {
                            text = value['0'];
                        }
                    }
                } finally {
                    reader.releaseLock();
                }

                return text;
            };

            declareAPI('LLMMain', async (id:string, promptStr:string, useMultimodal: boolean = false, optionsStr: string = '') => {
                let prompt:{
                    role: string,
                    content: string
                }[] = JSON.parse(promptStr)
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                let promptbody:OpenAIChat[] = prompt.map((dict) => {
                    let role:'system'|'user'|'assistant' = 'assistant'
                    switch(dict['role']){
                        case 'system':
                        case 'sys':
                            role = 'system'
                            break
                        case 'user':
                            role = 'user'
                            break
                        case 'assistant':
                        case 'bot':
                        case 'char':{
                            role = 'assistant'
                            break
                        }
                    }

                    return {
                        content: dict['content'] ?? '',
                        role: role,
                    }
                })

                if(useMultimodal) {
                    for(const msg of promptbody) {
                        const inlays:string[] = []
                        msg.content = msg.content.replace(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g, (
                            match: string,
                            p1: string,
                            p2: string
                        ) => {
                            if(msg.role === 'assistant') {
                                if(p2 && p1 === 'inlayeddata') {
                                    inlays.push(p2)
                                }
                            }
                            else {
                                if(p2) {
                                    inlays.push(p2)
                                }
                            }
                            return ''
                        })
                        
                        const multimodals = await multimodalsOfInlays(inlays)

                        msg.multimodals = multimodals.length > 0 ? multimodals : undefined
                    }
                }

                const options = parseLuaOptions(optionsStr) as { streaming?: boolean }
                const result = await requestChatDataLazy({
                    formated: promptbody,
                    bias: {},
                    useStreaming: options.streaming === true,
                    forceStreaming: options.streaming === true,
                    noMultiGen: true,
                    subject: ScriptingEngineState.subject ?? undefined,
                    chatTools: true,
                }, 'model')

                if(result.type === 'fail'){
                    return JSON.stringify({
                        success: false,
                        result: 'Error: ' + result.result
                    })
                }

                if(result.type === 'streaming'){
                    try {
                        return JSON.stringify({
                            success: true,
                            result: await collectLuaStreamText(result.result)
                        })
                    } catch (error) {
                        return JSON.stringify({
                            success: false,
                            result: 'Error: ' + error
                        })
                    }
                }

                if(result.type === 'multiline'){
                    return JSON.stringify({
                        success: false,
                        result: result.result
                    })
                }

                return JSON.stringify({
                    success: true,
                    result: result.result
                })
            })

            declareAPI('simpleLLM', async (id:string, prompt:string) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                const result = await requestChatDataLazy({
                    formated: [{
                        role: 'user',
                        content: prompt
                    }],
                    bias: {},
                    useStreaming: false,
                    noMultiGen: true,
                    subject: ScriptingEngineState.subject ?? undefined,
                    chatTools: true,
                }, 'model')

                if(result.type === 'fail'){
                    return {
                        success: false,
                        result: 'Error: ' + result.result
                    }
                }

                if(result.type === 'streaming' || result.type === 'multiline'){
                    return {
                        success: false,
                        result: result.result
                    }
                }

                return {
                    success: true,
                    result: result.result
                }
            })
            
            declareAPI('getName', (id:string) => {
                return ownerFor(ScriptingEngineState)?.name
            })

            declareAPI('setName', (id:string, name:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                if(typeof name !== 'string'){
                    throw('Invalid data type')
                }
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return
                }
                owner.name = name
                markWriteFor(ScriptingEngineState)
            })

            declareAPI('getDescription', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return
                }
                if(owner.type === 'group'){
                    throw('Character is a group')
                }
                return owner.desc
            })

            declareAPI('setDescription', (id:string, desc:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                if(typeof desc !== 'string'){
                    throw('Invalid data type')
                }
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return
                }
                if(owner.type === 'group'){
                    throw('Character is a group')
                }
                owner.desc = desc
                markWriteFor(ScriptingEngineState)
            })

            declareAPI('getCharacterFirstMessage', (id:string, index?:number|null) => {
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return undefined
                }
                if(index === undefined || index === null || index === -1){
                    return owner.firstMessage
                }
                // Any other index must name an existing alternate greeting;
                // an out-of-range or non-integer index reads as empty.
                if(typeof index === 'number' && Number.isInteger(index)){
                    return owner.alternateGreetings?.[index] ?? ''
                }
                return ''
            })

            declareAPI('setCharacterFirstMessage', (id:string, data:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                if(typeof data !== 'string'){
                    return false
                }
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return false
                }
                owner.firstMessage = data
                markWriteFor(ScriptingEngineState)
                return true
            })

            declareAPI('getPersonaName', (id:string) => {
                return getUserName(personaChatFor(ScriptingEngineState))
            })

            declareAPI('getPersonaDescription', (id:string) => {
                const char = ownerFor(ScriptingEngineState)

                return risuChatParser(getPersonaPrompt(personaChatFor(ScriptingEngineState)), { chara: char, subject: ScriptingEngineState.subject })
            })

            declareAPI('getAuthorsNote', (id:string) => {
                return currentChatFor(ScriptingEngineState)?.note ?? ''
            })

            declareAPI('getBackgroundEmbedding', (id:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                const owner = ownerFor(ScriptingEngineState)
                return owner?.backgroundHTML
            })

            declareAPI('setBackgroundEmbedding', (id:string, data:string) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }
                if(typeof data !== 'string'){
                    return false
                }
                const owner = ownerFor(ScriptingEngineState)
                if(!owner){
                    return false
                }
                owner.backgroundHTML = data
                markWriteFor(ScriptingEngineState)
                return true
            })

            // Lore books
            declareAPI('getLoreBooksMain', (id:string, search:string) => {
                const selectedChar = ownerFor(ScriptingEngineState)
                if (!selectedChar || selectedChar.type !== 'character') {
                    return
                }

                const loreSources = [
                    currentChatFor(ScriptingEngineState)?.localLore ?? [],
                    selectedChar.globalLore,
                    getModuleLorebooks(ScriptingEngineState.subject)
                ]

                const found = []
                for (const source of loreSources) {
                    for (const b of source) {
                        if (b.comment === search) {
                            found.push({ ...b, content: risuChatParser(b.content, { chara: selectedChar, subject: ScriptingEngineState.subject }) })
                        }
                    }
                }

                return JSON.stringify(found)
            })

            type upsertLoreBookOptions = {
                alwaysActive?: boolean
                insertOrder?: number
                key?: string
                secondKey?: string
                regex?: boolean
            }

            declareAPI('upsertLocalLoreBook', (id:string, name:string, content:string, options:upsertLoreBookOptions) => {
                if(!ScriptingSafeIds.has(id)){
                    return
                }

                // The runner's own type gates this, read fresh every call --
                // never the `char` this closure was built with, which goes
                // stale the moment a later call reuses this same engine for
                // a different character. A group's member is always type
                // 'character', so a group run skips the check and instead
                // writes to the group's own chat below: that write must land
                // even when the member is gone or ambiguous.
                const runner = ScriptingEngineState.char ?? char
                const isGroupRun = !!ScriptingEngineState.subject?.origin.memberChaId
                if(!isGroupRun && runner.type !== 'character'){
                    return
                }

                const targetChat = currentChatFor(ScriptingEngineState)
                if(!targetChat){
                    return
                }

                const {
                    alwaysActive = false,
                    insertOrder = 100,
                    key = '',
                    regex = false,
                    secondKey = '',
                } = options

                const newLocalLoreBooks = targetChat.localLore.filter((book) => book.comment !== name)
                newLocalLoreBooks.push({
                    alwaysActive,
                    comment: name,
                    content: content,
                    insertorder: insertOrder,
                    mode: 'normal',
                    key,
                    secondkey: secondKey,
                    selective: !!secondKey,
                    useRegex: regex,
                })
                targetChat.localLore = newLocalLoreBooks
                markWriteFor(ScriptingEngineState)
            })

            declareAPI('loadLoreBooksMain', async (id:string, reserve:number) => {
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }

                const selectedChar = ownerFor(ScriptingEngineState)

                if (!selectedChar || selectedChar.type !== 'character') {
                    return
                }

                // Captured before `loadLoreBookV3Prompt`'s own awaits, so the
                // per-book parse below reads this call's one snapshot rather
                // than resolving again once the scan's `tokenize` awaits have
                // let the run's own memo go stale.
                const bookSubject = ScriptingEngineState.subject ? snapshotSubject(ScriptingEngineState.subject.resolve()) : undefined

                const fullLoreBooks = (await loadLoreBookV3Prompt(ScriptingEngineState.subject)).actives
                const db = getDatabase()
                const maxContext = db.maxContext - reserve
                if (maxContext < 0) {
                    return JSON.stringify([])
                }

                let totalTokens = 0
                const loreBooks = []

                for (const book of fullLoreBooks) {
                    const parsed = risuChatParser(book.prompt, { chara: selectedChar, subject: bookSubject }).trim()
                    if (parsed.length === 0) {
                        continue
                    }

                    const tokens = await tokenize(parsed)

                    if (totalTokens + tokens > maxContext) {
                        break
                    }
                    totalTokens += tokens
                    loreBooks.push({
                        data: parsed,
                        role: book.role === 'assistant' ? 'char' : book.role,
                    })
                }

                return JSON.stringify(loreBooks)
            })

            declareAPI('axLLMMain', async (id:string, promptStr:string, useMultimodal: boolean = false, optionsStr: string = '') => {
                let prompt:{
                    role: string,
                    content: string
                }[] = JSON.parse(promptStr)
                if(!ScriptingLowLevelIds.has(id)){
                    return
                }
                let promptbody:OpenAIChat[] = prompt.map((dict) => {
                    let role:'system'|'user'|'assistant' = 'assistant'
                    switch(dict['role']){
                        case 'system':
                        case 'sys':
                            role = 'system'
                            break
                        case 'user':
                            role = 'user'
                            break
                        case 'assistant':
                        case 'bot':
                        case 'char':{
                            role = 'assistant'
                            break
                        }
                    }

                    return {
                        content: dict['content'] ?? '',
                        role: role,
                    }
                })

                if(useMultimodal) {
                    for(const msg of promptbody) {
                        const inlays:string[] = []
                        msg.content = msg.content.replace(/{{(inlay|inlayed|inlayeddata)::(.+?)}}/g, (
                            match: string,
                            p1: string,
                            p2: string
                        ) => {
                            if(msg.role === 'assistant') {
                                if(p2 && p1 === 'inlayeddata') {
                                    inlays.push(p2)
                                }
                            }
                            else {
                                if(p2) {
                                    inlays.push(p2)
                                }
                            }
                            return ''
                        })
                        
                        const multimodals = await multimodalsOfInlays(inlays)

                        msg.multimodals = multimodals.length > 0 ? multimodals : undefined
                    }
                }

                const options = parseLuaOptions(optionsStr) as { mode?: string, streaming?: boolean }
                const modes = new Set(['emotion', 'memory', 'otherAx', 'submodel', 'translate'])
                const mode = options.mode ?? 'otherAx'
                if (!modes.has(mode)) {
                    return JSON.stringify({
                        result: 'Error: Invalid axLLM mode: ' + mode,
                        success: false
                    })
                }
                const result = await requestChatDataLazy({
                    formated: promptbody,
                    bias: {},
                    useStreaming: options.streaming === true,
                    forceStreaming: options.streaming === true,
                    noMultiGen: true,
                    subject: ScriptingEngineState.subject ?? undefined,
                    chatTools: true,
                }, mode as 'emotion' | 'memory' | 'otherAx' | 'submodel' | 'translate')

                if(result.type === 'fail'){
                    return JSON.stringify({
                        success: false,
                        result: 'Error: ' + result.result
                    })
                }

                if(result.type === 'streaming'){
                    try {
                        return JSON.stringify({
                            success: true,
                            result: await collectLuaStreamText(result.result)
                        })
                    } catch (error) {
                        return JSON.stringify({
                            success: false,
                            result: 'Error: ' + error
                        })
                    }
                }

                if(result.type === 'multiline'){
                    return JSON.stringify({
                        success: false,
                        result: result.result
                    })
                }

                return JSON.stringify({
                    success: true,
                    result: result.result
                })
            })

            declareAPI('getCharacterLastMessage', (id: string) => {
                // With an origin, re-resolved on every call, never the chat
                // object held since the call began -- a replacement of the
                // origin chat's slot during this call's own await must still
                // be seen here. With no origin, this is `state.chat`, fixed
                // for the whole call, so a replacement of that slot during
                // an await is not seen.
                const chat = currentChatFor(ScriptingEngineState)
                if (!chat) {
                    return ''
                }

                const selchar = ownerFor(ScriptingEngineState)

                let pointer = chat.message.length - 1
                while (pointer >= 0) {
                    if (chat.message[pointer].role === 'char') {
                        const messageData = chat.message[pointer].data
                        return messageData
                    }
                    pointer--
                }

                return selchar ? firstMessageOf(selchar, chat) : undefined
            })

            declareAPI('getUserLastMessage', (id: string) => {
                const chat = currentChatFor(ScriptingEngineState)
                if (!chat) {
                    return ''
                }

                let pointer = chat.message.length - 1
                while (pointer >= 0) {
                    if (chat.message[pointer].role === 'user') {
                        const messageData = chat.message[pointer].data
                        return messageData
                    }
                    pointer--
                }
                return ''
            })

            console.log('Running Lua code:', code)
            if(ScriptingEngineState.type === 'lua'){
                if(MEASURE){
                    // The measured wrapper text calls these two; a normal build never declares them.
                    declareAPI('__risuMeasureNow', () => performance.now())
                    declareAPI('__risuMeasureNote', (entry:string, startT:number) => {
                        noteLuaCall(entry, performance.now() - startT, 0)
                    })
                }
                // Lua-only fast path of the chat readers: flat rows `[role, data, time, chatId | false, ...]`, or `false`
                // when the reader must use the JSON mains. Not declared for Python; `luaChatReaders` removes the
                // globals before user code runs.
                const rowsAt = (id:string, index:number): ChatRows => {
                    const chat = chatAt(index)
                    return chat ? chatRowsOf([chat]) : []
                }
                const rowsRecent = (id:string, count:number): ChatRows => chatRowsOf(recentChats(count))
                const rowsFull = (id:string): ChatRows => chatRowsOf(fullChats())
                declareAPI('__risuChatRowsAt', MEASURE ? luaRowsTimed('getChatRows', rowsAt) : rowsAt)
                declareAPI('__risuChatRowsRecent', MEASURE ? luaRowsTimed('getRecentChatsRows', rowsRecent) : rowsRecent)
                declareAPI('__risuChatRowsFull', MEASURE ? luaRowsTimed('getFullChatRows', rowsFull) : rowsFull)
                const chunkEngine = ScriptingEngineState.engine
                const chunkCap = ScriptingEngineState.cap
                if(chunkEngine){
                    // Set when this script is off at a resume of its suspended chunk: the chunk stops there, which is a
                    // skip and not an error, and is never committed.
                    let backedOffMidChunk = false
                    try {
                        await settleLuaCall(chunkCap, () => runLuaChunk(chunkEngine, luaCodeWrapper(code), () => {
                            if(chunkCap?.tripped){
                                return true
                            }
                            if(luaStops.isStopped(code)){
                                backedOffMidChunk = true
                                return true
                            }
                            return false
                        }))
                    } catch (error) {
                        if(!chunkCap?.tripped && !backedOffMidChunk){
                            // `code` is committed only after a completed chunk, which alone makes the next call
                            // rebuild and re-run it; the forget leaves no open engine or cache slot of a failed chunk.
                            forgetLuaState(modeRecord, code)
                            throw error
                        }
                        if(backedOffMidChunk){
                            forgetLuaState(modeRecord, code)
                            return backedOffResult(mode, data, chat, arg.origin, arg.measureSink)
                        }
                        // A stopped chunk ends the run as a script error does: the engine is discarded and
                        // the call carries on with what the run already holds.
                        closeEngineState(ScriptingEngineState)
                        chat = currentChatFor(ScriptingEngineState) ?? ScriptingEngineState.chat
                        return { stopSending: !!ScriptingEngineState.stopSending, chat, res: undefined }
                    }
                }
            }
            if(ScriptingEngineState.type === 'py'){
                await ScriptingEngineState.pyodide?.init(code)
            }
            ScriptingEngineState.code = code
            if(MEASURE && ScriptingEngineState.type === 'lua'){
                noteLuaCall('engine:create', performance.now() - engineStartT, 0)
            }
        }
        // An abort that landed while the engine was created or the module code loaded stops the run
        // here. No await may lie between this check and the abort listener below: the id must never
        // exist without a listener that can revoke it.
        if(arg.signal?.aborted){
            return { stopSending: false, chat, res: undefined }
        }
        // A script stopped while this chunk finished calls no handler, and neither does an engine whose own cap tripped.
        // Nothing awaits between this check and the handler call.
        if(ScriptingEngineState.type === 'lua' && (luaStops.isStopped(code) || ScriptingEngineState.cap?.tripped)){
            forgetLuaState(modeRecord, code)
            return backedOffResult(mode, data, chat, arg.origin, arg.measureSink)
        }
        let accessKey = v4()
        if(mode === 'editDisplay'){
            ScriptingEditDisplayIds.add(accessKey)
        }
        else{
            ScriptingSafeIds.add(accessKey)
            if(lowLevelAccess){
                ScriptingLowLevelIds.add(accessKey)
            }
        }
        const revokeAccess = () => {
            ScriptingSafeIds.delete(accessKey)
            ScriptingLowLevelIds.delete(accessKey)
            ScriptingEditDisplayIds.delete(accessKey)
        }
        const onAbandon = () => detach('A script run revocation', revokeAccess)
        arg.signal?.addEventListener('abort', onAbandon, { once: true })
        // The run's own cap, held locally: a discard clears the state's reference. At the trip the id is revoked
        // synchronously, so no id-gated API acts for this run afterwards.
        const cap = ScriptingEngineState.type === 'lua' ? ScriptingEngineState.cap : undefined
        const disarm = cap?.armRun(revokeAccess)
        let res:any
        try {
            if(ScriptingEngineState.type === 'lua'){
                const luaEngine = ScriptingEngineState.engine
                try {
                    switch(mode){
                        case 'input':{
                            const func = luaEngine.global.get('onInput')
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey)), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey))
                            }
                            break
                        }
                        case 'output':{
                            const func = luaEngine.global.get('onOutput')
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey)), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey))
                            }
                            break
                        }
                        case 'start':{
                            const func = luaEngine.global.get('onStart')
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey)), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey))
                            }
                            break
                        }
                        case 'onButtonClick':{
                            const func = luaEngine.global.get('onButtonClick')
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey, data)), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey, data))
                            }
                            break
                        }
                        case 'onFormSubmit':{
                            const func = luaEngine.global.get('onFormSubmit')
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey, data, JSON.stringify(meta))), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey, data, JSON.stringify(meta)))
                            }
                            break
                        }
                        case 'editRequest':
                        case 'editDisplay':
                        case 'editInput':
                        case 'editOutput':{
                            // Code that never subscribed to this edit event returns the
                            // input unchanged, without a Lua call or a JSON round trip.
                            if (!ScriptingEngineState.editListeners?.has(mode)) {
                                if (MEASURE && arg.measureSink) {
                                    arg.measureSink.outcome = 'skip'
                                }
                                res = data
                                break
                            }
                            const func = luaEngine.global.get('callListenMain')
                            if(func){
                                // editDisplay takes a raw string, and must output a raw string
                                const directString = mode === 'editDisplay'
                                const stringifyListenArgs = () => ({
                                    value: directString ? data : JSON.stringify(data),
                                    serializedMeta: JSON.stringify(meta),
                                })
                                const { value, serializedMeta } = MEASURE
                                    ? timedLuaSync('listen:stringify', stringifyListenArgs, (args) => (typeof args.value === 'string' ? args.value.length : 0) + (args.serializedMeta ?? '').length)
                                    : stringifyListenArgs()

                                const listenStartT = MEASURE ? performance.now() : 0
                                if (MEASURE && arg.measureSink) {
                                    arg.measureSink.outcome = 'listen'
                                }
                                res = MEASURE
                                    ? await timedLuaCall(() => settleLuaCall(cap, () => func(mode, accessKey, value, serializedMeta)), `listen:lua:${mode}`, `mode:${mode}`)
                                    : await settleLuaCall(cap, () => func(mode, accessKey, value, serializedMeta))
                                if (MEASURE && arg.measureSink) {
                                    arg.measureSink.listenMs = performance.now() - listenStartT
                                }
                                if (!directString) {
                                    res = MEASURE
                                        ? timedLuaSync('listen:parse', () => JSON.parse(res), () => (typeof res === 'string' ? res.length : 0))
                                        : JSON.parse(res)
                                }
                            }
                            break
                        }
                        default:{
                            const func = luaEngine.global.get(mode)
                            if(func){
                                res = MEASURE ? await timedLuaCall(() => settleLuaCall(cap, () => func(accessKey)), `mode:${mode}`) : await settleLuaCall(cap, () => func(accessKey))
                            }
                            break
                        }
                    }   
                    if(res === false){
                        stopSending = true
                    }
                } catch (error) {
                    console.error(error)
                }
                // A call that settled while the cap was tripped is a stop, whatever it returned or threw:
                // it yields no result, and the engine is discarded.
                if(cap?.tripped){
                    res = undefined
                    closeEngineState(ScriptingEngineState)
                }
            }
            if(ScriptingEngineState.type === 'py'){
                switch(mode){
                    case 'input':{
                        res = await ScriptingEngineState.pyodide?.python(`onInput('${accessKey}')`)
                        break
                    }
                    case 'output':{
                        res = await ScriptingEngineState.pyodide?.python(`onOutput('${accessKey}')`)
                        break
                    }
                    case 'start':{
                        res = await ScriptingEngineState.pyodide?.python(`onStart('${accessKey}')`)
                        break
                    }
                    case 'onButtonClick':{
                        res = await ScriptingEngineState.pyodide?.python(`onButtonClick('${accessKey}', '${data as string}')`)
                        break
                    }
                    case 'editRequest':
                    case 'editDisplay':
                    case 'editInput':
                    case 'editOutput':{
                        res = await ScriptingEngineState.pyodide?.python(`callListenMain('${mode}', '${accessKey}', '${JSON.stringify(data)}', '${JSON.stringify(meta)}')`)
                        res = JSON.parse(res)
                        break
                    }
                    default:{
                        res = await ScriptingEngineState.pyodide?.python(`${mode}('${accessKey}')`)
                        break
                    }
                }
            }
        } finally {
            // An access id grants its capabilities only while its own run is in
            // progress. Every exit from the engine call (a normal return, a
            // rejected Python call, a result that fails to parse) revokes it here,
            // so a script that kept the id cannot use it from a later run. Only
            // this run's id is removed; concurrent runs of other modes keep theirs.
            disarm?.()
            arg.signal?.removeEventListener('abort', onAbandon)
            revokeAccess()
        }
        chat = currentChatFor(ScriptingEngineState) ?? ScriptingEngineState.chat
        stopSending = stopSending || !!ScriptingEngineState.stopSending

        return {
            stopSending, chat, res
        }
    })
    } finally {
        if(type === 'lua'){
            noteLuaCallExit()
        }
    }
}

async function makeLuaFactory(){
    // The engine package is a lazy chunk. Reading the export here makes a failed import reject before the capture
    // below, so there is nothing to restore.
    const { LuaFactory: RuntimeLuaFactory } = await import('./luaRuntime')
    // The build ships glue.wasm as an app asset; without a URI wasmoon fetches it
    // from unpkg.com in a browser or WebView, so Lua would fail offline.
    // The glue's `globalThis` accessors are recorded while the build runs, so a release can remove them.
    const { value: _luaFactory, records } = await captureAddedAccessors(
        globalThis,
        () => new RuntimeLuaFactory(luaWasmUrl),
        (factory) => factory.getLuaModule(),
    )
    async function mountFile(name:string){
        let code = ''
        for(let i = 0; i < 3; i++){
            try {
                const res = await fetch('/lua/' + name)
                if(res.status >= 200 && res.status < 300){
                    code = await res.text()
                    break
                }
            } catch (error) {}
        }
        await _luaFactory.mountFile(name,code)
    }

    try {
        await mountFile('json.lua')
    } catch (error) {
        restoreAccessors(globalThis, records)
        throw error
    }
    luaFactory = _luaFactory
    luaFactoryGlobals = records
}

// Runs in the outermost `finally` of every counted Lua call. A countdown already running is restarted, so it measures
// the time since the last call ended.
function noteLuaCallExit() {
    luaCallsInFlight--
    if (luaCallsInFlight === 0 && luaFactory) {
        clearTimeout(luaIdleTimer)
        luaIdleTimer = setTimeout(onLuaIdleTimer, LUA_IDLE_RELEASE_MS)
    }
}

// The idle timer's callback; it never throws. While the selected chat uses Lua it holds and re-arms. The first tick
// without a Lua chat after a hold re-arms once more; any other tick releases. A scan that throws counts as no Lua chat.
function onLuaIdleTimer() {
    let usesLua = false
    try {
        usesLua = selectedChatUsesLua()
    } catch {
        usesLua = false
    }
    if (usesLua) {
        luaIdleHeld = true
    } else if (luaIdleHeld) {
        luaIdleHeld = false
    } else {
        releaseIdleLua()
        return
    }
    luaIdleTimer = setTimeout(onLuaIdleTimer, LUA_IDLE_RELEASE_MS)
}

/**
 * Closes every Lua engine state, drops the factory and removes the `globalThis` accessors its build added, in one
 * synchronous step, and only while no Lua call is in flight. A call that starts afterwards finds no factory and builds
 * a new one. It never touches `luaFactoryPromise`, so a build in progress stays single-flight. It is unconditional:
 * it does not consult the selected chat, which only `onLuaIdleTimer` does.
 */
function releaseIdleLua(): { released: boolean, closed: number } {
    if (luaCallsInFlight > 0 || !luaFactory) {
        return { released: false, closed: 0 }
    }
    let closed = 0
    for (const record of ScriptingModes.values()) {
        for (const state of record.engines.get('lua')?.values() ?? []) {
            closeEngineState(state)
            closed++
        }
        record.engines.delete('lua')
    }
    luaFactory = undefined
    restoreAccessors(globalThis, luaFactoryGlobals)
    luaFactoryGlobals = []
    clearTimeout(luaIdleTimer)
    luaIdleTimer = undefined
    luaIdleHeld = false
    return { released: true, closed }
}

async function ensureLuaFactory() {
    if (luaFactory) return;
    
    if (luaFactoryPromise) {
        try {
            await luaFactoryPromise;
        } catch (error) {
            luaFactoryPromise = null;
        }
        return;
    }

    try {
        luaFactoryPromise = makeLuaFactory();
        await luaFactoryPromise;
        luaLoadFailureShown = false;
    } catch (error) {
        if (!luaLoadFailureShown) {
            luaLoadFailureShown = true;
            alertToast(language.luaEngineLoadFailed);
        }
        throw error;
    } finally {
        luaFactoryPromise = null;
    }
}

// Synchronous, so two callers of a new mode never get two records.
function getOrCreateModeRecord(mode: string): ScriptingModeRecord {
    let record = ScriptingModes.get(mode);
    if (!record) {
        record = { mutex: new Mutex(), engines: new Map() };
        ScriptingModes.set(mode, record);
    }
    return record;
}

/**
 * The measurement hook of the trigger-Lua wasm memory (#1715). `linearBytes` is the byte length of the shared wasm
 * linear memory the factory's module owns (`null` before the factory exists or after a release); it is the module's own
 * high water, not process memory. `release` is the idle release (`releaseIdleLua`) run now: it closes every engine state,
 * drops the factory and its `globalThis` accessors so the module can be collected, and declines while a Lua call is in
 * flight, whichever chat is open; the next Lua run builds a new factory. `moduleRef` is a WeakRef to the current
 * factory's module (`null` without a factory), for checking that a release made it collectable.
 * A measurement build only: the call sits under `MEASURE`
 * and a normal build folds it away.
 */
function installLuaMemoryMeter(target: object = globalThis){
    const meter = {
        async linearBytes(): Promise<number | null> {
            const factory = luaFactory
            if(!factory){
                return null
            }
            return (await factory.getLuaModule()).module.HEAPU8.byteLength
        },
        async release(): Promise<{ released: boolean, closed: number, before: number | null }> {
            const before = await meter.linearBytes()
            return { ...releaseIdleLua(), before }
        },
        async moduleRef(): Promise<WeakRef<object> | null> {
            const factory = luaFactory
            if(!factory){
                return null
            }
            return new WeakRef((await factory.getLuaModule()).module)
        },
    }
    ;(target as { __risuLuaMem?: typeof meter }).__risuLuaMem = meter
}

if(MEASURE){
    installLuaMemoryMeter()
}

/**
 * Closes and removes this mode's state of a script, if it has one. Called only under the mode's mutex.
 * It looks the state up without refreshing its recency and touches no other state.
 */
function forgetLuaState(record: ScriptingModeRecord, code: string) {
    const states = record.engines.get('lua')
    const state = states?.get(code)
    if (states && state) {
        closeEngineState(state)
        states.delete(code)
    }
}

/** `forgetLuaState`, only for a state whose own cap tripped; the same lookup, so no recency change. */
function forgetTrippedLuaState(record: ScriptingModeRecord, code: string) {
    const state = record.engines.get('lua')?.get(code)
    if (state?.type === 'lua' && state.cap?.tripped) {
        forgetLuaState(record, code)
    }
}

/**
 * The notice of one recorded stop. The action id carries the exact text, so a new stop of a script replaces its older
 * notice, whose button could otherwise end the new wait, and no other script's notice.
 */
function postLuaStopNotice(code: string, builderName: string, waitMinutes: number) {
    const actionId = `lua-stop:${code}`
    dismissUndo(actionId)
    postUndoToast({
        text: language.luaTriggerStopped(builderName),
        sub: language.luaTriggerStoppedWait(waitMinutes),
        actionLabel: language.luaTriggerRunAgain,
        durationMs: LUA_STOP_NOTICE_MS,
        action: {
            id: actionId,
            failedText: language.luaTriggerRunAgainFailed,
            run: () => {
                luaStops.allow(code)
                return { ok: true, text: language.luaTriggerRunAgainDone }
            },
        },
    })
}

function isEditMode(mode: string): boolean {
    return mode === 'editRequest' || mode === 'editDisplay' || mode === 'editInput' || mode === 'editOutput'
}

/**
 * What a skipped call of a stopped script returns: the same as a script without the handler. An edit mode returns the
 * defaulted input unchanged, every other mode returns no result, and nothing sets the stop flag.
 */
function backedOffResult(mode: string, data: string|OpenAIChat[], chat: Chat, origin: Origin|undefined, measureSink: EditDisplaySink|undefined) {
    const edit = isEditMode(mode)
    if (MEASURE && edit && measureSink) {
        measureSink.outcome = 'skip'
    }
    return {
        stopSending: false,
        chat: origin ? (createRunSubject(origin).resolve()?.chat ?? chat) : chat,
        res: edit ? data : undefined,
    }
}

function closeEngineState(state: ScriptingEngineState) {
    if (state.type === 'lua') {
        // Closes the engine, then frees its hook pointer, once. The run fields (`stopSending`, `chat`,
        // `subject`, `char`, `setVar`, `getVar`) are left as they are: the run still reads them.
        state.engine?.global.close()
        state.cap?.dispose()
        state.engine = undefined
        state.code = undefined
        state.editListeners = undefined
        state.cap = undefined
    }
    else {
        state.pyodide?.close()
    }
}

/**
 * The state of this code in this mode, called under the mode's mutex. A hit
 * moves it to the newest position and never trims. A miss inserts it and then
 * closes the oldest other states until the kind holds at most
 * `max(floor, liveScripts)`.
 */
function resolveEngineState(
    record: ScriptingModeRecord,
    type: 'lua'|'py',
    code: string,
    liveScripts: number | undefined
): ScriptingEngineState {
    let states = record.engines.get(type)
    if (!states) {
        states = new Map()
        record.engines.set(type, states)
    }
    const existing = states.get(code)
    if (existing) {
        states.delete(code)
        states.set(code, existing)
        return existing
    }
    const state: ScriptingEngineState = type === 'lua' ? { type: 'lua' } : { type: 'py' }
    states.set(code, state)
    const cap = Math.max(LUA_ENGINES_PER_MODE_FLOOR, liveScripts ?? 0)
    for (const [oldCode, oldState] of states) {
        if (states.size <= cap) {
            break
        }
        if (oldState === state) {
            continue
        }
        closeEngineState(oldState)
        states.delete(oldCode)
    }
    return state
}

// The helpers below run only in a measurement build; a call that throws is not counted and its exception passes through.
function luaChars<T>(charsOf: (result: T) => number, result: T): number {
    try {
        return charsOf(result)
    } catch {
        return 0
    }
}

function timedLuaSync<T>(entry: string, call: () => T, charsOf: (result: T) => number): T {
    const startT = performance.now()
    const result = call()
    noteLuaCall(entry, performance.now() - startT, luaChars(charsOf, result))
    return result
}

async function timedLuaCall<T>(call: () => Promise<T> | T, ...entries: string[]): Promise<T> {
    const startT = performance.now()
    const result = await call()
    const ms = performance.now() - startT
    for (const entry of entries) {
        noteLuaCall(entry, ms, 0)
    }
    return result
}

function luaMainTimed<A extends unknown[]>(entry: string, main: (...args: A) => string): (...args: A) => string {
    return (...args: A) => timedLuaSync(entry, () => main(...args), (result) => result.length)
}

// The rows of a chat selection: `[role, data, time, chatId | false, ...]` per message, or `false` when some message
// cannot reach Lua exactly as `json.decode` would build it.
type ChatRows = (string | number | false)[] | false

// A string that wasmoon cannot push byte-identically to what json.lua decodes: a NUL ends the C string early, and a
// lone surrogate is encoded as a different byte sequence than the JSON text decodes to.
const unpushableString = /\0|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

/**
 * Encodes messages as rows for the Lua readers. Returns `false` when any entry would not decode identically from the
 * JSON mains: a hole, a non-object, a non-string role, data or truthy chatId, an unpushable string, or a time that
 * is not a finite number (an integer must be a safe integer, because larger ones decode as floats in json.lua).
 * A falsy chatId is encoded as `false`, never nil, so the Lua array stays a sequence.
 */
export function chatRowsOf(messages: readonly unknown[]): ChatRows {
    const rows: (string | number | false)[] = []
    for(let i = 0; i < messages.length; i++){
        if(!(i in messages)){
            return false
        }
        const message = messages[i]
        if(typeof message !== 'object' || message === null){
            return false
        }
        const { role, data, time: rawTime, chatId } = message as { role?: unknown, data?: unknown, time?: unknown, chatId?: unknown }
        const time = rawTime ?? 0
        if(typeof role !== 'string' || typeof data !== 'string' || typeof time !== 'number'){
            return false
        }
        if(unpushableString.test(role) || unpushableString.test(data)){
            return false
        }
        if(Number.isInteger(time) ? Math.abs(time) > Number.MAX_SAFE_INTEGER : !Number.isFinite(time)){
            return false
        }
        if(chatId){
            if(typeof chatId !== 'string' || unpushableString.test(chatId)){
                return false
            }
            rows.push(role, data, time, chatId)
        }
        else{
            rows.push(role, data, time, false)
        }
    }
    return rows
}

// The chars of a rows call are the summed UTF-16 length of its strings; a `false` result moved none.
function luaRowsChars(rows: ChatRows): number {
    if(!rows){
        return 0
    }
    let chars = 0
    for(const value of rows){
        if(typeof value === 'string'){
            chars += value.length
        }
    }
    return chars
}

function luaRowsTimed<A extends unknown[]>(entry: string, rows: (...args: A) => ChatRows): (...args: A) => ChatRows {
    return (...args: A) => timedLuaSync(entry, () => rows(...args), luaRowsChars)
}

// One Lua reader. It takes the rows path only while `json`, `json.decode` and its own `...Main` global are the values
// captured at load and the rows call returns a table; otherwise it evaluates the JSON expression against the current
// globals. The measured text reports the whole function through the two measurement APIs declared in `runScripted`
// and is otherwise the same code.
function luaReader(name: string, params: string, rows: string, main: string, origMain: string, fromRows: string): string {
    return `    function ${name}(${params})
${MEASURE ? '        local startT = __risuMeasureNow()\n' : ''}        local r = json == origJson and json.decode == origDecode and ${main} == ${origMain} and ${rows}(${params})
        local result
        if r then
${fromRows}
        else
            result = json.decode(${main}(${params}))
        end
${MEASURE ? `        __risuMeasureNote('${name}', startT)\n` : ''}        return result
    end`
}

// The Lua readers of the chat. The block's locals end with it, so user code keeps its whole local budget, and the
// hidden rows globals are nil before user code runs. `build` repeats the operations of json.lua's `parse_object` on a
// fresh table (role, data, time, then chatId only when present), so the `pairs()` order of a row equals the decoded
// one for the same Lua hash seed. A value wasmoon cannot push identically never reaches `build`: the rows call
// returns `false` and the reader falls back to the JSON mains.
function luaChatReaders(): string {
    return `do
    local rowsAt, rowsRecent, rowsFull = __risuChatRowsAt, __risuChatRowsRecent, __risuChatRowsFull
    local origJson, origDecode = json, json.decode
    local origChatMain, origRecentMain, origFullMain = getChatMain, getRecentChatsMain, getFullChatMain
    __risuChatRowsAt, __risuChatRowsRecent, __risuChatRowsFull = nil, nil, nil

    local function build(r, s)
        local t = {}
        t.role = r[s]
        t.data = r[s + 1]
        t.time = r[s + 2]
        local chatId = r[s + 3]
        if chatId then
            t.chatId = chatId
        end
        return t
    end

    local function list(r)
        local res = {}
        local n = 1
        for s = 1, #r, 4 do
            res[n] = build(r, s)
            n = n + 1
        end
        return res
    end

${luaReader('getChat', 'id, index', 'rowsAt', 'getChatMain', 'origChatMain', `            if r[1] ~= nil then
                result = build(r, 1)
            end`)}

${luaReader('getFullChat', 'id', 'rowsFull', 'getFullChatMain', 'origFullMain', '            result = list(r)')}

${luaReader('getRecentChats', 'id, count', 'rowsRecent', 'getRecentChatsMain', 'origRecentMain', '            result = list(r)')}
end`
}

export function luaCodeWrapper(code:string){
    return `
json = require 'json'

${luaChatReaders()}

function setFullChat(id, value)
    setFullChatMain(id, json.encode(value))
end

function log(value)
    logMain(json.encode(value))
end

function getLoreBooks(id, search)
    return json.decode(getLoreBooksMain(id, search))
end


function loadLoreBooks(id)
    return json.decode(loadLoreBooksMain(id):await())
end

function LLM(id, prompt, useMultimodal, options)
    useMultimodal = useMultimodal or false
    options = options or {}
    return json.decode(LLMMain(id, json.encode(prompt), useMultimodal, json.encode(options)):await())
end

function axLLM(id, prompt, useMultimodal, options)
    useMultimodal = useMultimodal or false
    options = options or {}
    return json.decode(axLLMMain(id, json.encode(prompt), useMultimodal, json.encode(options)):await())
end

function getCharacterImage(id)
    return getCharacterImageMain(id):await()
end

function getPersonaImage(id)
    return getPersonaImageMain(id):await()
end

local editRequestFuncs = {}
local editDisplayFuncs = {}
local editInputFuncs = {}
local editOutputFuncs = {}

function listenEdit(type, func)
    if type == 'editRequest' then
        editRequestFuncs[#editRequestFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editDisplay' then
        editDisplayFuncs[#editDisplayFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editInput' then
        editInputFuncs[#editInputFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    if type == 'editOutput' then
        editOutputFuncs[#editOutputFuncs + 1] = func
        __registerEditListener(type)
        return
    end

    throw('Invalid type')
end

function getState(id, name)
    local escapedName = "__"..name
    return json.decode(getChatVar(id, escapedName))
end

function setState(id, name, value)
    local escapedName = "__"..name
    setChatVar(id, escapedName, json.encode(value))
end

function setStateChanged(id, name, value)
    local escapedName = "__"..name
    return setChatVarChanged(id, escapedName, json.encode(value))
end

function async(callback)
    return function(...)
        local co = coroutine.create(callback)
        local safe, result = coroutine.resume(co, ...)

        return Promise.create(function(resolve, reject)
            local checkresult
            local step = function()
                if coroutine.status(co) == "dead" then
                    local send = safe and resolve or reject
                    return send(result)
                end

                safe, result = coroutine.resume(co)
                checkresult()
            end

            checkresult = function()
                if safe and result == Promise.resolve(result) then
                    result:finally(step)
                else
                    step()
                end
            end

            checkresult()
        end)
    end
end

callListenMain = async(function(eventType, id, value, meta)
    local realValue = value
    local realMeta = json.decode(meta)

    if eventType == 'editDisplay' then
        local realValue = value
        for _, func in ipairs(editDisplayFuncs) do
            local output = func(id, realValue, realMeta)
            local outputType = type(output)
            if outputType == 'string' then
                realValue = output
            else
                print('Error: Lua editDisplay must return a string, received ' .. outputType)
            end
        end
        return realValue
    end

    realValue = json.decode(value)

    if eventType == 'editRequest' then
        for _, func in ipairs(editRequestFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    if eventType == 'editInput' then
        for _, func in ipairs(editInputFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    if eventType == 'editOutput' then
        for _, func in ipairs(editOutputFuncs) do
            realValue = func(id, realValue, realMeta)
        end
    end

    return json.encode(realValue)
end)

${code}
`
}

/**
 * `sendSubject` is the caller's own address into the database (a send's). It
 * chooses which triggers run: the module list is the one of the chat it
 * resolves, never the selection's. The Lua itself is not given it. Its origin
 * is the same ids without the group member, and its chat variables are read
 * through a subject built from that origin alone, so that in a chat whose id
 * has two holders the Lua sees an empty chat and writes nothing, and in a
 * group its variable defaults come from the group. The text the triggers
 * return is used either way. `origin` alone is handed to the Lua as it is.
 */
export async function runLuaEditTrigger<T extends string|OpenAIChat[]>(char:character|groupChat|simpleCharacterArgument, mode:string, content:T, meta?:object, origin?:Origin, sendSubject?:RunSubject, signal?:AbortSignal):Promise<T>{
    switch(mode){
        case 'editinput':
            mode = 'editInput'
            break
        case 'editoutput':
            mode = 'editOutput'
            break
        case 'editdisplay':
            mode = 'editDisplay'
            break
        case 'editprocess':
            return content
    }

    try {
        let data = content
        // Chosen here, before the module list is read -- an origin or a
        // subject makes the module selection follow it, never the selection,
        // for every trigger this call runs.
        const subject = sendSubject ?? (origin ? createRunSubject(origin) : undefined)

        const triggers = char.type === 'group' ? (getModuleTriggers(subject)) : (char.triggerscript.map((v): triggerscript => {
            return { ...v, lowLevelAccess: false }
        }).concat(getModuleTriggers(subject)))
        const liveScripts = countLuaScripts(triggers)
        const passStartT = MEASURE && mode === 'editDisplay' ? performance.now() : 0
        let passLuaCount = 0
        let passListenCount = 0
        const passRow = MEASURE ? ((meta as { index?: number } | undefined)?.index ?? -1) : -1

        let luaOrigin = origin
        let luaSubject: RunSubject | undefined
        for(let trigger of triggers){
            // An abandoned edit trigger queues no further Lua run.
            if(signal?.aborted){
                break
            }
            if(trigger?.effect?.[0]?.type === 'triggerlua'){
                if(sendSubject && !luaSubject){
                    luaOrigin = { chaId: sendSubject.origin.chaId, chatId: sendSubject.origin.chatId }
                    luaSubject = createRunSubject(luaOrigin)
                }
                const varSubject = luaSubject
                const measureSink: EditDisplaySink | undefined = MEASURE && mode === 'editDisplay' ? { listenMs: 0 } : undefined
                const callStartT = MEASURE ? performance.now() : 0
                const runResult = await runScripted(trigger.effect[0].code, {
                    char: char,
                    lowLevelAccess: false,
                    mode: mode,
                    data,
                    meta,
                    origin: luaOrigin,
                    liveScripts,
                    getVar: varSubject ? (key: string) => getChatVar(key, varSubject) : undefined,
                    signal,
                    measureSink,
                })
                data = runResult.res ?? data
                if (MEASURE && measureSink) {
                    passLuaCount++
                    if (measureSink.outcome === 'listen') {
                        passListenCount++
                    }
                    noteEditDisplayCall(passRow, callStartT, performance.now() - callStartT, measureSink)
                }
            }
        }
        if (MEASURE && mode === 'editDisplay') {
            noteEditDisplayPass(performance.now() - passStartT, triggers.length, passLuaCount, passListenCount)
        }

        return data
    } catch (error) {
        return content
    }
}

export async function runLuaButtonTrigger(char:character|groupChat|simpleCharacterArgument, data:string, origin?:Origin):Promise<any>{
    return await runLuaInteractionTrigger('button', char, data, undefined, origin)
}

export async function runLuaInteractionTrigger(type:'button'|'form', char:character|groupChat|simpleCharacterArgument, triggerKey:string, meta?:object, origin?:Origin):Promise<any>{
    const mode = type === 'button' ? 'onButtonClick' : 'onFormSubmit'

    let runResult
    try {
        const triggers = char.type === 'group' ? getModuleTriggers() : char.triggerscript.map<triggerscript>((v) => ({
            ...v,
            lowLevelAccess: char.type !== 'simple' ? char.lowLevelAccess ?? false : false
        })).concat(getModuleTriggers())
        const liveScripts = countLuaScripts(triggers)

        for(let trigger of triggers){
            if(trigger?.effect?.[0]?.type === 'triggerlua'){
                runResult = await runScripted(trigger.effect[0].code, {
                    char,
                    data: triggerKey,
                    lowLevelAccess: trigger.lowLevelAccess,
                    meta,
                    mode,
                    origin,
                    liveScripts,
                })
            }
        }
    } catch (error) {
        throw(error)
    }
    return runResult   
}

class PyodideContext{
    worker: Worker;
    apis: Record<string, (...args:any[]) => any> = {};
    inited: boolean = false;
    constructor(){
        this.worker = new Worker(new URL('./pyworker.ts', import.meta.url), {
            type: 'module'
        })
        this.worker.onmessage = (event:MessageEvent) => {
            if(event.data.type === 'call'){
                const { function: func, args, callId } = event.data;
                if(this.apis[func]){
                    this.apis[func](...args).then((result) => {
                        this.worker.postMessage({
                            type: 'functionResult',
                            callId: callId,
                            result: result
                        });
                    }).catch((error) => {
                        this.worker.postMessage({
                            type: 'error',
                            error: error.message,
                            id: callId
                        });
                    });
                } else {
                    this.worker.postMessage({
                        type: 'error',
                        error: `Function ${func} not found`,
                        id: callId
                    });
                }
            }
        }
    }
    declareAPI(name:string, func:(...args:any[]) => any){
        this.apis[name] = func;
    }
    async init(code:string){
        if(this.inited){
            return;
        }
        const id = v4();
        return new Promise<void>((resolve, reject) => {
            this.worker.onmessage = (event:MessageEvent) => {
                if(event.data.id !== id){
                    return
                }

                if(event.data.type === 'init'){
                    this.inited = true;
                    resolve();
                } else if(event.data.type === 'error'){
                    reject(new Error(event.data.error));
                }
            };
            this.worker.postMessage({
                type: 'init',
                code: code,
                id: id,
                moduleFunctions: Object.keys(this.apis)
            });
        });
    }
    async python(call:string){
        const id = v4();
        return new Promise<any>((resolve, reject) => {
            this.worker.onmessage = (event:MessageEvent) => {
                if(event.data.id !== id){
                    return
                }

                if(event.data.type === 'python'){
                    resolve(event.data.call);
                } else if(event.data.type === 'error'){
                    reject(new Error(event.data.error));
                }
            };
            this.worker.postMessage({
                type: 'python',
                call: call,
                id: id
            });
        });
    }
    close(){
        this.worker.terminate();
    }
}
