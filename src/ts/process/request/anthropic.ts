import { Sha256 } from "@aws-crypto/sha256-js"
import { HttpRequest } from "@smithy/protocol-http"
import { SignatureV4 } from "@smithy/signature-v4"
import { addFetchLog, fetchNative, globalFetch, textifyReadableStream } from "src/ts/globalApi.svelte"
import { LLMFlags, LLMFormat } from "src/ts/model/modellist"
import { resolveClaudeThinkingType } from "src/ts/model/types"
import { registerClaudeObserver } from "src/ts/observer.svelte"
import { getDatabase } from "src/ts/storage/database.svelte"
import { replaceAsync, simplifySchema, sleep } from "src/ts/util"
import { v4 } from "uuid"
import { language } from "src/lang"
import { interceptorsSuppressed } from "./interceptorSuppression"
import type { MultiModal } from "../index.svelte"
import { extractJSON } from "../templates/jsonSchema"
import { decodeToolCall } from "../mcp/mcp"
import type { RequestDataArgumentExtended, requestDataResponse } from './request'
import { abortedResult, beginToolRound, gateResult, runAborted, toolBlockGate } from './toolLoop'
import { applyAdditionalParameters, applyParameters, requestAdditionalParameters } from './shared'
import { limitedField, sendArgKey, sendKeyLine, sendPinnedOr, type KeyFieldId } from './secretKey'
import { inPageKey, isSecretRef } from 'src/ts/secretRef'
import { parseAnthropicUsage } from '../../usage/usageParse'
import { claudeTurnVerdict, createAnthropicStreamReader, type ClaudeContentBlock, type ClaudeTurn } from './anthropicStreamRead'
import { answerToolTurn, claudeRoundStream, unlessCancelled, type ClaudeOpened, type ClaudeRoundSource } from './claudeRounds'
import { finishReasonOf } from './finishReason'
import { midSystemPlacement } from './claudeMidSystem'
import { bindOwnedStream, endOwnedRead, retireFailedHead, retireOwnedStream } from 'src/ts/nativeReply/ownedStream'
import { takeAnnounced } from 'src/ts/nativeReply/pageState'

interface Claude3TextBlock {
    type: 'text',
    text: string,
    cache_control?: {
        "type": "ephemeral",
        "ttl"?: "5m" | "1h"
    }
}

interface Claude3ImageBlock {
    type: 'image',
    source: {
        type: 'base64'
        media_type: string,
        data: string
    }
    cache_control?: {
        "type": "ephemeral"
        "ttl"?: "5m" | "1h"
    }
}

interface Claude3ToolUseBlock {
    "type": "tool_use",
    "id": string,
    "name": string,
    "input": any,
    cache_control?: {
        "type": "ephemeral"
        "ttl"?: "5m" | "1h"
    }
}

export interface Claude3ToolResponseBlock {
    type: "tool_result",
    tool_use_id: string
    content: Claude3ContentBlock[]
    is_error?: boolean
    cache_control?: {
        "type": "ephemeral"
        "ttl"?: "5m" | "1h"
    }
}

export type Claude3ContentBlock = Claude3TextBlock|Claude3ImageBlock|Claude3ToolUseBlock|Claude3ToolResponseBlock

export interface Claude3Chat {
    role: 'user'|'assistant'|'system'
    content: Claude3ContentBlock[]
}

export interface Claude3ExtendedChat {
    role: 'user'|'assistant'|'system'
    content: Claude3ContentBlock[]|string
}

