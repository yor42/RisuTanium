import { withOwnReasoning } from '../../model/ownServerReasoning'
import { noticeToolsLeftOut } from '../leftOutNotices'
import { Ollama } from 'ollama/dist/browser.mjs';
import { language } from "../../../lang";
import { fillLang } from "../../../lang/fill";
import { fetchNative, globalFetch } from "../../globalApi.svelte";
import { getModelInfo, LLMFlags, LLMFormat, type LLMModel } from "../../model/modellist";
import { risuChatParser, risuEscape, risuUnescape } from "../../parser/parser.svelte";
import { pluginProcess, pluginV2 } from "../../plugins/plugins.svelte";
import { PluginsReloadedError, awaitPluginHook, blockSendForReload, endSendForReload, endedHookCount, sendBlockedByReload, sendEndedByReload, watchPluginReload } from "../../plugins/pluginReload";
import { getCurrentCharacter, getCurrentChat, getDatabase, type character } from "../../storage/database.svelte";
import { tokenizeNum } from "../../tokenizer";
import { sleep } from "../../util";
import type { OpenAIChat } from "../index.svelte";
import { decodeToolCall, getTools } from "../mcp/mcp";
import type { MCPTool } from "../mcp/mcplib";
import { NovelAIBadWordIds, stringlizeNAIChat } from "../models/nai";
import { OobaParams } from "../prompt";
import { getPlainStopStrings, getRequestCharName, getStopStrings, stringlizeAINChat, unstringlizeAIN, unstringlizeChat } from "../stringlize";
import { applyChatTemplate } from "../templates/chatTemplate";
import { runTransformers } from "../transformers";
import { runTrigger } from "../triggers";
import { createRunSubject, type RunSubject } from "../chatOrigin";
import { moduleLoadFailedText, unloadedModulesOf } from "../moduleRefList";
import { requestClaude } from './anthropic';
import { claudeMidSystemOn, midSystemPlacement } from './claudeMidSystem';
import { readToolRounds } from '../utility/toolRounds';
import { newToolLoop, rootOf, stoppedResult, type KeptRounds, type ToolLoopState } from './toolLoop';
import { requestGoogleCloudVertex } from './google';
import { wholeCharacterStream } from './wholeCharacterStream';
import { requestOpenAI, requestOpenAILegacyInstruct, requestOpenAIResponseAPI } from "./openAI/requests";
import { applyAdditionalParameters, applyParameters, getAdditionalParameters, type LLMParameter, type ModelModeExtended } from './shared';
import { buildOllamaOptions } from './providerOptions';
import { isOpenRouterInstruct, TEXT_ONLY_FORMATS } from '../utility/pureToolsGate';
import { auxSlotModel } from './auxModelSlot';
import { ConnectionPinError, leaseArgKey, limitedField, readKeyField, resolveRequestKey, sendArgKey, sendKeyLine, slotHasKey, type KeyFieldId } from './secretKey';
import { requestTargetIdentity } from './requestTarget';
import { connectionKey } from 'src/ts/connections/keyAccess';
import { pinnedEntry, type ConnectionPin, type PinRefusalReason } from '../utility/presetConnection';
import type { ThinkingOverrides } from '../utility/taskPreset';
import { afterLimit, clearLease, newKeyRotation, pickLine, splitKeys, type KeyRotation } from './keyRing';
import { inPageKey, SecretRefError } from '../../secretRef';
import { VaultKeyUnavailableError } from 'src/ts/connections/keyVaultStore.svelte';
import { beginUsageCapture, settleUsage, settleUsageFailure, usageModelKey, type UsageSinkEntry } from '../../usage/usageCapture';
import type { TokenUsage, UsageMeterState, UsagePurpose } from '../../usage/usageTypes';
import type { NativeReplyGrant } from '../../nativeReply/grant';
import { raceAbort, type RaceOutcome } from '../abortRace';

export type ToolCall = {
    name: string;
    arguments: string;
}

interface requestDataArgument{
    formated: OpenAIChat[]
    bias: {[key:number]:number}
    biasString?: [string,number][]
    currentChar?: character
    temperature?: number
    maxTokens?:number
    PresensePenalty?: number
    frequencyPenalty?: number,
    useStreaming?:boolean
    forceStreaming?:boolean
    isGroupChat?:boolean
    useEmotion?:boolean
    continue?:boolean
    chatId?:string
    noMultiGen?:boolean
    schema?:string
    extractJson?:string
    imageResponse?:boolean
    previewBody?:boolean
    staticModel?: string
    escape?:boolean
    // `mcpURL` names the client that listed the tool; a caller's own list may leave it out.
    tools?: (MCPTool & { mcpURL?: string })[]
    rememberToolUsage?: boolean
    blockPlugins?:boolean
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    subject?: RunSubject
    // Set only by the main chat send. Never handed to a plugin: the plugin provider builds its own argument.
    mainSend?: boolean
    // With no `tools` of its own, only the main chat send and a caller that sets this are offered the chat's switched-on tools.
    chatTools?: boolean
    // Set by a caller, other than the main chat send, that shows the reply in a chat and reads a stream. Claude Batching
    // may then send it as a batch, and an unstreamed Claude reply keeps the text written before a tool.
    shownReply?: boolean
    // Set only by a scheduled run with tools, whose reply lands in a conversation: an unstreamed Claude reply keeps the
    // text written before a tool. Unlike `shownReply` it asks for no batch.
    keepToolText?: boolean
    // Set only by a Utility run. Replaces the configured temperature for the allowlisted providers' bodies.
    temperatureOverride?: number
    // Set only by a Utility run. Keeps the global JSON schema out of the request body.
    noJsonSchema?: boolean
    // Set only by a Utility or Hybrid request, scheduled ones included: the reply is not cut at names and the main chat's web
    // search switch does not apply. Never handed to a plugin: the plugin provider builds its own argument.
    plainReply?: boolean
    // Set only by a Utility or Hybrid run, whose caller shows the reply while it streams and settles it itself: the
    // OpenAI-compatible, Claude and Gemini tool loops keep the text already shown unchanged and mark their tool rounds,
    // Claude retries an overload without its notice, taking the unfinished part away, refused answers of OpenAI's own host,
    // of an OpenAI-compatible request that offers tools on any host, and of Gemini are read for their message, a Gemini
    // reply without any text fails, and a reply with tool rounds whose server reports no usage is estimated one request at
    // a time. Never handed to a plugin: the plugin provider builds its own argument.
    liveRunStream?: boolean
    // One per user turn: shared by every tool round, retry, fallback and nested internal:aiaccess call of the turn.
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    toolLoop?: ToolLoopState
    // One per attempt of one fallback model: which key lines were found limited. Rotates a multi-line key field.
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    keyRotation?: KeyRotation
    // The usage statistics label of this call; a Utility run or a plugin call sets it, otherwise the mode decides.
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    usagePurpose?: UsagePurpose
    // Set only by the request code, one per call: what a Stop keeps of a reply that arrives whole. Never handed to a
    // plugin: the plugin provider builds its own argument.
    keptRounds?: KeptRounds
    // Set only by the main chat send: the input token count it already computed, so no second count is made.
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    usageInputEstimate?: number
    // Set by `requestChatDataMain` on every attempt: the provider call sites report each response's usage to it.
    // Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    usageMeter?: UsageMeterState
    // Set only by a Utility run: receives each settled attempt's reported or estimated usage once, after the ledger write.
    // A sink that throws changes nothing. Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    usageSink?: (entry: UsageSinkEntry) => void
    // Set only by a Utility run: called with the running sum of the attempt's reported usage after each report, and, with
    // `estimated` set, with a rough sum of its requests when a live tool round ends and none was reported, so a tool round
    // can see the spend before the attempt settles. Never cloned and never handed to a plugin.
    usageProgress?: (soFar: TokenUsage, estimated?: boolean) => void
    // Set only by the main chat send. Offered to the first attempt of the first fallback model alone, and bound only by an
    // eligible request. Never cloned and never handed to a plugin: the plugin provider builds its own argument.
    nativeReplyGrant?: NativeReplyGrant
    // Set only by a Utility run, from its preset copy. The pin of the preset's connection: the entry gate resolves it on every
    // attempt and sends to that connection's URL with its key, or refuses; absent means the global setting. Never cloned and
    // never handed to a plugin: the plugin provider builds its own argument.
    connectionPin?: ConnectionPin
    // Set only by a Utility run. Replace the configured sampler and thinking values for the parameters they name.
    parameterOverrides?: Partial<Record<LLMParameter, number>>
    thinkingOverrides?: ThinkingOverrides
    // Set by the entry gate of a pinned request: its token counts never go to a global tokenizer account.
    usageLocalOnly?: boolean
    // Set by the entry gate of a pinned `reverse_proxy` request: the request model its ledger label carries.
    usageRequestModel?: string
}

export interface RequestDataArgumentExtended extends requestDataArgument{
    aiModel?:string
    // The ledger key of the resolved model, set once it is resolved: an owned stream stores it in its blob, and it is the key the live usage is recorded under.
    replyUsageModelKey?:string
    multiGen?:boolean
    abortSignal?:AbortSignal
    modelInfo?:LLMModel
    customURL?:string
    mode?:ModelModeExtended
    key?:string
    // The field `key` was leased from, and the field the request put on the wire: only the sent one rotates.
    keyField?:KeyFieldId
    sentKeyField?:KeyFieldId
    additionalOutput?:string
    saveSignatures?:boolean
    // Whether this attempt sends placed system messages. Set once per attempt, before the prompt is reformatted, and read by requestClaude.
    claudeMidSystem?:boolean
    // Whether this attempt is sent as a Claude batch. Set once per attempt, from the caller's own wish for a stream.
    claudeBatched?:boolean
}