export async function requestClaude(arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel
    const useStreaming = arg.useStreaming
    const ollamaCloudAnthropic = aiModel === 'ollama-cloud'
    let replacerURL = arg.customURL ?? ('https://api.anthropic.com/v1/messages')
    // One line of the field, resolved whole: a Bedrock key line is the AKID:SECRET:region triple and is split after resolution.
    let apiKey = await sendPinnedOr(arg, async () => arg.key
        ? await sendArgKey(arg)
        : await sendKeyLine(arg, (aiModel === 'reverse_proxy') ? 'proxyKey' : 'claudeAPIKey'))
    const maxTokens = arg.maxTokens
    if(aiModel === 'reverse_proxy' && db.autofillRequestUrl){
        if(replacerURL.endsWith('v1')){
            replacerURL += '/messages'
        }
        else if(replacerURL.endsWith('v1/')){
            replacerURL += 'messages'
        }
        else if(!(replacerURL.endsWith('messages') || replacerURL.endsWith('messages/'))){
            if(replacerURL.endsWith('/')){
                replacerURL += 'v1/messages'
            }
            else{
                replacerURL += '/v1/messages'
            }
        }
    }

    let claudeChat: Claude3Chat[] = []
    let systemPrompt:string = ''

    const addClaudeChat = (chat:{
        role: 'user'|'assistant'|'system'
        content: string,
        cache: boolean
    }, multimodals?:MultiModal[]) => {
        if(claudeChat.length > 0 && claudeChat[claudeChat.length-1].role === chat.role){
            let content = claudeChat[claudeChat.length-1].content
            if(multimodals && multimodals.length > 0 && !Array.isArray(content)){
                content = [{    
                    type: 'text',
                    text: content
                }]
            }

            if(Array.isArray(content)){
                let lastContent = content[content.length-1]
                if( lastContent?.type === 'text'){
                    lastContent.text += "\n\n" + chat.content
                    content[content.length-1] = lastContent
                }
                else{
                    content.push({
                        type: 'text',
                        text: chat.content
                    })
                }

                if(multimodals && multimodals.length > 0){
                    for(const modal of multimodals){
                        if(modal.type === 'image'){
                            const dataurl = modal.base64
                            const base64 = dataurl.split(',')[1]
                            const mediaType = dataurl.split(';')[0].split(':')[1]

                            content.unshift({
                                type: 'image',
                                source: {
                                    type: 'base64',
                                    media_type: mediaType,
                                    data: base64
                                }
                            })
                        }
                    }
                }
            }
            if(chat.cache){

                if(db.claude1HourCaching){
                    content[content.length-1].cache_control = {
                        type: 'ephemeral',
                        ttl: "1h"
                    }
                }
                else{
                    content[content.length-1].cache_control = {
                        type: 'ephemeral'
                    }
                }
            }
            claudeChat[claudeChat.length-1].content = content
        }
        else{
            let formatedChat:Claude3Chat = {
                role: chat.role,
                content: [{
                    type: 'text',
                    text: chat.content
                }]
            }
            if(multimodals && multimodals.length > 0){
                formatedChat.content = [{
                    type: 'text',
                    text: chat.content
                }]
                for(const modal of multimodals){
                    if(modal.type === 'image'){
                        const dataurl = modal.base64
                        const base64 = dataurl.split(',')[1]
                        const mediaType = dataurl.split(';')[0].split(':')[1]

                        formatedChat.content.unshift({
                            type: 'image',
                            source: {
                                type: 'base64',
                                media_type: mediaType,
                                data: base64
                            }
                        })
                    }
                }

            }
            if(chat.cache){
                if(db.claude1HourCaching){
                    formatedChat.content[0].cache_control = {
                        type: 'ephemeral',
                        ttl: "1h"
                    }
                }
                else{
                    formatedChat.content[0].cache_control = {
                        type: 'ephemeral'
                    }
                }
            }
            claudeChat.push(formatedChat)
        }
    }
    // Set once per attempt by requestChatDataByFormat; a caller that leaves it unset gets the unchanged conversion.
    const placed = arg.claudeMidSystem === true ? midSystemPlacement(formated) : null
    for(let i=0;i<formated.length;i++){
        const chat = formated[i]
        switch(chat.role){
            case 'user':{
                addClaudeChat({
                    role: 'user',
                    content: chat.content,
                    cache: chat.cachePoint
                }, chat.multimodals)
                break
            }
            case 'assistant':{
                addClaudeChat({
                    role: 'assistant',
                    content: chat.content,
                    cache: chat.cachePoint
                }, chat.multimodals)
                break
            }
            case 'system':{
                if(claudeChat.length === 0){
                    systemPrompt += '\n\n' + chat.content
                }
                else if(placed?.[i]){
                    // Members of one group merge into one system message.
                    addClaudeChat({
                        role: 'system',
                        content: chat.content,
                        cache: false
                    })
                    if(chat.cachePoint){
                        // A system message carries no cache_control: the breakpoint stays on the last block of the user turn before the group, the block the `System:` merge of a kept group marks.
                        let before = claudeChat.length - 1
                        while(before > 0 && claudeChat[before].role === 'system'){
                            before--
                        }
                        const blocks = claudeChat[before].content
                        blocks[blocks.length - 1].cache_control = db.claude1HourCaching ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' }
                    }
                }
                else{
                    addClaudeChat({
                        role: 'user',
                        content: "System: " + chat.content,
                        cache: chat.cachePoint
                    })
                }
                break
            }
            case 'function':{
                //ignore function for now
                break
            }
        }
    }
    if(claudeChat.length === 0 && systemPrompt === ''){
        return {
            type: 'fail',
            result: language.errors.claudeNoInput
        }
    }
    if(claudeChat.length === 0 && systemPrompt !== ''){
        claudeChat.push({
            role: 'user',
            content: [{
                type: 'text',
                text: 'Start'
            }]
        })
        systemPrompt = ''
    }
    if(claudeChat[0].role !== 'user'){
        claudeChat.unshift({
            role: 'user',
            content: [{
                type: 'text',
                text: 'Start'
            }]
        })
    }

    //check for tool calls
    for(let j=0;j<claudeChat.length;j++){
        let chat = claudeChat[j]
        if(chat.role === 'system'){
            continue
        }
        for(let i=0;i<chat.content.length;i++){
            let content = chat.content[i]
            if(content.type === 'text'){
                let tookMark = false
                let lastResult = null as Claude3ToolResponseBlock | null
                content.text = await replaceAsync(content.text,/<tool_call>(.*?)<\/tool_call>/g, async (match:string, p1:string) => {
                    tookMark = true
                    try {
                        const parsed = await decodeToolCall(p1)
                        if(parsed?.call && parsed?.response){
                            const toolUse:Claude3ToolUseBlock = {
                                type: 'tool_use',
                                id: parsed.call.id,
                                name: parsed.call.name,
                                input: parsed.call.arg
                            }
                            const toolResponse:Claude3ToolResponseBlock = {
                                type: 'tool_result',
                                tool_use_id: parsed.call.id,
                                content: parsed.response.map((v:any) => {
                                    if(v.type === 'text'){
                                        return {
                                            type: 'text',
                                            text: v.text
                                        }
                                    }
                                    if(v.type === 'image'){
                                        return {
                                            type: 'image',
                                            source: {
                                                type: 'base64',
                                                media_type: v.mimeType,
                                                data: v.data
                                            }
                                        }
                                    }
                                    return {
                                        type: 'text',
                                        text: `Unsupported tool response type: ${v.type}`
                                    }
                                })
                            }
                            claudeChat.splice(j, 0, {
                                role: 'assistant',
                                content: [toolUse]
                            })

                            claudeChat.splice(j+1, 0, {
                                role: 'user',
                                content: [toolResponse]
                            })
                            j+=2
                            chat = claudeChat[j]
                            lastResult = toolResponse
                            return ''
                        }
                    } catch (error) {
                        
                    }

                    return ''
                })
                // The API refuses a text block without text, so one that held only calls is not sent.
                if(tookMark && content.text.trim() === ''){
                    const cacheControl = content.cache_control
                    chat.content.splice(i, 1)
                    i--
                    if(cacheControl){
                        // The cache point stays: on the result of the block's last call, else on the block before it.
                        let before = j - 1
                        while(before >= 0 && claudeChat[before].role === 'system'){
                            before--
                        }
                        const holder = lastResult ?? chat.content[i] ?? claudeChat[before]?.content[claudeChat[before].content.length - 1]
                        if(holder){
                            holder.cache_control = cacheControl
                        }
                    }
                }
            }
        }
        if(chat.content.length === 0){
            claudeChat.splice(j, 1)
            j--
        }
    }

    let finalChat:Claude3ExtendedChat[] = claudeChat

    if(aiModel === 'reverse_proxy'){
        finalChat = claudeChat.map((v) => {
            if(v.content.length > 0 && v.content[0].type === 'text'){
                return {
                    role: v.role,
                    content: v.content[0].text
                }
            }
            return v
        })
    }

    console.log(arg.modelInfo.parameters)
    let body = applyParameters({
        model: arg.modelInfo.internalID,
        messages: finalChat,
        system: systemPrompt.trim(),
        max_tokens: maxTokens,
        stream: useStreaming ?? false,
    }, arg.modelInfo.parameters, {
        'thinking_tokens': 'thinking.budget_tokens'
    }, arg.mode, {
        modelId: arg.modelInfo.id,
        temperature: arg.temperatureOverride,
        parameterOverrides: arg.parameterOverrides
    })

    // Handle thinking mode: off, adaptive, or budget
    const thinkingType = resolveClaudeThinkingType(arg.modelInfo.flags, arg.thinkingOverrides?.thinkingType ?? db.thinkingType)

    if(thinkingType === 'off'){
        if(arg.modelInfo.flags.includes(LLMFlags.claudeThinkingOnByDefault) && !arg.modelInfo.flags.includes(LLMFlags.claudeThinkingAlwaysOn)){
            body.thinking = { type: 'disabled' }
        }
        else {
            delete body.thinking
        }
    }
    else if(thinkingType === 'adaptive' && arg.modelInfo.flags.includes(LLMFlags.claudeAdaptiveThinking)){
        // Adaptive thinking mode
        delete body.thinking
        body.thinking = { type: 'adaptive', display: 'summarized' }
        let effort = arg.thinkingOverrides?.adaptiveThinkingEffort ?? db.adaptiveThinkingEffort ?? 'high'
        if(effort === 'xhigh' && !arg.modelInfo.flags.includes(LLMFlags.claudeXHighEffort)){
            effort = 'high'
        }
        body.output_config = { effort }
    }
    else if(body?.thinking?.budget_tokens === 0){
        delete body.thinking
    }
    else if(body?.thinking?.budget_tokens && body?.thinking?.budget_tokens > 0){
        body.thinking.type = 'enabled'
        body.thinking.display = 'summarized'
    }
    else if(body?.thinking?.budget_tokens === null){
        delete body.thinking
    }

    if(systemPrompt === ''){
        delete body.system
    }

    const bedrock = arg.modelInfo.format === LLMFormat.AWSBedrockClaude
    const additionalParams = requestAdditionalParameters(arg)
    const hasCustomAnthropicBeta = additionalParams.some(([key]) => {
        return key.startsWith('header::') && key.slice('header::'.length).toLocaleLowerCase() === 'anthropic-beta'
    })

    if(bedrock && aiModel !== 'reverse_proxy'){
        function getCredentialParts(key:string) {
            const [accessKeyId, secretAccessKey, region] = key.split(":");
          
            if (!accessKeyId || !secretAccessKey || !region) {
              throw new Error(language.errors.bedrockKeyInvalid);
            }
          
            return { accessKeyId, secretAccessKey, region };
        }
        // A preview keeps a referenced key as the reference. The reference is not an AKID:SECRET:region
        // triple, so the preview is signed with it as a stand-in and shows a placeholder region.
        const { accessKeyId, secretAccessKey, region } = (arg.previewBody && isSecretRef(apiKey))
            ? { accessKeyId: apiKey.trim(), secretAccessKey: apiKey.trim(), region: '%REGION%' }
            : getCredentialParts(inPageKey(apiKey)); // SigV4 is signed in the page, so a Node page's deferred token is no key

        const AMZ_HOST = "bedrock-runtime.%REGION%.amazonaws.com";
        const host = AMZ_HOST.replace("%REGION%", region);
        const stream = Boolean(useStreaming);

        // https://docs.claude.com/en/api/claude-on-amazon-bedrock#global-vs-regional-endpoints
        let useGlobal = false;
        
        const datePart = Number(arg.modelInfo.internalID.match(/(\d{8})/)?.[0]);
        const versionMatch = arg.modelInfo.internalID.match(/claude-(?:opus-|sonnet-|haiku-)?(\d+)-(\d+)/);

        if (datePart && !isNaN(datePart)) {
            useGlobal = datePart >= 20250929;
        } else if (versionMatch) {
            const majorVersion = Number(versionMatch[1]);
            const minorVersion = Number(versionMatch[2]);
            useGlobal = (majorVersion > 4) || (majorVersion === 4 && minorVersion >= 5);
        }

        const awsModel = useGlobal 
            ? "global." + arg.modelInfo.internalID 
            : "us." + arg.modelInfo.internalID;

        const url = `https://${host}/model/${awsModel}/invoke${stream ? "-with-response-stream" : ""}`

        let params = {...body}
        params.anthropic_version = "bedrock-2023-05-31"
        delete params.model
        delete params.stream
        if (params.thinking?.type === "enabled" || params.thinking?.type === "adaptive"){
            params.temperature = 1.0
            delete params.top_k
            delete params.top_p
        }

        let bedrockHeaders: Record<string, string> = {
            ["Host"]: host,
            ["Content-Type"]: "application/json",
            ["accept"]: stream ? "application/vnd.amazon.eventstream" : "application/json",
        }

        if(additionalParams.length > 0){
            params = applyAdditionalParameters(params, bedrockHeaders, additionalParams)
        }

        const rq = new HttpRequest({
            method: "POST",
            protocol: "https:",
            hostname: host,
            path: `/model/${awsModel}/invoke${stream ? "-with-response-stream" : ""}`,
            headers: bedrockHeaders,
            body: JSON.stringify(params),
        });
        
        const signer = new SignatureV4({
            sha256: Sha256,
            credentials: { accessKeyId, secretAccessKey },
            region,
            service: "bedrock",
        });
        
        const signed = await signer.sign(rq);

        if(arg.previewBody){
            return {
                type: 'success',
                result: JSON.stringify({
                    url: url,
                    body: params,
                    headers: signed.headers
                })
            }

        }

        if(stream){
            // The body is signed as JSON.stringify(params), which is also what the streaming loop sends.
            return await requestClaudeHTTP(url, signed.headers, params, arg, true)
        }

        const res = await globalFetch(url, {
            method: "POST",
            body: params,
            headers: signed.headers,
            plainFetchForce: true,
            chatId: arg.chatId,
            abortSignal: arg.abortSignal,
            interceptor: 'anthropic_bedrock'
        })

        if(!res.ok){
            return {
                type: 'fail',
                result: JSON.stringify(res.data),
                keyLimited: limitedField(arg, res.status)
            }
        }
        reportMessageUsage(arg, res.data?.usage)
        if(res.data.error){
            return {
                type: 'fail',
                result: JSON.stringify(res.data.error)
            }
        }
        const contents = res?.data?.content
        if(!contents || contents.length === 0){
            return {
                type: 'fail',
                result: JSON.stringify(res.data)
            }
        }
        let resText = ''
        let thinking = false
        for(const content of contents){
            if(content.type === 'text'){
                if(thinking){
                    resText += "</Thoughts>\n\n"
                    thinking = false
                }
                resText += content.text
            }
            if(content.type === 'thinking'){
                if(!thinking){
                    resText += "<Thoughts>\n"
                    thinking = true
                }
                resText += content.thinking ?? ''
            }
            if(content.type === 'redacted_thinking'){
                if(!thinking){
                    resText += "<Thoughts>\n"
                    thinking = true
                }
                resText += '\n{{redacted_thinking}}\n'
            }
        }

        if(thinking){
            resText += "</Thoughts>\n\n"
        }


        if(arg.extractJson && db.jsonSchemaEnabled){
            return {
                type: 'success',
                result: extractJSON(resText, arg.extractJson, {subject: arg.subject}),
                finishReason: finishReasonOf(res.data.stop_reason)
            }
        }
        return {
            type: 'success',
            result: resText,
            finishReason: finishReasonOf(res.data.stop_reason)
        }
    }


    let headers:{
        [key:string]:string
    } = {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "accept": "application/json",
    }

    if(ollamaCloudAnthropic){
        headers["Authorization"] = "Bearer " + apiKey
        delete headers["x-api-key"]
    }

    if(arg.tools && arg.tools.length > 0){
        body.tools = arg.tools.map((v) => {
            return {
                name: v.name,
                description: v.description,
                input_schema: simplifySchema(v.inputSchema)
            }
        })

    }

    if(additionalParams.length > 0){
        body = applyAdditionalParameters(body, headers, additionalParams)
    }

    let betas:string[] = []

    if(body.max_tokens > 8192){
        betas.push('output-128k-2025-02-19')
    }


    if(db.claude1HourCaching){
        betas.push('extended-cache-ttl-2025-04-11')
    }

    if(betas.length > 0 && !hasCustomAnthropicBeta){
        headers['anthropic-beta'] = betas.join(',')
    }

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                url: replacerURL,
                body: body,
                headers: headers
            })
        }
    }

    if(arg.claudeBatched === true && !ollamaCloudAnthropic){
        if(body.stream !== undefined){
            delete body.stream
        }
        return requestClaudeBatch(replacerURL, headers, body, arg)
    }
    
    
    if(db.claudeRetrivalCaching){
        registerClaudeObserver({
            url: replacerURL,
            body: body,
            headers: headers
        })
    }

    return requestClaudeHTTP(replacerURL, headers, body, arg)
}