export type requestDataResponse = {
    type: 'success'|'fail'
    result: string
    noRetry?: boolean,
    // Set by the pin gate when it refused the request before any send: why the preset's connection pin was refused.
    pinRefusal?: PinRefusalReason
    failByServerError?: boolean
    // Why the provider ended the generation (OpenAI-compatible non-streamed replies); the sender stores it on the reply.
    finishReason?: string
    // The turn is over (its tool budget is spent, or it was stopped): no retry and no fallback model follows.
    endsTurn?: boolean
    // The provider answered 429 or 402 before streaming: the leased line of the field the request sent is limited, not the request.
    keyLimited?: KeyFieldId
    model?: string
    // On a failure: the text and remembered tool calls of the rounds finished before it. A chat stores it, any other
    // caller ignores it. A follow-up that stays refused always sets it, also when it is empty (the Responses tool loop
    // reads its presence); a failure before any tool round never has it. A reply stopped after a tool round was charged
    // carries what it had written, unless that is blank.
    keptText?: string
}|{
    type: "streaming",
    result: ReadableStream<StreamResponseChunk>,
    model?: string
}|{
    type: "multiline",
    result: ['user'|'char',string][],
    model?: string
}

export interface StreamResponseChunk{[key:string]:string}

type OllamaThinkMode = boolean | 'low' | 'medium' | 'high'

function getOllamaThinkMode(mode: string): OllamaThinkMode | undefined {
    switch (mode) {
        case 'off':
            return false
        case 'on':
            return true
        case 'low':
        case 'medium':
        case 'high':
            return mode
        default:
            return undefined
    }
}

function formatThinkingOutput(thinking: string, content: string): string {
    return thinking ? `<Thoughts>\n${thinking}\n</Thoughts>\n\n${content}` : content
}

function normalizeFetchHeaders(headers?: HeadersInit): { [key: string]: string } {
    if (!headers) {
        return {}
    }
    if (headers instanceof Headers) {
        return Object.fromEntries(headers.entries())
    }
    if (Array.isArray(headers)) {
        return Object.fromEntries(headers)
    }
    return headers as { [key: string]: string }
}

/**
 * The Ollama client's fetch for the cloud host, built per request. The run's signal is the one `fetchNative` checks for
 * interceptor suppression, so it replaces the SDK's own signal whenever the run carries one.
 */
function ollamaCloudFetchFor(runSignal: AbortSignal | null | undefined): typeof fetch {
    return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
        const url = input instanceof Request ? input.url : input.toString()
        const method = (init.method ?? (input instanceof Request ? input.method : 'GET')) as 'POST' | 'GET' | 'PUT' | 'DELETE'
        const headers = normalizeFetchHeaders(init.headers ?? (input instanceof Request ? input.headers : undefined))
        const body = init.body ?? (input instanceof Request ? await input.arrayBuffer() : undefined)

        const response = await fetchNative(url, {
            body: body as string | Uint8Array | ArrayBuffer | undefined,
            headers,
            method,
            signal: (runSignal ?? init.signal) as AbortSignal,
            interceptor: 'ollama_sdk',
        })

        return normalizeOllamaStreamResponse(response)
    }
}

/**
 * The Ollama client's fetch for the local server. The run's signal replaces the SDK's own, so Stop ends the request. The
 * server's NDJSON is read by the SDK chunk by chunk; whole characters keep a split multibyte character intact.
 */
function ollamaLocalFetchFor(runSignal: AbortSignal | null | undefined): typeof fetch {
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        return wholeCharacterStream(await globalThis.fetch(input, runSignal ? { ...init, signal: runSignal } : init))
    }
}

function normalizeOllamaStreamResponse(response: Response): Response {
    if (!response.body) {
        return response
    }

    const decoder = new TextDecoder()
    const encoder = new TextEncoder()
    let depth = 0
    let inString = false
    let escaped = false

    const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            let out = ''
            const text = decoder.decode(chunk, { stream: true })

            for (const char of text) {
                out += char

                if (escaped) {
                    escaped = false
                    continue
                }
                if (char === '\\' && inString) {
                    escaped = true
                    continue
                }
                if (char === '"') {
                    inString = !inString
                    continue
                }
                if (inString) {
                    continue
                }
                if (char === '{') {
                    depth++
                    continue
                }
                if (char === '}') {
                    depth = Math.max(0, depth - 1)
                    if (depth === 0) {
                        out += '\n'
                    }
                }
            }

            if (out) {
                controller.enqueue(encoder.encode(out))
            }
        }
    }))

    return new Response(stream, {
        headers: response.headers,
        status: response.status,
        statusText: response.statusText,
    })
}

/** A send a plugin reload ended: the turn is over, so it is neither retried nor sent to another model. */
function reloadEndedResult():requestDataResponse {
    return {
        type: 'fail',
        result: language.pluginsPage.reloadEndedSend,
        endsTurn: true
    }
}

/** Only the shape `encodeToolCall` writes: an id, U+F100 and a name on one line. Other tool call tags are literal text. */
const storedToolCall = /<tool_call>([^<\n]*\uf100[^<\n]*)<\/tool_call>/g

/**
 * What a stored call did, as plain text: never empty, and holding nothing a provider reads as a marker. Null when
 * `declared` holds the tool's name, taken from the record, or from the marker when the record cannot be read.
 */
async function toolCallAsText(marker:string, declared:ReadonlySet<string>):Promise<string|null> {
    let name = marker.split('\uf100')[1] || 'unknown'
    let detail = ''
    try{
        const stored = await decodeToolCall(marker)
        if(stored){
            name = stored.call.name
            const given = typeof stored.call.arg === 'string' ? stored.call.arg : JSON.stringify(stored.call.arg)
            const result = stored.response.map((part) => part.type === 'text' ? part.text : `[${part.type} result]`).join('\n')
            detail = `\nArguments: ${given}\nResult: ${result}`
        }
    }
    catch(e){
        console.error(e)
    }
    if(declared.has(name)){
        return null
    }
    return `[Tool call: ${name}${detail}]`.replaceAll('<tool_call>', '<tool-call>')
}

/**
 * A copy of the messages with each stored call of a tool that is not in `declared` written out as text, since a provider
 * refuses or drops a tool block of an undeclared tool. The markers of declared tools stay byte for byte, a message with
 * nothing to write out is returned as the same object, and the messages passed in are not changed.
 */
async function undeclaredToolCallsAsText(messages:OpenAIChat[], declared:ReadonlySet<string>):Promise<OpenAIChat[]> {
    return Promise.all(messages.map(async (message) => {
        const found = [...(message.content?.matchAll(storedToolCall) ?? [])]
        const texts = await Promise.all(found.map((match) => toolCallAsText(match[1], declared)))
        if(texts.every((text) => text === null)){
            return message
        }
        let next = 0
        return { ...message, content: message.content.replace(storedToolCall, (marker) => texts[next++] ?? marker) }
    }))
}

/** The formats whose request builders put the request's tools in the body. AWSBedrockClaude is decided apart. */
const formatsSendingTools: ReadonlySet<LLMFormat> = new Set([
    LLMFormat.OpenAICompatible, LLMFormat.NanoGPT, LLMFormat.NanoGPTResponses, LLMFormat.NanoGPTMessages,
    LLMFormat.Anthropic, LLMFormat.AnthropicLegacy, LLMFormat.OpenAIResponseAPI, LLMFormat.GoogleCloud,
    LLMFormat.VertexAIGemini,
])
/** The formats `requestOllama` hands a cloud request to; any other is sent in Ollama's own, without tools. */
const ollamaCloudFormatsSendingTools: ReadonlySet<LLMFormat> = new Set([
    LLMFormat.OpenAICompatible, LLMFormat.OpenAIResponseAPI, LLMFormat.Anthropic,
])

/** The names of the tools the outgoing request declares, when it goes out in `format`. */
function declaredToolNames(aiModel:string, format:LLMFormat, tools:requestDataArgument['tools']):ReadonlySet<string> {
    let sends:boolean
    if(aiModel === 'ollama-cloud'){
        sends = ollamaCloudFormatsSendingTools.has(format)
    }
    else if(format === LLMFormat.AWSBedrockClaude){
        // requestClaude signs and returns its Bedrock body before it adds tools; the reverse proxy skips that branch.
        sends = aiModel === 'reverse_proxy'
    }
    else{
        sends = formatsSendingTools.has(format)
    }
    return new Set(sends ? (tools ?? []).map((tool) => tool.name) : [])
}