/** The body of a Messages request. Each tool round appends to `messages` and sends the same object again. */
type ClaudeRequestBody = Record<string, unknown>

interface ClaudeBatchResultMessage {
    content?: ClaudeContentBlock[]
    stop_reason?: string | null
    usage?: unknown
}

type ClaudeBatchOutcome =
    | { type: 'succeeded', message: ClaudeBatchResultMessage }
    | { type: 'canceled' }
    | { type: 'failed', error: Error }

interface ClaudeBatch {
    id: string
    startedAt: number
    request: unknown
    /** Sends the cancel request of this batch, once. */
    cancel: () => void
    /** Stops watching the run's signal, once the batch has its outcome. */
    release: () => void
}

/** The text of the content blocks of a whole message or a batch result. */
function claudeContentText(contents: ClaudeContentBlock[]): string {
    let resText = ''
    let thinking = false
    for(const content of contents){
        if(content.type === 'text'){
            if(thinking){
                resText += "</Thoughts>\n\n"
                thinking = false
            }
            resText += content.text
        }
        if(content.type === 'thinking'){
            if(!thinking){
                resText += "<Thoughts>\n"
                thinking = true
            }
            resText += content.thinking ?? ''
        }
        if(content.type === 'redacted_thinking'){
            if(!thinking){
                resText += "<Thoughts>\n"
                thinking = true
            }
            resText += '\n{{redacted_thinking}}\n'
        }
    }

    if(thinking){
        resText += "</Thoughts>\n\n"
    }
    return resText
}

/** Sends a batched request. The result is a stream, and each tool round of it is a batch of its own. */
async function requestClaudeBatch(replacerURL:string, headers:{[key:string]:string}, body:ClaudeRequestBody, arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const abortSignal = arg.abortSignal
    const batchRequestUrl = replacerURL + '/batches'
    // The batch whose outcome is not known yet.
    let current: ClaudeBatch | null = null

    const watchBatch = (id: string, request: unknown): ClaudeBatch => {
        let cancelSent = false
        const sendCancel = async () => {
            try {
                const cancelInit = {
                    "body": "{}",
                    "method": "POST" as const,
                    "headers": headers,
                    logFetch: false
                }
                // The cancel carries no signal so that it outlives the Stop; a guarded run's
                // cancel must still reach no interceptor, an allowed plugin's included, so it is sent without the kind.
                await fetchNative(replacerURL + `/batches/${id}/cancel`, interceptorsSuppressed(abortSignal)
                    ? cancelInit
                    : { ...cancelInit, "interceptor": 'anthropic_batching_cancel' })
            } catch(e) {
                // ignore cancel request errors
            }
        }
        const cancel = () => {
            if(!cancelSent){
                cancelSent = true
                void sendCancel()
            }
        }
        if(abortSignal?.aborted){
            cancel()
        }
        else{
            abortSignal?.addEventListener('abort', cancel, { once: true })
        }
        return { id, startedAt: Date.now(), request, cancel, release: () => abortSignal?.removeEventListener('abort', cancel) }
    }

    const create = async (): Promise<ClaudeOpened & { status?: number }> => {
        const batchRequestBody = {
            "requests": [{
                "custom_id": v4(),
                "params": body,
            }]
        }

        const resp = await fetchNative(batchRequestUrl, {
            "body": JSON.stringify(batchRequestBody),
            "method": "POST",
            signal: arg.abortSignal,
            headers: headers,
            interceptor: 'anthropic_batching',
            logFetch: false
        })

        if(resp.status !== 200){
            const responseText = await textifyReadableStream(resp.body)
            addFetchLog({
                body: batchRequestBody,
                headers: headers,
                response: responseText,
                success: false,
                url: batchRequestUrl,
                chatId: arg.chatId,
                status: resp.status
            })
            // After a timeout status a batch may exist already, and a repeat could be paid twice.
            return {
                type: 'refused',
                result: responseText,
                repeatable: ![408, 504, 524].includes(resp.status),
                status: resp.status
            }
        }

        const r = (await resp.json())

        if(!r.id){
            addFetchLog({
                body: batchRequestBody,
                headers: headers,
                response: r,
                success: false,
                url: batchRequestUrl,
                chatId: arg.chatId,
                status: resp.status
            })
            return {
                type: 'refused',
                result: language.errors.claudeBatchNoResultsUrl,
                repeatable: false
            }
        }

        addFetchLog({
            body: batchRequestBody,
            headers: headers,
            response: r,
            success: true,
            url: batchRequestUrl,
            chatId: arg.chatId,
            status: resp.status
        })

        current = watchBatch(r.id, batchRequestBody)
        return { type: 'opened' }
    }

    // Waits for the outcome of a batch. It only asks and reads: it runs no tool and touches no stream. It returns
    // undefined once `cancelled` aborts.
    const poll = async (batch: ClaudeBatch, cancelled: AbortSignal): Promise<ClaudeBatchOutcome | undefined> => {
        const statusUrl = replacerURL + `/batches/${batch.id}`
        const resultsUrl = replacerURL + `/batches/${batch.id}/results`
        const BATCH_TIMEOUT = 24 * 60 * 60 * 1000 + 600 * 1000 // 24 hours + 10 minutes
        const log = (url: string, response: unknown, success: boolean, status: number) => {
            addFetchLog({
                body: batch.request,
                headers: headers,
                response: response,
                success: success,
                url: url,
                chatId: arg.chatId,
                status: status
            })
        }

        while(!cancelled.aborted){
            try {
                await unlessCancelled(sleep(3000), cancelled)
                if(cancelled.aborted){
                    break
                }
                if(Date.now() - batch.startedAt > BATCH_TIMEOUT){
                    return { type: 'failed', error: new Error(language.errors.claudeBatchTimeout) }
                }

                const statusRes = await fetchNative(statusUrl, {
                    "method": "GET",
                    "headers": headers,
                    "signal": abortSignal?.aborted ? undefined : abortSignal,
                    "interceptor": 'anthropic_batching_status',
                    logFetch: false
                })
                if(cancelled.aborted){
                    break
                }

                if(statusRes.status !== 200){
                    const statusResponseText = await textifyReadableStream(statusRes.body)
                    log(statusUrl, statusResponseText, false, statusRes.status)
                    return { type: 'failed', error: new Error(statusResponseText) }
                }

                const statusData = await statusRes.json()

                if(statusData.processing_status !== 'ended'){
                    continue
                }

                const batchRes = await fetchNative(resultsUrl, {
                    "method": "GET",
                    "headers": headers,
                    "signal": abortSignal?.aborted ? undefined : abortSignal,
                    "interceptor": 'anthropic_batching_results',
                    logFetch: false
                })

                if(batchRes.status !== 200){
                    const resultResponseText = await textifyReadableStream(batchRes.body)
                    log(resultsUrl, resultResponseText, false, batchRes.status)
                    return { type: 'failed', error: new Error(resultResponseText) }
                }

                //since jsonl
                const batchResultRawText = await batchRes.text()
                const batchTextData = batchResultRawText.split('\n').filter((v) => v.trim() !== ''). map((v) => {
                    try {
                        return JSON.parse(v)
                    } catch (error) {
                        return null
                    }
                }).filter((v) => v !== null)

                for(const batchData of batchTextData){
                    const type = batchData?.result?.type
                    console.log('Claude batch result type:', type)
                    if(batchData?.result?.type === 'succeeded'){
                        log(resultsUrl, batchData, true, batchRes.status)
                        return { type: 'succeeded', message: batchData.result.message }
                    }
                    if(batchData?.result?.type === 'errored'){
                        const batchError = batchData.result.error

                        const message = batchError?.error?.message ?
                        `${batchError.error.type}: ${batchError.error.message}` :
                        JSON.stringify(batchError)

                        log(resultsUrl, batchData, false, batchRes.status)
                        return { type: 'failed', error: new Error(message) }
                    }
                    if(batchData?.result?.type === 'canceled'){
                        log(resultsUrl, batchData, false, batchRes.status)
                        return { type: 'canceled' }
                    }
                    if(batchData?.result?.type === 'expired'){
                        log(resultsUrl, batchData, false, batchRes.status)
                        return { type: 'failed', error: new Error(language.errors.claudeBatchExpired) }
                    }
                }
            } catch (error) {
                console.error('Error while waiting for Claude batch results:', error)
            }
        }
        return undefined
    }

    const source: ClaudeRoundSource = {
        open: create,
        async read(io){
            const batch = current
            if(!batch){
                return { type: 'stopped' }
            }
            const outcome = await unlessCancelled(poll(batch, io.cancelled), io.cancelled)
            if(!outcome || io.cancelled.aborted){
                return { type: 'stopped' }
            }
            batch.release()
            current = null
            if(outcome.type === 'canceled'){
                return { type: 'canceled' }
            }
            if(outcome.type === 'failed'){
                return { type: 'failed', error: outcome.error, text: '' }
            }
            const blocks = outcome.message.content ?? []
            const text = claudeContentText(blocks)
            reportMessageUsage(arg, outcome.message.usage)
            const stopReason = finishReasonOf(outcome.message.stop_reason)
            io.report(text, stopReason)
            const turn: ClaudeTurn = { blocks, invalidInputs: new Map(), ended: true, openToolUse: false }
            return { type: 'done', text, turn, stopReason, verdict: claudeTurnVerdict(turn, stopReason) }
        },
        async retire(){},
        cancel(){
            current?.cancel()
        },
    }

    const first = await create()
    if(first.type === 'refused'){
        return {
            type: 'fail',
            result: first.result,
            ...(first.status === undefined ? {} : { keyLimited: limitedField(arg, first.status) })
        }
    }

    // A batch result is a stream so that a finished reply can still be delivered after the signal aborted, while the
    // reader stays open. A reader that is cancelled gets nothing.
    return {
        type: 'streaming',
        result: claudeRoundStream({ arg, source, messages: body.messages as Claude3ExtendedChat[], runTools: true })
    }
}