export async function requestChatData(arg:requestDataArgument, model:ModelModeExtended, abortSignal:AbortSignal=null):Promise<requestDataResponse> {
    // Exit net of the main send: a referenced module whose body never loaded must not be left out of the prompt
    // silently. It reads the same deduplicated list the producers read, so a resident first holder never trips it.
    if(arg.mainSend){
        const unloaded = unloadedModulesOf(arg.subject)
        if(unloaded.length > 0){
            return {
                type: 'fail',
                result: moduleLoadFailedText(unloaded.map((module) => module.name))
            }
        }
    }
    const db = getDatabase()
    const fallBackModels:string[] = safeStructuredClone(db?.fallbackModels?.[model] ?? [])
    if(arg.toolLoop === undefined){
        arg.toolLoop = newToolLoop(abortSignal)
        // A chat reply spends the user's own number of tool rounds; every other request keeps the fixed default.
        if(arg.mainSend){
            arg.toolLoop.maxRounds = readToolRounds(db)
        }
    }
    // A turn may already have spent rounds (a nested call starts with the outer turn's), so only a change counts.
    const loopRoot = rootOf(arg.toolLoop)
    const roundsBefore = loopRoot.rounds
    let tools = arg.tools
    if(!tools && !(arg.mainSend || arg.chatTools)){
        tools = []
    }
    if(!tools){
        let listed:RaceOutcome<Awaited<ReturnType<typeof getTools>>>
        try{
            listed = await raceAbort(abortSignal, () => getTools(arg.subject), { label: 'The MCP tool list' })
        }
        catch(e){
            if(e instanceof PluginsReloadedError){
                endSendForReload(abortSignal)
                return reloadEndedResult()
            }
            throw e
        }
        if(!listed.settled){
            return {
                type: 'fail',
                result: 'Aborted'
            }
        }
        tools = listed.value
    }
    // What the running attempt's reply would keep at a Stop; `requestChatDataMain` empties it for each attempt.
    const keptRounds: KeptRounds = { text: '', closed: '' }
    // The result of a Stop that came after an attempt began: its kept text, if it has any.
    const stoppedAttempt = (model: string | undefined): requestDataResponse => {
        const stopped = stoppedResult(keptRounds)
        if(stopped?.type !== 'fail' || stopped.keptText === undefined){
            return { type: 'fail', result: 'Aborted' }
        }
        if(arg.escape){
            stopped.keptText = risuEscape(stopped.keptText)
        }
        return model ? { ...stopped, model } : stopped
    }
    // The selected model is attempt 0 (the blank name); the list follows it.
    fallBackModels.unshift('')
    let da:requestDataResponse

    if(arg.escape){
        arg.useStreaming = false
        console.warn('Escape is enabled, disabling streaming')
    }

    const originalFormated = safeStructuredClone(arg.formated).map(m => {
        m.content = risuUnescape(m.content)
        return m
    })

    // The reply grant belongs to the first attempt of the first model: a retry, a rotation to the next key line and a
    // fallback model are later requests and never own the reply's record.
    let grantOffered = false

    // Set by a reload during an after-request replacer. It also holds for a call without a signal.
    let reloadedAfterReply = false

    for(let fallbackIndex=0;fallbackIndex<fallBackModels.length;fallbackIndex++){
        let trys = 0
        // Each fallback model gets its own pass over the key lines.
        const keyRotation = newKeyRotation()
        arg.formated = safeStructuredClone(originalFormated)

        if(fallbackIndex !== 0 && !fallBackModels[fallbackIndex]){
            continue
        }

        while(true){
            
            if(abortSignal?.aborted){
                return {
                    type: 'fail',
                    result: 'Aborted'
                }
            }
            // A send's requests without a signal are known by the origin object of their subject.
            if(reloadedAfterReply || sendBlockedByReload(abortSignal, arg.subject?.origin)){
                return reloadEndedResult()
            }
    
            if(pluginV2.replacerbeforeRequest.size > 0){
                try{
                    for(const replacer of pluginV2.replacerbeforeRequest){
                        const replaced = await raceAbort(abortSignal, () => awaitPluginHook(abortSignal, () => replacer(arg.formated, model)), { label: 'A before-request replacer' })
                        if(!replaced.settled){
                            return {
                                type: 'fail',
                                result: 'Aborted'
                            }
                        }
                        arg.formated = replaced.value
                    }
                }
                catch(e){
                    if(e instanceof PluginsReloadedError){
                        return reloadEndedResult()
                    }
                    throw e
                }
            }
            
            try{
                const perf = performance.now()
                let d:Awaited<ReturnType<typeof runTrigger>> = null
                if(arg.subject){
                    // The owner is resolved and the run started in one synchronous
                    // stretch. A gone or duplicated origin, and a group, run nothing.
                    const target = createRunSubject({
                        chaId: arg.subject.origin.chaId,
                        chatId: arg.subject.origin.chatId,
                    })
                    const ctx = target.resolve()
                    const owner = ctx?.owner
                    if(ctx && owner && owner.type !== 'group'){
                        const triggerRaced = await raceAbort(abortSignal, () => runTrigger(owner, 'request', {
                            chat: ctx.chat,
                            displayMode: true,
                            displayData: JSON.stringify(arg.formated),
                            origin: target.origin,
                            signal: abortSignal ?? undefined,
                        }), { label: 'The request trigger' })
                        if(!triggerRaced.settled){
                            return {
                                type: 'fail',
                                result: 'Aborted'
                            }
                        }
                        d = triggerRaced.value
                    }
                }
                else{
                    const currentChar = getCurrentCharacter()
                    if(currentChar?.type !== 'group'){
                        const triggerRaced = await raceAbort(abortSignal, () => runTrigger(currentChar, 'request', {
                            chat: getCurrentChat(),
                            displayMode: true,
                            displayData: JSON.stringify(arg.formated),
                            signal: abortSignal ?? undefined,
                        }), { label: 'The request trigger' })
                        if(!triggerRaced.settled){
                            return {
                                type: 'fail',
                                result: 'Aborted'
                            }
                        }
                        d = triggerRaced.value
                    }
                }

                if(d){
                    const got = JSON.parse(d.displayData)
                    if(!got || !Array.isArray(got)){
                        throw new Error('Invalid return')
                    }
                    arg.formated = got
                    console.log('Trigger time', performance.now() - perf)
                }
            }
            catch(e){
                console.error(e)
            }

            // A trigger that settled after the Stop leaves no request to send.
            if(abortSignal?.aborted){
                return {
                    type: 'fail',
                    result: 'Aborted'
                }
            }
            // The request trigger can wait through a reload, and not every provider asks again before it sends.
            if(sendBlockedByReload(abortSignal, arg.subject?.origin)){
                return reloadEndedResult()
            }


            const endedBefore = endedHookCount()
            // Without a signal the send cannot be remembered, so any hook a reload ended during the attempt counts.
            const endedByReload = () => abortSignal ? sendEndedByReload(abortSignal) : endedHookCount() !== endedBefore

            try{
                clearLease(keyRotation)
                const offeredGrant = !grantOffered && tools.length === 0 ? arg.nativeReplyGrant : undefined
                grantOffered = true
                da = await requestChatDataMain({
                    ...arg,
                    staticModel: fallBackModels[fallbackIndex],
                    tools: tools,
                    keyRotation,
                    nativeReplyGrant: offeredGrant,
                    keptRounds,
                }, model, abortSignal)
            }
            catch(e){
                // A throw caused by the caller's own Stop reports the same
                // silent result as a Stop noticed after the await.
                if(abortSignal?.aborted){
                    return stoppedAttempt(fallBackModels[fallbackIndex])
                }
                if(e instanceof PluginsReloadedError || endedByReload()){
                    return reloadEndedResult()
                }
                throw e
            }

            if(abortSignal?.aborted){
                return stoppedAttempt(fallBackModels[fallbackIndex] || da.model)
            }

            // A tool of this call ran: another request would run it again, so this attempt's answer is final.
            const toolRan = loopRoot.rounds !== roundsBefore

            if(da.type === 'fail' && da.keptText !== undefined && arg.escape){
                da.keptText = risuEscape(da.keptText)
            }

            if(da.type === 'fail' && da.endsTurn){
                return da
            }

            // A provider may turn the ended step into a failure, or into a success that holds only what came before it.
            // A stream reports its own error when it is read.
            if(da.type !== 'streaming' && (da.type === 'fail' ? endedByReload() : sendEndedByReload(abortSignal))){
                return reloadEndedResult()
            }

            if(!toolRan && da.type === 'fail' && da.keyLimited){
                const freshValue = await readKeyField(db, da.keyLimited)
                const lineCount = splitKeys(freshValue).length
                const next = afterLimit(keyRotation, da.keyLimited, freshValue)
                if(next === 'next'){
                    // The limited line is marked tried: the same request goes out again at once on the next line.
                    continue
                }
                if(next === 'exhausted'){
                    if(fallbackIndex === fallBackModels.length-1){
                        return {
                            ...da,
                            result: language.errors.allKeysLimited(lineCount) + '\n' + (typeof da.result === 'string' ? da.result : (JSON.stringify(da.result) ?? String(da.result)))
                        }
                    }
                    break
                }
            }

            if(da.type === 'success' && arg.escape){
                da.result = risuEscape(da.result)
            }
    
            if(da.type === 'success' && pluginV2.replacerafterRequest.size > 0){
                const reloaded = watchPluginReload()
                try{
                    for(const replacer of pluginV2.replacerafterRequest){
                        const current = da.result
                        const replaced = await raceAbort(abortSignal, () => replacer(current, model), { label: 'An after-request replacer' })
                        if(!replaced.settled){
                            // Never the half-replaced success.
                            return stoppedAttempt(fallBackModels[fallbackIndex] || da.model)
                        }
                        da.result = replaced.value
                    }
                }
                finally{
                    // The reply passes through, but nothing more of this send goes out: no retry and no fallback.
                    if(reloaded()){
                        reloadedAfterReply = true
                        blockSendForReload(abortSignal)
                    }
                }
            }
    
            if(!toolRan && da.type === 'success' && db.banCharacterset?.length > 0){
                let failed = false
                for(const set of db.banCharacterset){
                    console.log(set)
                    const checkRegex = new RegExp(`\\p{Script=${set}}`, 'gu')
    
                    if(checkRegex.test(da.result)){
                        trys += 1
                        failed = true
                        break
                    }
                }
    
                if(failed){
                    continue
                }
            }
    
            if(!toolRan && da.type === 'success' && fallbackIndex !== fallBackModels.length-1 && db.fallbackWhenBlankResponse){
                if(da.result.trim() === ''){
                    break
                }
            }
    
            if(toolRan || da.type !== 'fail' || (da.noRetry && fallbackIndex === fallBackModels.length-1)){
                const usedModel = fallBackModels[fallbackIndex] || da.model
                return usedModel ? {
                    ...da,
                    model: usedModel
                } : da
            }

            if(da.noRetry){
                // The provider asked not to be retried: the next model, if any, is next.
                break
            }
    
            if(da.failByServerError){
                await sleep(1000)
                if(db.antiServerOverloads){
                    trys -= 0.5 // reduce trys by 0.5, so that it will retry twice as much
                }
            }
            
            trys += 1
            if(trys > db.requestRetrys){
                if(fallbackIndex === fallBackModels.length-1){
                    return da
                }
                break
            }
        }   
    }


    return da ?? {
        type: 'fail',
        result: "All models failed"
    }
}

export function reformater(formated:OpenAIChat[],modelInfo:LLMModel|LLMFlags[],midSystem:boolean = false){

    const flags = Array.isArray(modelInfo) ? modelInfo : modelInfo.flags
    
    const db = getDatabase()
    let systemPrompt:OpenAIChat|null = null

    if(!flags.includes(LLMFlags.hasFullSystemPrompt)){
        if(flags.includes(LLMFlags.hasFirstSystemPrompt)){
            // A list of only system messages leaves nothing after them: the loop ends on an empty list.
            while(formated.length > 0 && formated[0].role === 'system'){
                if(systemPrompt){
                    systemPrompt.content += '\n\n' + formated[0].content
                }
                else{
                    systemPrompt = formated[0]
                }
                formated = formated.slice(1)
            }
        }

        // A group the gate accepts stays a system message; requestClaude sends it as one.
        const keep = midSystem ? midSystemPlacement(formated) : null

        for(let i=0;i<formated.length;i++){
            if(formated[i].role === 'system' && !keep?.[i]){
                formated[i].content = db.systemContentReplacement ? db.systemContentReplacement.replace('{{slot}}', formated[i].content) : `system: ${formated[i].content}`
                formated[i].role = db.systemRoleReplacement || 'user'
            }
        }
    }
    
    if(flags.includes(LLMFlags.requiresAlternateRole)){
        let newFormated:OpenAIChat[] = []
        for(let i=0;i<formated.length;i++){
            const m = formated[i]
            if(newFormated.length === 0){
                newFormated.push(m)
                continue
            }

            if(newFormated[newFormated.length-1].role === m.role){
            
                newFormated[newFormated.length-1].content += '\n' + m.content

                if(m.multimodals){
                    if(!newFormated[newFormated.length-1].multimodals){
                        newFormated[newFormated.length-1].multimodals = []
                    }
                    newFormated[newFormated.length-1].multimodals.push(...m.multimodals)
                }

                if(m.thoughts){
                    if(!newFormated[newFormated.length-1].thoughts){
                        newFormated[newFormated.length-1].thoughts = []
                    }
                    newFormated[newFormated.length-1].thoughts.push(...m.thoughts)
                }

                if(m.cachePoint){
                    if(!newFormated[newFormated.length-1].cachePoint){
                        newFormated[newFormated.length-1].cachePoint = true
                    }
                }

                continue
            }
            else{
                newFormated.push(m)
            }
        }
        formated = newFormated
    }

    if(flags.includes(LLMFlags.mustStartWithUserInput)){
        if(formated.length === 0 || formated[0].role !== 'user'){
            formated.unshift({
                role: 'user',
                content: ' '
            })
        }
    }

    if(systemPrompt){
        formated.unshift(systemPrompt)
    }

    return formated
}

/**
 * Whether a request of this format may keep the send's native-reply grant. The OpenAI-compatible chat request owns a
 * reply streamed or not; the other formats own only a streamed one, because a non-stream reply of theirs has no
 * recorded reader (MC-3556). Every variant that reaches a shared request function under its own format (Anthropic
 * legacy, Bedrock, NanoGPT, Mistral, Ollama) is refused, so a record is never replayed with another format's reader.
 */
export function formatOwnsReply(format:LLMFormat, streaming:boolean):boolean {
    if(format === LLMFormat.OpenAICompatible){
        return true
    }
    return streaming && (format === LLMFormat.OpenAIResponseAPI || format === LLMFormat.Anthropic
        || format === LLMFormat.GoogleCloud || format === LLMFormat.VertexAIGemini)
}


/**
 * A credential that is a `${NAME}` reference and cannot be read ends this model's attempt: no
 * retry on the same model (the variable will not appear by itself), and the next fallback
 * model, which may use another credential, is still tried. A wrapped key that is temporarily unreadable
 * ends the attempt the same way, with its own message, so it never surfaces as a provider auth error or a throw.
 */
export async function requestChatDataMain(arg:requestDataArgument, model:ModelModeExtended, abortSignal:AbortSignal=null):Promise<requestDataResponse> {
    // Each call is one attempt with its own meter, whatever meter a reused argument object still carries.
    beginUsageCapture(arg)
    const kept = arg.keptRounds ??= { text: '', closed: '' }
    kept.text = ''
    kept.closed = ''
    let result:requestDataResponse
    try{
        result = await requestChatDataByFormat(arg, model, abortSignal)
    }
    catch(error){
        settleUsageFailure(arg, model)
        // A transport that throws for the Stop must not lose what the reply had written.
        const stopped = abortSignal?.aborted ? stoppedResult(kept) : null
        if(stopped){
            return stopped
        }
        if(error instanceof ConnectionPinError){
            return {
                type: 'fail',
                result: language.utility.pinRefusedAtSend,
                noRetry: true,
                pinRefusal: 'mismatch'
            }
        }
        if(error instanceof SecretRefError || error instanceof VaultKeyUnavailableError){
            return {
                type: 'fail',
                result: error.message,
                noRetry: true
            }
        }
        throw error
    }
    const settled = settleUsage(arg, model, result)
    // The usage ledger has seen the provider's own result before a Stop replaces it.
    if(settled.type === 'streaming' || !abortSignal?.aborted){
        return settled
    }
    const stopped = stoppedResult(kept)
    if(!stopped){
        return settled
    }
    return settled.model ? { ...stopped, model: settled.model } : stopped
}

/**
 * The entry gate of a pinned request. It resolves the pin against the live database on every attempt and either refuses
 * (`noRetry`, before any send) or sets exactly the resolved connection on the argument: its URL, its key (never a leased
 * global line, so no key field) and the request model and format. The unpinned `reverse_proxy` and `xcustom` blocks never
 * run for this argument. Token counts of the request stay local and its ledger label carries the pinned request model.
 */
async function applyConnectionPin(targ:RequestDataArgumentExtended, db:ReturnType<typeof getDatabase>):Promise<requestDataResponse|null>{
    const entry = pinnedEntry(db, { aiModel: targ.aiModel, connectionPin: targ.connectionPin })
    if(entry.ok === false){
        return {
            type: 'fail',
            result: language.utility.pinRefusedAtSend,
            noRetry: true,
            pinRefusal: entry.reason
        }
    }
    targ.modelInfo.internalID = entry.target.requestModel
    targ.modelInfo.format = entry.target.format as LLMFormat
    if(targ.aiModel === 'reverse_proxy'){
        // A pinned connection may send in another format than the Custom API setting the parameters were built for.
        targ.modelInfo.parameters = withOwnReasoning(targ.modelInfo.parameters, targ.modelInfo.format, db.customApiReasoning)
    }
    targ.customURL = entry.target.url
    targ.key = await resolveRequestKey(targ, pickLine(undefined, entry.field, await connectionKey(entry.conn)))
    targ.keyField = undefined
    targ.sentKeyField = undefined
    targ.usageLocalOnly = true
    targ.usageRequestModel = entry.target.requestModel
    return null
}