/**
 * The rounds of a streamed reply. `first` is the response to the request that was sent already, which `owned` names when
 * a native record holds it.
 */
function claudeStreamSource(options: {
    url: string
    headers: {[key:string]:string}
    body: ClaudeRequestBody
    arg: RequestDataArgumentExtended
    first: Response
    owned: ReturnType<typeof bindOwnedStream>
    eventStreamFrames: boolean
}): ClaudeRoundSource {
    const { url, headers, body, arg, owned } = options
    let reader: ReadableStreamDefaultReader<Uint8Array> = options.first.body.getReader()
    let retired = false
    let retryOverload = () => false
    const parser = createAnthropicStreamReader({
        eventStreamFrames: options.eventStreamFrames,
        raiseErrors: true,
        onUsage: (usage) => arg.usageMeter?.report(usage),
        retryOverload: () => retryOverload(),
    })

    return {
        async open(cause){
            const init = {
                body: JSON.stringify(body),
                headers: headers,
                method: "POST" as const,
                chatId: arg.chatId,
                signal: arg.abortSignal,
            }
            const res = cause === 'follow_up'
                ? await fetchNative(url, { ...init, interceptor: 'anthropic_tool' })
                : await fetchNative(url, { ...init, interceptor: 'anthropic_streaming_retry' })
            if(res.status !== 200){
                return { type: 'refused', result: await textifyReadableStream(res.body), repeatable: true }
            }
            reader = res.body.getReader()
            return { type: 'opened' }
        },
        async read(io){
            retryOverload = io.retryOverload
            parser.reset()
            const current = reader
            try {
                while(!io.stopped()){
                    const {done, value} = await current.read()
                    if(done){
                        break
                    }
                    const fed = parser.feed(value)
                    if(fed === 'overload'){
                        current.cancel().catch(() => {})
                        return { type: 'overload', text: parser.finish() }
                    }
                    if(fed === 'error'){
                        parser.reportUsage()
                        return {
                            type: 'failed',
                            error: new Error(parser.error()),
                            text: parser.finish(),
                            unread: { reader: current, held: owned !== null && !retired },
                        }
                    }
                    io.report(parser.text(), parser.stopReason())
                }
            } catch (error) {
                // A source that errored rejects every later read.
                if(!io.stopped()){
                    parser.reportUsage()
                    return { type: 'failed', error, text: parser.finish() }
                }
            }
            const beforeFinish = parser.text()
            const text = parser.finish()
            if(text !== beforeFinish){
                io.report(text, parser.stopReason())
            }
            parser.reportUsage()
            const turn = parser.turn()
            const stopReason = parser.stopReason()
            return { type: 'done', text, turn, stopReason, verdict: claudeTurnVerdict(turn, stopReason) }
        },
        async retire(){
            if(owned && !retired && !arg.abortSignal?.aborted){
                // The superseded first attempt must not stay `inflight` for a reconcile to place its text over the
                // reply. Later requests are unowned, and the key's announced fact is dropped so the page posts its own
                // notice when the reply really ends.
                await retireOwnedStream(owned.owner.key)
                takeAnnounced([owned.owner.key])
                retired = true
            }
        },
        cancel(){
            reader.cancel().catch(() => {})
        },
    }
}