async function requestChatDataByFormat(arg:requestDataArgument, model:ModelModeExtended, abortSignal:AbortSignal=null):Promise<requestDataResponse> {
    const db = getDatabase()
    const targ:RequestDataArgumentExtended = arg

    
    targ.aiModel = arg.staticModel ? arg.staticModel : (model === 'model' ? db.aiModel : db.subModel)
    targ.modelInfo = getModelInfo(targ.aiModel)
    if(!arg.staticModel){
        const slotModel = auxSlotModel(db.seperateModels, model)
        if(slotModel){
            targ.aiModel = slotModel
            targ.modelInfo = getModelInfo(targ.aiModel)
        }
    }

    if(arg.blockPlugins && targ.modelInfo.id.startsWith('pluginmodel:::')){
        return {
            type: 'fail',
            result: 'Plugin calls are blocked by the caller.'
        }
    }

    targ.formated = safeStructuredClone(arg.formated)
    targ.maxTokens = arg.maxTokens ??db.maxResponse
    targ.temperature = arg.temperature ?? (db.temperature / 100)
    targ.bias = arg.bias
    targ.currentChar = arg.currentChar
    // Read before the setting replaces the caller's own value: whether this caller wants a stream at all.
    const wantsStream = arg.mainSend === true || arg.shownReply === true || arg.useStreaming === true
    targ.useStreaming = arg.forceStreaming ? true : db.useStreaming && arg.useStreaming
    targ.continue = arg.continue ?? false
    targ.biasString = arg.biasString ?? []
    targ.multiGen = ((db.genTime > 1 && targ.aiModel.startsWith('gpt') && (!arg.continue)) && (!arg.noMultiGen))
    targ.abortSignal = abortSignal
    targ.toolLoop ??= newToolLoop(abortSignal)
    targ.mode = model
    targ.extractJson = arg.extractJson ?? db.extractJson
    if(targ.connectionPin !== undefined){
        const refused = await applyConnectionPin(targ, db)
        if(refused !== null){
            return refused
        }
    }
    // One identity for the unpinned routes: the routing branches below and the schedule arm hash read the same one.
    const target = requestTargetIdentity(targ.aiModel, db)
    if(targ.connectionPin === undefined && targ.aiModel === 'reverse_proxy'){
        targ.modelInfo.internalID = target.internalID
        targ.modelInfo.format = target.format
        targ.customURL = target.url ?? ''
        await leaseArgKey(targ, 'proxyKey')
    }
    if(targ.connectionPin === undefined && targ.aiModel.startsWith('xcustom:::')){
        // An id no custom model owns is refused before any send: it never falls back to a provider default host or to
        // the global model, either of which would be a destination the user never chose. A known model with no
        // connection keeps an empty url, which the OpenAI-style builders send to a relative path.
        if(target.url === undefined){
            return {
                type: 'fail',
                result: language.utility.customModelNotFound,
                noRetry: true
            }
        }
        targ.customURL = target.url
        await leaseArgKey(targ, `customModels:${targ.aiModel}`)
    }

    targ.replyUsageModelKey = usageModelKey(targ.aiModel, db, targ.usageRequestModel)
    const format = targ.modelInfo.format
    // The format is read after the reverse proxy chose its own.
    if(!formatOwnsReply(format, targ.useStreaming)){
        targ.nativeReplyGrant = undefined
    }

    // One value per attempt each: reformater and requestClaude follow them, so they cannot disagree.
    targ.claudeBatched = db.claudeBatching === true && wantsStream
    targ.claudeMidSystem = claudeMidSystemOn(targ.modelInfo, getDatabase(), targ.claudeBatched)
    // Ollama Cloud chooses its own request format, and some of those carry tools.
    const sentFormat = targ.aiModel === 'ollama-cloud' ? db.ollamaRequestFormat : format
    // A text-only type is offered nothing, whoever sent the tools, so its stored calls also go out as text.
    if(targ.plainReply && (TEXT_ONLY_FORMATS.includes(format) || isOpenRouterInstruct(targ.aiModel, db.useInstructPrompt))){
        targ.tools = []
    }
    // Awaited only when there is a stored call: a request without one reaches its provider with no added tick.
    if(targ.formated.some((message) => message.content?.match(storedToolCall))){
        targ.formated = await undeclaredToolCallsAsText(targ.formated, declaredToolNames(targ.aiModel, sentFormat, targ.tools))
    }
    targ.formated = reformater(targ.formated, targ.modelInfo, targ.claudeMidSystem)

    await noticeToolsLeftOut(targ, sentFormat)

    switch(format){
        case LLMFormat.OpenAICompatible:
        case LLMFormat.Mistral:
        case LLMFormat.NanoGPT:
            return requestOpenAI(targ)
        case LLMFormat.NanoGPTResponses:
            return requestOpenAIResponseAPI(targ)
        case LLMFormat.NanoGPTMessages:
            return requestClaude(targ)
        case LLMFormat.NanoGPTLegacy:
            return requestOpenAILegacyInstruct(targ)
        case LLMFormat.OpenAILegacyInstruct:
            return requestOpenAILegacyInstruct(targ)
        case LLMFormat.NovelAI:
            return requestNovelAI(targ)
        case LLMFormat.OobaLegacy:
            return requestOobaLegacy(targ)
        case LLMFormat.Plugin:
            // A plugin provider is never offered tools; the main chat says so when it had some to offer.
            if(targ.mainSend === true && !targ.previewBody && (targ.tools?.length ?? 0) > 0){
                const { alertToast } = await import('../../alert')
                alertToast(language.pluginModelNoTools)
            }
            return requestPlugin(targ)
        case LLMFormat.Ooba:
            return requestOoba(targ)
        case LLMFormat.VertexAIGemini:
        case LLMFormat.GoogleCloud:
            return requestGoogleCloudVertex(targ)
        case LLMFormat.Kobold:
            return requestKobold(targ)
        case LLMFormat.NovelList:
            return requestNovelList(targ)
        case LLMFormat.Ollama:
            return requestOllama(targ)
        case LLMFormat.Cohere:
            return requestCohere(targ)
        case LLMFormat.Anthropic:
        case LLMFormat.AnthropicLegacy:
        case LLMFormat.AWSBedrockClaude:
            return requestClaude(targ)
        case LLMFormat.Horde:
            return requestHorde(targ)
        case LLMFormat.WebLLM:
            return requestWebLLM(targ)
        case LLMFormat.OpenAIResponseAPI:
            return requestOpenAIResponseAPI(targ)
        case LLMFormat.Echo:
            return requestEcho(targ)
    }

    return {
        type: 'fail',
        result: (language.errors.unknownModel)
    }
}




async function requestNovelAI(arg:RequestDataArgumentExtended):Promise<requestDataResponse>{
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const temperature = arg.temperature
    const maxTokens = arg.maxTokens
    const biasString = arg.biasString
    const charName = getRequestCharName(arg.subject)
    const prompt = stringlizeNAIChat(formated, charName, arg.continue, arg.subject)
    const abortSignal = arg.abortSignal
    let logit_bias_exp:{
        sequence: number[], bias: number, ensure_sequence_finish: false, generate_once: true
    }[] = []

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                error: "This model is not supported in preview mode"
            })
        }
    }

    for(let i=0;i<biasString.length;i++){
        const bia = biasString[i]
        const tokens = await tokenizeNum(bia[0])

        const tokensInNumberArray:number[] = []

        for(const token of tokens){
            tokensInNumberArray.push(token)
        }
        logit_bias_exp.push({
            sequence: tokensInNumberArray,
            bias: bia[1],
            ensure_sequence_finish: false,
            generate_once: true
        })
    }

    let prefix = 'vanilla'

    if(db.NAIadventure){
        prefix = 'theme_textadventure'
    }

    const gen = db.NAIsettings
    const payload = {
        temperature:temperature,
        max_length: maxTokens,
        min_length: 1,
        top_k: gen.topK,
        top_p: gen.topP,
        top_a: gen.topA,
        tail_free_sampling: gen.tailFreeSampling,
        repetition_penalty: gen.repetitionPenalty,
        repetition_penalty_range: gen.repetitionPenaltyRange,
        repetition_penalty_slope: gen.repetitionPenaltySlope,
        repetition_penalty_frequency: gen.frequencyPenalty,
        repetition_penalty_presence: gen.presencePenalty,
        generate_until_sentence: true,
        use_cache: false,
        use_string: true,
        return_full_text: false,
        prefix: prefix,
        order: [6, 2, 3, 0, 4, 1, 5, 8],
        typical_p: gen.typicalp,
        repetition_penalty_whitelist:[49256,49264,49231,49230,49287,85,49255,49399,49262,336,333,432,363,468,492,745,401,426,623,794,1096,2919,2072,7379,1259,2110,620,526,487,16562,603,805,761,2681,942,8917,653,3513,506,5301,562,5010,614,10942,539,2976,462,5189,567,2032,123,124,125,126,127,128,129,130,131,132,588,803,1040,49209,4,5,6,7,8,9,10,11,12],
        stop_sequences: [[49287], [49405]],
        bad_words_ids: NovelAIBadWordIds,
        logit_bias_exp: logit_bias_exp,
        mirostat_lr: gen.mirostat_lr ?? 1,
        mirostat_tau: gen.mirostat_tau ?? 0,
        cfg_scale: gen.cfg_scale ?? 1,
        cfg_uc: ""   
    }

    

      
    let body = {
        "input": prompt,
        "model": aiModel === 'novelai_kayra' ? 'kayra-v1' : 'clio-v1',
        "parameters":payload
    }

    let headers = {
        "Authorization": "Bearer " + (arg.key != null ? await sendArgKey(arg) : await sendKeyLine(arg, 'novelai.token'))
    }

    body = applyAdditionalParameters(body, headers, getAdditionalParameters(aiModel))

    const da = await globalFetch(aiModel === 'novelai_kayra' ? "https://text.novelai.net/ai/generate" : "https://api.novelai.net/ai/generate", {
        body: body,
        headers: headers,
        abortSignal,
        chatId: arg.chatId,
        deliverWhileFrozen: true
    })

    if((!da.ok )|| (!da.data.output)){
        return {
            type: 'fail',
            result: (language.errors.httpError + `${JSON.stringify(da.data)}`),
            keyLimited: limitedField(arg, da.status)
        }
    }
    return {
        type: "success",
        result: unstringlizeChat(da.data.output, formated, charName, arg.subject)
    }
}