// One report per response that carries usage outside a stream: a non-stream reply or a batch result.
function reportMessageUsage(arg:RequestDataArgumentExtended, rawUsage:unknown):void{
    try {
        const usage = parseAnthropicUsage(rawUsage)
        if(usage){
            arg.usageMeter?.report(usage)
        }
    } catch (error) {}
}

async function requestClaudeHTTP(replacerURL:string, headers:{[key:string]:string}, body:any, arg:RequestDataArgumentExtended, eventStreamFrames:boolean = false):Promise<requestDataResponse> {
    const db = getDatabase()
    
    if(arg.useStreaming){
        
        const owned = bindOwnedStream(arg, { kind: 'anthropic-stream' })
        // Everything up to the hand-off is covered: a throw here means the page stopped reading the owned request.
        try {
            const res = await fetchNative(replacerURL, {
                body: JSON.stringify(body),
                headers: headers,
                method: "POST",
                chatId: arg.chatId,
                signal: arg.abortSignal,
                interceptor: 'anthropic_streaming',
                nativeReply: owned?.owner,
                pumpProbe: owned?.probe,
            })

            if(res.status !== 200){
                const result = await textifyReadableStream(res.body)
                const keyLimited = limitedField(arg, res.status)
                // The attempt is over and its record is not the reply: it is removed before any retry pushes.
                if(owned && await retireFailedHead(owned.owner.key, owned.probe, res.status)){
                    return { type: 'fail', result, keyLimited, endsTurn: true }
                }
                return { type: 'fail', result, keyLimited }
            }
            const source = claudeStreamSource({ url: replacerURL, headers, body, arg, first: res, owned, eventStreamFrames })
            // Bedrock is never offered tools and signs each body, so it runs no round after the first.
            const stream = claudeRoundStream({ arg, source, messages: body.messages, runTools: !eventStreamFrames })

            return {
                type: 'streaming',
                result: stream
            }
        } catch (error) {
            if(owned){
                endOwnedRead(owned.owner.key)
            }
            throw error
        }

    }

    return requestClaudeUnstreamed(replacerURL, headers, body, arg)
}

/** A reply a chat shows keeps the text written before each tool; any other caller gets only the marks and the last answer. */
function keepsRoundText(arg:RequestDataArgumentExtended):boolean {
    return arg.mainSend === true || arg.shownReply === true || arg.keepToolText === true
}

interface ClaudeRefusal {
    result: string
    failByServerError?: boolean
    keyLimited?: KeyFieldId
}

/**
 * The tool loop of a reply that arrives whole. A refused follow-up is sent again, `requestRetrys` times per round, and
 * one that stays refused fails with `keptText`. A tool runs once: a repeated follow-up sends the same body.
 */
async function requestClaudeUnstreamed(replacerURL:string, headers:{[key:string]:string}, body:ClaudeRequestBody, arg:RequestDataArgumentExtended):Promise<requestDataResponse> {
    const db = getDatabase()
    // The text and remembered calls of the finished tool rounds.
    let kept = ''
    let toolRan = false
    let retries = 0
    // A spent budget keeps the text of the rounds that ran. A Stop's text is noted in `keptRounds` as it grows.
    const ended = (gate: 'aborted' | 'cap'):requestDataResponse => {
        const result = gateResult(gate, arg.toolLoop)
        return gate === 'cap' && toolRan && result.type === 'fail' ? { ...result, keptText: kept } : result
    }

    for(;;){
        const res = await globalFetch(replacerURL, {
            body: body,
            headers: headers,
            method: "POST",
            chatId: arg.chatId,
            interceptor: 'anthropic_http',
            deliverWhileFrozen: true,
            withoutOrigin: true,
            abortSignal: arg.abortSignal
        })

        if(runAborted(arg)){
            return abortedResult()
        }
        if(res.ok){
            reportMessageUsage(arg, res.data?.usage)
        }
        const contents = res.ok ? res.data?.content : undefined
        let refusal:ClaudeRefusal | null = null
        if(!res.ok){
            const stringlified = JSON.stringify(res.data)
            refusal = {
                result: stringlified,
                failByServerError: stringlified?.toLocaleLowerCase()?.includes('overload'),
                keyLimited: limitedField(arg, res.status)
            }
        }
        else if(res.data.error){
            const stringlified = JSON.stringify(res.data.error)
            refusal = {
                result: stringlified,
                failByServerError: stringlified?.toLocaleLowerCase()?.includes('overload')
            }
        }
        // After a tool ran, an answer with no content blocks is a blank reply, as it is for a streamed one.
        else if(!contents || (contents.length === 0 && !toolRan)){
            refusal = { result: JSON.stringify(res.data) }
        }

        if(refusal !== null){
            if(!toolRan){
                return { type: 'fail', ...refusal }
            }
            if(retries >= (db.requestRetrys ?? 0)){
                return { type: 'fail', ...refusal, keptText: kept }
            }
            retries++
            await (arg.abortSignal ? unlessCancelled(sleep(1000), arg.abortSignal) : sleep(1000))
            const gate = toolBlockGate(arg)
            if(gate !== 'go'){
                return ended(gate)
            }
            continue
        }

        if((contents as ClaudeContentBlock[]).some((v) => v.type === 'tool_use')){
            const round = beginToolRound(arg)
            if(round !== 'go'){
                return ended(round)
            }
            toolRan = true

            // Joined as the streamed loop joins its rounds: the round's text, a blank line, then its marks.
            const roundText = claudeContentText(contents)
            // A Stop during the round's first tool keeps the bare text, without the blank line that joins what follows.
            if(arg.keptRounds){
                arg.keptRounds.text = kept + roundText
            }
            kept += roundText
            if(roundText !== '' && !roundText.endsWith('\n\n')){
                kept += '\n\n'
            }

            const messages = body.messages as Claude3ExtendedChat[]
            const answered = await answerToolTurn(arg, messages, contents as ClaudeContentBlock[], {
                stopped: () => runAborted(arg),
                remember: (mark) => {
                    kept += mark
                    if(arg.keptRounds){
                        arg.keptRounds.text = kept
                    }
                    arg.additionalOutput = (arg.additionalOutput ?? '') + mark
                },
            })
            if(answered !== 'go'){
                return ended(answered)
            }

            body.messages = messages
            body.stream = false
            retries = 0
            continue
        }

        const resText = claudeContentText(contents)
        arg.additionalOutput ??= ""
        if(arg.extractJson && db.jsonSchemaEnabled){
            return {
                type: 'success',
                result: arg.additionalOutput + extractJSON(resText, arg.extractJson, {subject: arg.subject}),
                finishReason: finishReasonOf(res.data.stop_reason)
            }
        }
        return {
            type: 'success',
            result: (keepsRoundText(arg) ? kept : arg.additionalOutput) + resText,
            finishReason: finishReasonOf(res.data.stop_reason)
        }
    }
}