async function requestOobaLegacy(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const maxTokens = arg.maxTokens
    const charName = getRequestCharName(arg.subject)
    const useStreaming = arg.useStreaming
    const abortSignal = arg.abortSignal
    let streamUrl = db.textgenWebUIStreamURL.replace(/\/api.*/, "/api/v1/stream")
    let blockingUrl = db.textgenWebUIBlockingURL.replace(/\/api.*/, "/api/v1/generate")
    let bodyTemplate:{[key:string]:any} = {}
    const prompt = applyChatTemplate(formated, { subject: arg.subject })
    let stopStrings = getStopStrings(false)
    if(db.localStopStrings){
        stopStrings = db.localStopStrings.map((v) => {
            return risuChatParser(v.replace(/\\n/g, "\n"), { subject: arg.subject })
        })
    }

    bodyTemplate = {
        'max_new_tokens': db.maxResponse,
        'do_sample': db.ooba.do_sample,
        'temperature': (db.temperature / 100),
        'top_p': db.ooba.top_p,
        'typical_p': db.ooba.typical_p,
        'repetition_penalty': db.ooba.repetition_penalty,
        'encoder_repetition_penalty': db.ooba.encoder_repetition_penalty,
        'top_k': db.ooba.top_k,
        'min_length': db.ooba.min_length,
        'no_repeat_ngram_size': db.ooba.no_repeat_ngram_size,
        'num_beams': db.ooba.num_beams,
        'penalty_alpha': db.ooba.penalty_alpha,
        'length_penalty': db.ooba.length_penalty,
        'early_stopping': false,
        'truncation_length': maxTokens,
        'ban_eos_token': db.ooba.ban_eos_token,
        'stopping_strings': stopStrings,
        'seed': -1,
        add_bos_token: db.ooba.add_bos_token,
        topP: db.top_p,
        prompt: prompt
    }

    let headers: Record<string, string> = (aiModel === 'textgen_webui') ? {} : {
        'X-API-KEY': await sendKeyLine(arg, 'mancerHeader')
    }

    bodyTemplate = applyAdditionalParameters(bodyTemplate, headers, getAdditionalParameters(aiModel))

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: blockingUrl,
                body: bodyTemplate,
                headers: headers
            })      
        }
    }

    if(useStreaming){
        const oobaboogaSocket = new WebSocket(streamUrl);
        const statusCode = await new Promise((resolve) => {
            oobaboogaSocket.onopen = () => resolve(0)
            oobaboogaSocket.onerror = () => resolve(1001)
            oobaboogaSocket.onclose = ({ code }) => resolve(code)
        })
        if(abortSignal?.aborted || statusCode !== 0) {
            oobaboogaSocket.close()
            return ({
                type: "fail",
                result: abortSignal?.reason || fillLang(language.errors.websocketConnectFailed, { url: `${streamUrl}` }),
            })
        }

        const close = () => {
            oobaboogaSocket.close()
        }
        // Chunks are records keyed "0": the reply consumer reads a chunk's first key, which for a bare string is its first character.
        const stream = new ReadableStream<StreamResponseChunk>({
            start(controller){
                let readed = "";
                oobaboogaSocket.onmessage = (event) => {
                    const json = JSON.parse(event.data);
                    if (json.event === "stream_end") {
                        close()
                        controller.close()
                        return
                    }
                    if (json.event !== "text_stream") return
                    readed += json.text
                    controller.enqueue({"0": readed})
                };
                oobaboogaSocket.send(JSON.stringify(bodyTemplate));
            },
            cancel(){
                close()
            }
        })
        oobaboogaSocket.onerror = close
        oobaboogaSocket.onclose = close
        abortSignal?.addEventListener("abort", close)

        return {
            type: 'streaming',
            result: stream
        }
    }

    const res = await globalFetch(blockingUrl, {
        body: bodyTemplate,
        headers: headers,
        abortSignal,
        chatId: arg.chatId,
        deliverWhileFrozen: true
    })
    
    const dat = res.data as any
    if(res.ok){
        try {
            let result:string = dat.results[0].text ?? ''

            return {
                type: 'success',
                result: unstringlizeChat(result, formated, charName, arg.subject)
            }
        } catch (error) {                    
            return {
                type: 'fail',
                result: (language.errors.httpError + `${error}`)
            }
        }
    }
    else{
        return {
            type: 'fail',
            result: (language.errors.httpError + `${JSON.stringify(res.data)}`),
            keyLimited: limitedField(arg, res.status)
        }
    }
}

async function requestOoba(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const maxTokens = arg.maxTokens
    const temperature = arg.temperature
    const prompt = applyChatTemplate(formated, { subject: arg.subject, plain: arg.plainReply })
    let stopStrings = arg.plainReply ? getPlainStopStrings() : getStopStrings(false)
    if(!arg.plainReply && db.localStopStrings){
        stopStrings = db.localStopStrings.map((v) => {
            return risuChatParser(v.replace(/\\n/g, "\n"), { subject: arg.subject })
        })
    }
    let bodyTemplate:Record<string, any> = {
        'prompt': prompt,
        presence_penalty: arg.PresensePenalty || (db.PresensePenalty / 100),
        frequency_penalty: arg.frequencyPenalty || (db.frequencyPenalty / 100),
        logit_bias: {},
        max_tokens: maxTokens,
        stop: stopStrings,
        temperature: temperature,
        top_p: db.top_p,
    }

    const url = new URL(db.textgenWebUIBlockingURL)
    url.pathname = "/v1/completions"
    const urlStr = url.toString()

    const OobaBodyTemplate = db.reverseProxyOobaArgs
    const keys = Object.keys(OobaBodyTemplate)
    for(const key of keys){
        if(OobaBodyTemplate[key] !== undefined && OobaBodyTemplate[key] !== null && OobaParams.includes(key)){
            bodyTemplate[key] = OobaBodyTemplate[key]
        }
        else if(bodyTemplate[key]){
            delete bodyTemplate[key]
        }
    }
    // A request's own values win over the Ooba settings above, also over a setting that removed the field.
    if(arg.temperatureOverride !== undefined){
        bodyTemplate.temperature = arg.temperatureOverride
    }
    const bodyFields = ['top_p', 'presence_penalty', 'frequency_penalty']
    for(const [key, value] of Object.entries(arg.parameterOverrides ?? {})){
        if(value !== undefined && (bodyFields.includes(key) || Object.hasOwn(bodyTemplate, key))){
            bodyTemplate[key] = value
        }
    }

    let headers: Record<string, string> = {}
    bodyTemplate = applyAdditionalParameters(bodyTemplate, headers, getAdditionalParameters(aiModel))

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: urlStr,
                body: bodyTemplate,
                headers: headers
            })      
        }
    }

    const response = await globalFetch(urlStr, {
        body: bodyTemplate,
        headers: headers,
        chatId: arg.chatId,
        abortSignal: arg.abortSignal,
        deliverWhileFrozen: true
    })

    if(!response.ok){
        return {
            type: 'fail',
            result: (language.errors.httpError + `${JSON.stringify(response.data)}`)
        }
    }
    const text:string = response.data.choices[0].text ?? ''
    return {
        type: 'success',
        result: arg.plainReply ? text : text.replace(/##\n/g, '')
    }
    
}

async function requestPlugin(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const db = getDatabase()
    const isV3Model = arg.aiModel.startsWith('pluginmodel:::')
    const responseModel = isV3Model ? arg.aiModel : 'custom'
    const reloaded = watchPluginReload()
    // A provider that did not succeed because the plugins reloaded ends the send.
    const endForReload = () => {
        endSendForReload(arg.abortSignal)
        return reloadEndedResult()
    }
    try {
        const formated = arg.formated
        const maxTokens = arg.maxTokens
        const bias = arg.biasString
        const model = isV3Model ? arg.aiModel.replace('pluginmodel:::', '') : db.currentPluginProvider
        const v2Function = pluginV2.providers.get(model)

        if(arg.previewBody){
            return {
                type: 'success',
                result: JSON.stringify({
                    error: "Plugin is not supported in preview mode"
                })
            }
        }
    
        const raced = await raceAbort(arg.abortSignal, () => v2Function ? v2Function(applyParameters({
            prompt_chat: formated,
            mode: arg.mode,
            bias: [],
            max_tokens: maxTokens,
        }, [
            'frequency_penalty','min_p','presence_penalty','repetition_penalty','top_k','top_p','temperature'
        ], {}, arg.mode, {
            modelId: arg.aiModel,
            temperature: arg.temperatureOverride,
            parameterOverrides: arg.parameterOverrides
        }) as any, arg.abortSignal) : pluginProcess({
            bias: bias,
            prompt_chat: formated,
            temperature: (db.temperature / 100),
            max_tokens: maxTokens,
            presence_penalty: (db.PresensePenalty / 100),
            frequency_penalty: (db.frequencyPenalty / 100)
        }), {
            label: 'The plugin provider',
            // A provider that ignored the Stop and answers later: its stream is released. The cancel promise is
            // returned so the race handles its rejection.
            onLateValue: (late) => late?.content instanceof ReadableStream ? late.content.cancel() : undefined,
        })
        if(!raced.settled){
            return {
                type: 'fail',
                result: 'Aborted'
            }
        }
        const d = raced.value

        if(!d?.success && reloaded()){
            return endForReload()
        }

        if(!d){
            return {
                type: 'fail',
                result: (language.errors.unknownModel),
                model: responseModel
            }
        }
        else if(!d.success){
            return {
                type: 'fail',
                result: d.content instanceof ReadableStream ? await (new Response(d.content)).text() : d.content,
                noRetry: d.noRetry === true,
                model: responseModel
            }
        }
        else if(d.content instanceof ReadableStream){
    
            let fullText = ''
            const piper = new TransformStream<string, StreamResponseChunk>(  {
                transform(chunk, control) {
                    fullText += chunk
                    control.enqueue({
                        "0": fullText
                    })
                }
            })
    
            return {
                type: 'streaming',
                result: d.content.pipeThrough(piper),
                model: responseModel
            }
        }
        else{
            return {
                type: 'success',
                result: d.content ?? '',
                model: responseModel
            }
        }   
    } catch (error) {
        console.error(error)
        if(reloaded()){
            return endForReload()
        }
        return {
            type: 'fail',
            result: fillLang(language.errors.pluginProviderError, { provider: `${db.currentPluginProvider}`, error: JSON.stringify(error) }),
            model: responseModel
        }
    }
}

async function requestEcho(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const db = getDatabase()
    const delay = db.echoDelay ?? 0
    const message = db.echoMessage ?? "Echo Message"

    if(delay > 0){
        await sleep(delay * 1000)
    }

    return {
        type: 'success',
        result: message
    }
}

async function requestKobold(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const maxTokens = arg.maxTokens
    const abortSignal = arg.abortSignal

    const prompt = applyChatTemplate(formated, { subject: arg.subject, plain: arg.plainReply })
    const url = new URL(db.koboldURL)
    if(url.pathname.length < 3){
        url.pathname = 'api/v1/generate'
    }

    let body = applyParameters({
        "prompt": prompt,
        max_length: maxTokens,
        max_context_length: db.maxContext,
        n: 1
    }, [
        'temperature',
        'top_p',
        'repetition_penalty',
        'top_k',
        'top_a'
    ], {
        'repetition_penalty': 'rep_pen'
    }, arg.mode, {
        modelId: arg.aiModel,
        temperature: arg.temperatureOverride,
        parameterOverrides: arg.parameterOverrides
    }) as KoboldGenerationInputSchema

    let headers: Record<string, string> = {
        "content-type": "application/json",
    }

    body = applyAdditionalParameters(body, headers, getAdditionalParameters(arg.aiModel)) as KoboldGenerationInputSchema

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: url.toString(),
                body: body,
                headers: headers
            })      
        }
    }
    
    const da = await globalFetch(url.toString(), {
        method: "POST",
        body: body,
        headers: headers,
        abortSignal,
        chatId: arg.chatId,
        deliverWhileFrozen: true
    })

    if(!da.ok){
        return {
            type: "fail",
            result: (typeof da.data === 'string') ? da.data : JSON.stringify(da.data),
            noRetry: true
        }
    }

    const data = da.data
    return {
        type: 'success',
        result: data.results[0].text
    }
}

async function requestNovelList(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {

    const formated = arg.formated
    const db = getDatabase()
    const maxTokens = arg.maxTokens
    const temperature = arg.temperature
    const biasString = arg.biasString
    const charName = getRequestCharName(arg.subject)
    const aiModel = arg.aiModel
    const auth_key = await sendKeyLine(arg, 'novellistAPI');
    const api_server_url = 'https://api.tringpt.com/';
    const logit_bias:string[] = []
    const logit_bias_values:string[] = []
    for(let i=0;i<biasString.length;i++){
        const bia = biasString[i]
        logit_bias.push(bia[0])
        logit_bias_values.push(bia[1].toString())
    }

    let headers: Record<string, string> = {
        'Authorization': `Bearer ${auth_key}`,
        'Content-Type': 'application/json'
    };
    
    let send_body: Record<string, any> = {
        text: stringlizeAINChat(formated, charName, arg.continue, arg.subject),
        length: maxTokens,
        temperature: temperature,
        top_p: db.ainconfig.top_p,
        top_k: db.ainconfig.top_k,
        rep_pen: db.ainconfig.rep_pen,
        top_a: db.ainconfig.top_a,
        rep_pen_slope: db.ainconfig.rep_pen_slope,
        rep_pen_range: db.ainconfig.rep_pen_range,
        typical_p: db.ainconfig.typical_p,
        badwords: db.ainconfig.badwords,
        model: aiModel === 'novellist_damsel' ? 'damsel' : 'supertrin',
        stoptokens: ["「"].join("<<|>>") + db.ainconfig.stoptokens,
        logit_bias: (logit_bias.length > 0) ? logit_bias.join("<<|>>") : undefined,
        logit_bias_values: (logit_bias_values.length > 0) ? logit_bias_values.join("|") : undefined,
    };

    send_body = applyAdditionalParameters(send_body, headers, getAdditionalParameters(arg.aiModel))

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: api_server_url + '/api',
                body: send_body,
                headers: headers
            })      
        }
    }
    const response = await globalFetch(arg.customURL ?? api_server_url + '/api', {
        method: 'POST',
        headers: headers,
        body: send_body,
        chatId: arg.chatId,
        abortSignal: arg.abortSignal,
        deliverWhileFrozen: true
    });

    if(!response.ok){
        return {
            type: 'fail',
            result: response.data,
            keyLimited: limitedField(arg, response.status)
        }
    }

    if(response.data.error){
        return {
            'type': 'fail',
            'result': `${response.data.error.replace("token", "api key")}`
        }
    }

    const result = response.data.data[0];
    const unstr = unstringlizeAIN(result, formated, charName, arg.subject)
    return {
        'type': 'multiline',
        'result': unstr
    }
}

/**
 * The Ollama client throws a `ResponseError` carrying `status_code` and does not export the class,
 * so it is recognised by name. Only a leased multi-line key turns a key limit into a rotating failure;
 * anything else is rethrown by the caller.
 */
function ollamaKeyLimitFailure(error: unknown, arg: RequestDataArgumentExtended): requestDataResponse | null {
    if(!(error instanceof Error) || error.name !== 'ResponseError'){
        return null
    }
    const field = limitedField(arg, (error as Error & { status_code?: number }).status_code)
    if(!field){
        return null
    }
    return {
        type: 'fail',
        result: error.message,
        keyLimited: field
    }
}

export async function requestOllama(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const isCloud = arg.aiModel === 'ollama-cloud'
    const requestFormat = isCloud ? db.ollamaRequestFormat : LLMFormat.Ollama
    const ollamaModel = isCloud ? db.ollamaCloudModel : db.ollamaModel
    const ollamaThinkMode = getOllamaThinkMode(db.ollamaThinkingMode)

    if(isCloud && requestFormat === LLMFormat.OpenAICompatible){
        arg.customURL = 'https://ollama.com/v1/chat/completions'
        await leaseArgKey(arg, 'ollamaApiKey')
        arg.modelInfo.internalID = ollamaModel
        return requestOpenAI(arg)
    }

    if(isCloud && requestFormat === LLMFormat.OpenAIResponseAPI){
        arg.customURL = 'https://ollama.com/v1/responses'
        await leaseArgKey(arg, 'ollamaApiKey')
        arg.modelInfo.internalID = ollamaModel
        return requestOpenAIResponseAPI(arg)
    }

    if(isCloud && requestFormat === LLMFormat.Anthropic){
        arg.customURL = 'https://ollama.com/v1/messages'
        await leaseArgKey(arg, 'ollamaApiKey')
        arg.modelInfo = {
            ...arg.modelInfo,
            internalID: ollamaModel,
            parameters: ['temperature', 'top_k', 'top_p']
        }
        return requestClaude(arg)
    }

    const messages: any[] = []
    for (const v of formated) {
        if (v.role === 'assistant' || v.role === 'user' || v.role === 'system') {
            messages.push({
                role: v.role,
                content: v.content
            })
        }
    }

    let customHeaders: Record<string, string> = isCloud && slotHasKey(db, 'ollamaApiKey') ? { Authorization: 'Bearer ' + await sendKeyLine(arg, 'ollamaApiKey') } : {}

    let requestBody: any = {
        model: ollamaModel,
        messages: messages,
        stream: arg.useStreaming,
        think: ollamaThinkMode,
        options: buildOllamaOptions({ maxTokens: arg.maxTokens, mode: arg.mode, temperatureOverride: arg.temperatureOverride, parameterOverrides: arg.parameterOverrides, modelId: arg.modelInfo.id }, db.generationSeed)
    }

    requestBody = applyAdditionalParameters(requestBody, customHeaders, getAdditionalParameters(arg.aiModel))

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: isCloud ? 'https://ollama.com/api/chat' : `${db.ollamaURL}/api/chat`,
                model: ollamaModel,
                source: db.ollamaModelSource,
                stream: arg.useStreaming,
                think: ollamaThinkMode,
                headers: Object.keys(customHeaders).length > 0 ? customHeaders : undefined,
                body: requestBody
            })
        }
    }

    const ollama = new Ollama({
        host: isCloud ? 'https://ollama.com' : db.ollamaURL,
        headers: Object.keys(customHeaders).length > 0 ? customHeaders : undefined,
        fetch: isCloud ? ollamaCloudFetchFor(arg.abortSignal) : ollamaLocalFetchFor(arg.abortSignal)
    })

    if(!arg.useStreaming){
        requestBody.stream = false
        let response: any
        try{
            response = await ollama.chat(requestBody)
        }
        catch(e){
            const limited = ollamaKeyLimitFailure(e, arg)
            if(limited){
                return limited
            }
            throw e
        }

        const result = formatThinkingOutput(response.message?.thinking ?? '', response.message?.content ?? '')
        return {
            type: 'success',
            result: arg.plainReply ? result : unstringlizeChat(result, formated, arg.currentChar?.name ?? '', arg.subject),
            model: arg.aiModel
        }
    }

    requestBody.stream = true
    let response: any
    try{
        response = await ollama.chat(requestBody)
    }
    catch(e){
        const limited = ollamaKeyLimitFailure(e, arg)
        if(limited){
            return limited
        }
        throw e
    }

    const readableStream = new ReadableStream<StreamResponseChunk>({
        async start(controller){
            let content = ''
            let thinking = ''
            for await(const chunk of response){
                thinking += chunk.message?.thinking ?? ''
                content += chunk.message?.content ?? ''
                controller.enqueue({
                    "0": formatThinkingOutput(thinking, content)
                })
            }
            controller.close()
        }
    })

    return {
        type: 'streaming',
        result: readableStream,
        model: arg.aiModel
    }
}

/** The Cohere models that take `safety_mode: "NONE"`: older ones have no such field, newer ones refuse that value. */
const COHERE_SAFETY_OFF_MODELS: ReadonlySet<string> = new Set(['command-r-08-2024', 'command-r-plus-08-2024'])

async function requestCohere(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const requestModel = arg.modelInfo.internalID

    let lastChatPrompt = ''
    let preamble = ''

    let lastChat = formated[formated.length-1]
    if(lastChat?.role === 'user'){
        lastChatPrompt = lastChat.content
        formated.pop()
    }
    else{
        while(lastChat?.role !== 'user'){
            lastChat = formated.pop()
            if(!lastChat){
                return {
                    type: 'fail',
                    result: language.errors.cohereNeedsUserMessage
                }
            }
            lastChatPrompt = (lastChat.role === 'user' ? '' : `${lastChat.role}: `) + '\n' + lastChat.content + lastChatPrompt
        }
    }

    const firstChat = formated[0]
    if(firstChat?.role === 'system'){
        preamble = firstChat.content
        formated.shift()
    }

    //reformat chat

    let body = applyParameters({
        // Without a model Cohere answers with its own default one. A custom model may have no name, and then none is sent.
        ...(requestModel ? { model: requestModel } : {}),
        message: lastChatPrompt,
        chat_history: formated.map((v) => {
            if(v.role === 'assistant'){
                return {
                    role: 'CHATBOT',
                    message: v.content
                }
            }
            if(v.role === 'system'){
                return {
                    role: 'SYSTEM',
                    message: v.content
                }
            }
            if(v.role === 'user'){
                return {
                    role: 'USER',
                    message: v.content
                }
            }
            return null
        }).filter((v) => v !== null).filter((v) => {
            return v.message
        }),
    }, [
        'temperature', 'top_k', 'top_p', 'presence_penalty', 'frequency_penalty'
    ], {
        'top_k': 'k',
        'top_p': 'p',
    }, arg.mode, {
        modelId: arg.aiModel,
        temperature: arg.temperatureOverride,
        parameterOverrides: arg.parameterOverrides
    })

    if(!requestModel || COHERE_SAFETY_OFF_MODELS.has(requestModel)){
        body.safety_mode = "NONE"
    }
    
    // The first system message is the preamble even with an empty history; folding it into
    // message would replace the user's text.
    if(preamble){
        body.preamble = preamble
    }

    let headers: Record<string, string> = {
        "Authorization": "Bearer " + (arg.key != null ? await sendArgKey(arg) : await sendKeyLine(arg, 'cohereAPIKey')),
        "Content-Type": "application/json"
    }

    body = applyAdditionalParameters(body, headers, getAdditionalParameters(arg.aiModel))

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: arg.customURL ?? 'https://api.cohere.com/v1/chat',
                body: body,
                headers: headers
            })
        }
    }

    const res = await globalFetch(arg.customURL ?? 'https://api.cohere.com/v1/chat', {
        method: "POST",
        headers: headers,
        body: body,
        abortSignal: arg.abortSignal,
        deliverWhileFrozen: true
    })

    if(!res.ok){
        return {
            type: 'fail',
            result: JSON.stringify(res.data),
            keyLimited: limitedField(arg, res.status)
        }
    }

    const result = res?.data?.text
    if(!result){
        return {
            type: 'fail',
            result: JSON.stringify(res.data)
        }
    }

    return {
        type: 'success',
        result: result
    }
 
}


async function requestHorde(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const charName = getRequestCharName(arg.subject)
    const abortSignal = arg.abortSignal

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                error: "Preview body is not supported for Horde"
            })
        }
    }

    const prompt = applyChatTemplate(formated, { subject: arg.subject })

    const realModel = aiModel.split(":::")[1]

    const argument = {
        "prompt": prompt,
        "params": {
            "n": 1,
            "max_context_length": db.maxContext + 100,
            "max_length": db.maxResponse,
            "singleline": false,
            "temperature": db.temperature / 100,
            "top_k": db.top_k,
            "top_p": db.top_p,
        },
        "trusted_workers": false,
        "workerslow_workers": true,
        "_blacklist": false,
        "dry_run": false,
        "models": [realModel, realModel.trim(), ' ' + realModel, realModel + ' ']
    }

    if(realModel === 'auto'){
        delete argument.models
    }

    let apiKey = '0000000000'
    if((await readKeyField(db, 'hordeConfig.apiKey')).length > 2){
        // The Horde call is a bare fetch, so a Node page cannot have the server substitute a reference here.
        apiKey = inPageKey(await sendKeyLine(arg, 'hordeConfig.apiKey'))
    }

    let headers: Record<string, string> = {
        "content-type": "application/json",
        "apikey": apiKey
    }

    let finalBody = applyAdditionalParameters(argument, headers, getAdditionalParameters(arg.aiModel))

    const da = await fetch("https://stablehorde.net/api/v2/generate/text/async", {
        body: JSON.stringify(finalBody),
        method: "POST",
        headers: headers,
        signal: abortSignal
    })

    if(da.status !== 202){
        return {
            type: "fail",
            result: await da.text(),
            keyLimited: limitedField(arg, da.status)
        }
    }

    const json:{
        id:string,
        kudos:number,
        message:string
    } = await da.json()

    while(true){
        await sleep(2000)
        const data = await (await fetch("https://stablehorde.net/api/v2/generate/text/status/" + json.id)).json()
        if(!data.is_possible){
            fetch("https://stablehorde.net/api/v2/generate/text/status/" + json.id, {
                method: "DELETE"
            })
            return {
                type: 'fail',
                result: json.message
                    ? fillLang(language.errors.hordeNotPossibleWith, { message: json.message })
                    : language.errors.hordeNotPossible,
                noRetry: true
            }
        }
        if(data.done && Array.isArray(data.generations) && data.generations.length > 0){
            const generations:{text:string}[] = data.generations
            if(generations && generations.length > 0){
                return {
                    type: "success",
                    result: unstringlizeChat(generations[0].text ?? '', formated, charName, arg.subject)
                }
            }
            return {
                type: 'fail',
                result: language.errors.hordeNoGenerations,
                noRetry: true
            }
        }
    }
}

async function requestWebLLM(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const charName = getRequestCharName(arg.subject)
    const maxTokens = arg.maxTokens
    const temperature = arg.temperature
    const realModel = aiModel.split(":::")[1]
    const prompt = applyChatTemplate(formated, { subject: arg.subject })

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                error: "Preview body is not supported for WebLLM"
            })
        }
    }
    const transformersParams = {
        temperature: temperature,
        max_new_tokens: maxTokens,
        top_k: db.ooba.top_k,
        top_p: db.ooba.top_p,
        repetition_penalty: db.ooba.repetition_penalty,
        typical_p: db.ooba.typical_p,
    } as any

    const finalParams = applyAdditionalParameters(transformersParams, {}, getAdditionalParameters(arg.aiModel))

    const v = await runTransformers(prompt, realModel, finalParams)
    return {
        type: 'success',
        result: unstringlizeChat((v.generated_text as string) ?? '', formated, charName, arg.subject)
    }
}

export interface KoboldSamplerSettingsSchema {
    rep_pen?: number;
    rep_pen_range?: number;
    rep_pen_slope?: number;
    top_k?: number;
    top_a?: number;
    top_p?: number;
    tfs?: number;
    typical?: number;
    temperature?: number;
}

export interface KoboldGenerationInputSchema extends KoboldSamplerSettingsSchema {
    prompt: string;
    use_memory?: boolean;
    use_story?: boolean;
    use_authors_note?: boolean;
    use_world_info?: boolean;
    use_userscripts?: boolean;
    soft_prompt?: string;
    max_length?: number;
    max_context_length?: number;
    n: number;
    disable_output_formatting?: boolean;
    frmttriminc?: boolean;
    frmtrmblln?: boolean;
    frmtrmspch?: boolean;
    singleline?: boolean;
    disable_input_formatting?: boolean;
    frmtadsnsp?: boolean;
    quiet?: boolean;
    sampler_order?: number[];
    sampler_seed?: number;
    sampler_full_determinism?: boolean;
}
