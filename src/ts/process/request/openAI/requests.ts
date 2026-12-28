import { language } from "src/lang"
import { alertError, alertToast } from "src/ts/alert";
import { fillLang } from "src/lang/fill";
import { getDatabase } from "src/ts/storage/database.svelte"
import { LLMFlags, LLMFormat, LLMProvider } from "src/ts/model/modellist"
import { strongBan, tokenizeNum } from "src/ts/tokenizer"
import { getFreeOpenRouterModels } from "src/ts/model/openrouter"
import { addFetchLog, fetchNative, globalFetch, textifyReadableStream } from "src/ts/globalApi.svelte"
import { isNodeServer, isTauri } from "src/ts/platform"
import { simplifySchema } from "src/ts/util"

import { getOpenAIJSONSchema } from "../../templates/jsonSchema"
import { applyChatTemplate } from "../../templates/chatTemplate"
import { supportsInlayImage } from "../../files/inlays"
import { callTool, decodeToolCall, encodeToolCall } from "../../mcp/mcp"
import { imageCallContext, imageDataUrl, imagesCaption, resultImagesOf, type ResultImage } from '../toolResultImages'
import { beginToolRound, capError, endStreamForGate, gateResult, joinParts, keepRound, runAborted, toolBlockGate } from '../toolLoop'
import type { RequestDataArgumentExtended, requestDataResponse, StreamResponseChunk } from '../request'
import { applyAdditionalParameters, applyParameters, getAdditionalParameters, requestAdditionalParameters } from '../shared'

import { buildUserContents } from './chatContents'
import type { OpenAIChatExtra, OpenAIChatFull, ToolCall } from './types'
import { openAIParseContextOf, parseOpenAIChatBody, processOpenAIChatText, type OpenAIChatBody } from './chatBodyParse'
import { openAIChatStreamTransform, serverErrorMessage, type OpenAIChatReceived, type ReceivedToolCall } from './chatStreamTransform'
import { FINISH_REASON_KEY, TOOL_ROUND_KEY } from '../finishReason'
import { bindGrant, bindStreamGrant } from 'src/ts/nativeReply/grant'
import { isAnnouncedFailure, knowledgeOfStamp } from 'src/ts/nativeReply/ownedBody'
import { createStreamProbe, endOwnedRead, retireOwnedStream } from 'src/ts/nativeReply/ownedStream'

import { awaitSourceEnd, getLocalNetworkRequestOptions, type LocalNetworkRequestOptions } from './shared'
import { leaseRequestKey, limitedField, sendArgKey, sendKeyLine, sendPinnedOr } from '../secretKey'
import { inPageKey } from 'src/ts/secretRef'
import { parseOpenAIChatUsage } from '../../../usage/usageParse'
import { wantsStreamUsage } from '../../../usage/streamUsageHosts'
import { applyGPT56ChatCachePoints } from './promptCache'
import { openAIPromptCacheKey, openRouterReasoning, openRouterTakesCacheControl, withCacheControl } from '../providerOptions'
export { requestOpenAIResponseAPI, __testResponsesAPI } from './responses'
function isOfficialOpenAIURL(url: string): boolean {
    try {
        return new URL(url).hostname === 'api.openai.com'
    } catch {
        return false
    }
}

// One report per HTTP response that carries usage; a response without parsable usage reports nothing.
function reportChatUsage(arg:RequestDataArgumentExtended, data:{usage?:unknown}|null|undefined):void{
    try {
        const usage = parseOpenAIChatUsage(data?.usage)
        if(usage){
            arg.usageMeter?.report(usage)
        }
    } catch (error) {}
}

function shouldUseOpenAIFlexProcessing(aiModel: string, url: string, provider: LLMProvider): boolean {
    const isCustomEndpoint = aiModel === 'reverse_proxy' || aiModel.startsWith('xcustom:::')
    return provider === LLMProvider.OpenAI || (isCustomEndpoint && isOfficialOpenAIURL(url))
}

// A tool message holds text only, so the pictures of a round go in one user message after all of its tool messages.
function imageMessage(images:readonly ResultImage[], detail:string):OpenAIChatExtra{
    return {
        role: 'user',
        content: [
            { type: 'text', text: imagesCaption(images) },
            ...images.map((image) => ({ type: 'image_url' as const, image_url: { url: imageDataUrl(image), detail } }))
        ]
    }
}

export async function requestOpenAI(arg:RequestDataArgumentExtended):Promise<requestDataResponse>{
    let formatedChat:OpenAIChatExtra[] = []
    const formated = arg.formated
    const db = getDatabase()
    const aiModel = arg.aiModel

    const processToolCalls = async (text:string, originalMessage:any) => {
        // Split text by tool_call tags and process each segment
        const segments = text.split(/(<tool_call>.*?<\/tool_call>)/gms)
        const processedMessages = []
        // The breakpoint belongs on the last message this one splits into, not on every segment.
        const { cachePoint: originalCachePoint, ...baseOriginalMessage } = originalMessage
        
        let currentContent = ''
        
        for(let i = 0; i < segments.length; i++) {
            const segment = segments[i]
            
            if(segment.match(/<tool_call>(.*?)<\/tool_call>/gms)) {
                // This is a tool call segment
                const toolCallMatch = segment.match(/<tool_call>(.*?)<\/tool_call>/s)
                if(toolCallMatch) {
                    const call = await decodeToolCall(toolCallMatch[1])
                    if(call) {
                        // Create assistant message with accumulated content and this tool call
                        processedMessages.push({
                            ...baseOriginalMessage,
                            role: 'assistant',
                            content: currentContent,
                            tool_calls: [{
                                id: call.call.id,
                                type: 'function',
                                function: {
                                    name: call.call.name,
                                    arguments: call.call.arg
                                }
                            }]
                        })

                        // Add tool response
                        const textContents: string[] = []
                        for (const m of call.response) {
                            if (m.type === 'text') {
                                textContents.push(m.text)
                            }
                        }

                        processedMessages.push({
                            role: 'tool',
                            content: textContents.join('\n'),
                            tool_call_id: call.call.id
                        })

                        // Reset content for next segment
                        currentContent = ''
                    }
                }
            } else {
                // This is regular text content - accumulate it
                currentContent += segment
            }
        }
        
        // If there's remaining content without tool calls, add it as a regular message
        if(currentContent.trim()) {
            processedMessages.push({
                ...baseOriginalMessage,
                role: 'assistant',
                content: currentContent
            })
        }

        if(originalCachePoint && processedMessages.length > 0){
            processedMessages[processedMessages.length - 1].cachePoint = true
        }
        
        return processedMessages
    }
    const leftOutAttachments:string[] = []
    for(let i=0;i<formated.length;i++){
        const m = formated[i]

        // Check if message contains tool calls
        if(m.content && m.content.includes('<tool_call>')) {
            const processedMessages = await processToolCalls(m.content, m)
            formatedChat.push(...processedMessages)
        }
        else if(m.multimodals && m.multimodals.length > 0 && m.role === 'user'){
            let v:OpenAIChatExtra = safeStructuredClone(m)
            const built = buildUserContents(m.multimodals, m.content, db.gptVisionQuality, language.openAIAudioUnnamed)
            leftOutAttachments.push(...built.leftOut)
            v.content = built.contents
            formatedChat.push(v)
        }
        else{
            formatedChat.push(m)
        }
    }
    if(leftOutAttachments.length > 0){
        alertToast(fillLang(language.openAIAudioLeftOut, { names: [...new Set(leftOutAttachments)].join(', ') }))
    }

    let oobaSystemPrompts:string[] = []
    for(let i=0;i<formatedChat.length;i++){
        if(formatedChat[i].role !== 'function'){
            if(!(formatedChat[i].name && formatedChat[i].name.startsWith('example_') && db.newOAIHandle)){
                formatedChat[i].name = undefined
            }
            if(db.newOAIHandle && formatedChat[i].memo && formatedChat[i].memo.startsWith('NewChat')){
                formatedChat[i].content = ''
            }
            if(arg.modelInfo.flags.includes(LLMFlags.deepSeekPrefix) && i === formatedChat.length-1 && formatedChat[i].role === 'assistant'){
                formatedChat[i].prefix = true
            }
            const shouldPreserveReasoning =
                arg.modelInfo.flags.includes(LLMFlags.kimiK3PreservedThinking) ||
                (arg.modelInfo.flags.includes(LLMFlags.deepSeekThinkingInput) && i === formatedChat.length - 1)
            if(shouldPreserveReasoning && formatedChat[i].thoughts && formatedChat[i].thoughts.length > 0 && formatedChat[i].role === 'assistant'){
                formatedChat[i].reasoning_content = formatedChat[i].thoughts.join('\n')
            }
            delete formatedChat[i].memo
            delete formatedChat[i].removable
            delete formatedChat[i].attr
            delete formatedChat[i].multimodals
            delete formatedChat[i].thoughts
            // OpenRouter forwards cache_control to Anthropic models; any other target gets plain text.
            if(formatedChat[i].cachePoint && formatedChat[i].role !== 'tool' && aiModel === 'openrouter' && openRouterTakesCacheControl(db.openrouterRequestModel)){
                formatedChat[i] = withCacheControl(formatedChat[i])
            }
        }
        if(aiModel === 'reverse_proxy' && db.reverseProxyOobaMode && formatedChat[i].role === 'system'){
            const cont = formatedChat[i].content
            if(typeof(cont) === 'string'){
                oobaSystemPrompts.push(cont)
                formatedChat[i].content = ''
            }
        }
    }

    if(oobaSystemPrompts.length > 0){
        formatedChat.push({
            role: 'system',
            content: oobaSystemPrompts.join('\n')
        })
    }


    if(db.newOAIHandle){
        formatedChat = formatedChat.filter(m => {
            return m.content !== '' || (m.multimodals && m.multimodals.length > 0) || m.tool_calls || m.role === 'tool'
        })
    }

    for(let i=0;i<arg.biasString.length;i++){
        const bia = arg.biasString[i]
        if(bia[0].startsWith('[[') && bia[0].endsWith(']]')){
            const num = parseInt(bia[0].replace('[[', '').replace(']]', ''))
            arg.bias[num] = bia[1]
            continue
        }

        if(bia[1] === -101){
            arg.bias = await strongBan(bia[0], arg.bias)
            continue
        }
        const tokens = await tokenizeNum(bia[0])

        for(const token of tokens){
            arg.bias[token] = bia[1]

        }
    }


    let requestModel = (aiModel === 'reverse_proxy' || aiModel === 'openrouter') ? db.proxyRequestModel : aiModel
    let openrouterRequestModel = db.openrouterRequestModel
    if(aiModel === 'reverse_proxy'){
        // A pinned request sends the model the entry gate resolved, which the legacy-name map below must not rewrite from the global one.
        requestModel = arg.connectionPin !== undefined ? arg.modelInfo.internalID : db.customProxyRequestModel
    }
    if(aiModel === 'nanogpt'){
        requestModel = db.nanogptRequestModel
    }

    if(aiModel === 'openrouter' && db.openrouterRequestModel === 'risu/free'){
        // The model list swallows its own failures; resolving here first reports an unusable reference as such.
        // The model list is a bare fetch, so a Node page cannot have the server substitute a reference there.
        inPageKey(await leaseRequestKey(arg, 'openrouterKey'))
        openrouterRequestModel = await getFreeOpenRouterModels()
    }

    if(arg.modelInfo.flags.includes(LLMFlags.DeveloperRole)){
        formatedChat = formatedChat.map((v) => {
            if(v.role === 'system'){
                v.role = 'developer'
            }
            return v
        })
    }

    console.log(formatedChat)
    if(arg.modelInfo.format === LLMFormat.Mistral){
        // The Custom API and a custom model name their own model; a catalog model is named by its id.
        requestModel = aiModel === 'reverse_proxy' || aiModel.startsWith('xcustom:::') ? arg.modelInfo.internalID : aiModel

        let reformatedChat:OpenAIChatExtra[] = []

        for(let i=0;i<formatedChat.length;i++){
            const chat = formatedChat[i]
            if(i === 0){
                if(chat.role === 'user' || chat.role === 'system'){
                    reformatedChat.push({
                        role: chat.role,
                        content: chat.content
                    })
                }
                else{
                    reformatedChat.push({
                        role: 'system',
                        content:  chat.role + ':' + chat.content
                    })
                }
            }
            else{
                const prevChat = reformatedChat[reformatedChat.length-1]
                if(prevChat?.role === chat.role){
                    reformatedChat[reformatedChat.length-1].content += '\n' + chat.content
                    continue
                }
                else if(chat.role === 'system'){
                    if(prevChat?.role === 'user'){
                        reformatedChat[reformatedChat.length-1].content += '\nSystem:' + chat.content
                    }
                    else{
                        reformatedChat.push({
                            role: 'user',
                            content: 'System:' + chat.content
                        })
                    }
                }
                else if(chat.role === 'function'){
                    reformatedChat.push({
                        role: 'user',
                        content: chat.content
                    })
                }
                else{
                    reformatedChat.push({
                        role: chat.role,
                        content: chat.content
                    })
                }
            }
        }

        const requestURL = arg.customURL ?? "https://api.mistral.ai/v1/chat/completions"
        const networkOptions = getLocalNetworkRequestOptions(requestURL, db, false)

        const targs = {
            body: applyParameters({
                model: requestModel,
                messages: reformatedChat,
                safe_prompt: false,
                max_tokens: arg.maxTokens,
            }, ['temperature', 'presence_penalty', 'frequency_penalty', 'top_p'], {}, arg.mode, {
                modelId: arg.modelInfo.id,
                temperature: arg.temperatureOverride,
                parameterOverrides: arg.parameterOverrides
            } ),
            headers: {
                "Authorization": "Bearer " + (arg.key != null ? await sendArgKey(arg) : await sendKeyLine(arg, 'mistralKey')),
            },
            abortSignal: arg.abortSignal,
            chatId: arg.chatId,
            interceptor: 'mistral',
            networkRoute: networkOptions.networkRoute,
            requestTimeoutMs: networkOptions.requestTimeoutMs,
            deliverWhileFrozen: true
        } as const

        if(arg.previewBody){
            return {
                type: 'success',
                result: JSON.stringify({
                    url: requestURL,
                    body: targs.body,
                    headers: targs.headers
                })
            }
        }
    
        const res = await globalFetch(requestURL, targs)

        const dat = res.data as any
        if(res.ok){
            reportChatUsage(arg, dat)
            try {
                const msg:OpenAIChatFull = (dat.choices[0].message)
                return {
                    type: 'success',
                    result: msg.content ?? '',
                    finishReason: dat.choices[0]?.finish_reason
                }
            } catch (error) {                    
                return {
                    type: 'fail',
                    result: (language.errors.httpError + `${JSON.stringify(dat)}`)
                }
            }
        }
        else{
            if(dat.error && dat.error.message){                    
                return {
                    type: 'fail',
                    result: (language.errors.httpError + `${dat.error.message}`),
                    keyLimited: limitedField(arg, res.status)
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
    }

    db.cipherChat = false
    let body:{
        [key:string]:any
    } = ({
        model: aiModel === 'nanogpt' ? db.nanogptRequestModel :
            aiModel === 'openrouter' ? openrouterRequestModel :
            requestModel ===  'gpt35' ? 'gpt-3.5-turbo'
            : requestModel ===  'gpt35_0613' ? 'gpt-3.5-turbo-0613'
            : requestModel ===  'gpt35_16k' ? 'gpt-3.5-turbo-16k'
            : requestModel ===  'gpt35_16k_0613' ? 'gpt-3.5-turbo-16k-0613'
            : requestModel === 'gpt4' ? 'gpt-4'
            : requestModel === 'gpt45' ? 'gpt-4.5-preview'
            : requestModel === 'gpt4_32k' ? 'gpt-4-32k'
            : requestModel === "gpt4_0613" ? 'gpt-4-0613'
            : requestModel === "gpt4_32k_0613" ? 'gpt-4-32k-0613'
            : requestModel === "gpt4_1106" ? 'gpt-4-1106-preview'
            : requestModel === 'gpt4_0125' ? 'gpt-4-0125-preview'
            : requestModel === "gptvi4_1106" ? 'gpt-4-vision-preview'
            : requestModel === "gpt35_0125" ? 'gpt-3.5-turbo-0125'
            : requestModel === "gpt35_1106" ? 'gpt-3.5-turbo-1106'
            : requestModel === 'gpt35_0301' ? 'gpt-3.5-turbo-0301'
            : requestModel === 'gpt4_0314' ? 'gpt-4-0314'
            : requestModel === 'gpt4_turbo_20240409' ? 'gpt-4-turbo-2024-04-09'
            : requestModel === 'gpt4_turbo' ? 'gpt-4-turbo'
            : requestModel === 'gpt4o' ? 'gpt-4o'
            : requestModel === 'gpt4o-2024-05-13' ? 'gpt-4o-2024-05-13'
            : requestModel === 'gpt4om' ? 'gpt-4o-mini'
            : requestModel === 'gpt4om-2024-07-18' ? 'gpt-4o-mini-2024-07-18'
            : requestModel === 'gpt4o-2024-08-06' ? 'gpt-4o-2024-08-06'
            : requestModel === 'gpt4o-2024-11-20' ? 'gpt-4o-2024-11-20'
            : requestModel === 'gpt4o-chatgpt' ? 'chatgpt-4o-latest'
            : requestModel === 'gpt4o1-preview' ? 'o1-preview'
            : requestModel === 'gpt4o1-mini' ? 'o1-mini'
            : arg.modelInfo.internalID ? arg.modelInfo.internalID
            : (!requestModel) ? 'gpt-3.5-turbo'
            : requestModel,
        messages: formatedChat,
        max_tokens: arg.maxTokens,
        logit_bias: arg.bias,
        stream: false,

    })

    body.messages = applyGPT56ChatCachePoints(body.messages, body.model)

    if(Object.keys(body.logit_bias).length === 0){
        delete body.logit_bias
    }

    if(arg.modelInfo.flags.includes(LLMFlags.OAICompletionTokens)){
        body.max_completion_tokens = body.max_tokens
        delete body.max_tokens
    }

    if(db.generationSeed > 0){
        body.seed = db.generationSeed
    }

    if((db.jsonSchemaEnabled || arg.schema) && !arg.noJsonSchema && !arg.modelInfo.flags.includes(LLMFlags.noStructuredOutput)){
        body.response_format = {
            "type": "json_schema",
            "json_schema": getOpenAIJSONSchema(arg.schema, {subject: arg.subject})
        }
    }

    if(db.OAIPrediction){
        body.prediction = {
            type: "content",
            content: db.OAIPrediction
        }
    }

    if(aiModel === 'openrouter'){
        if(db.openrouterFallback){
            body.route = "fallback"
        }
        body.transforms = db.openrouterMiddleOut ? ['middle-out'] : []

        if(db.openrouterProvider){
            const provider: typeof db.openrouterProvider = {} as typeof db.openrouterProvider;
            if (db.openrouterProvider.order?.length) {
                provider.order = db.openrouterProvider.order;
            }
            if (db.openrouterProvider.only?.length) {
                provider.only = db.openrouterProvider.only;
            }
            if (db.openrouterProvider.ignore?.length) {
                provider.ignore = db.openrouterProvider.ignore;
            }
            if (Object.keys(provider).length) {
                body.provider = provider;
            }
        }

        if(db.useInstructPrompt){
            delete body.messages
            const prompt = applyChatTemplate(formated, { subject: arg.subject, plain: arg.plainReply })
            body.prompt = prompt
        }
    }

    body = applyParameters(
        body,
        arg.modelInfo.parameters,
        {},
        arg.mode,
        {
            modelId: arg.modelInfo.id,
            temperature: arg.temperatureOverride,
            parameterOverrides: arg.parameterOverrides
        }
    )

    if(aiModel === 'openrouter'){
        // The slider's effort goes out as the documented reasoning object, and only for model families that take one.
        const effort = body.reasoning_effort
        delete body.reasoning_effort
        const reasoning = openRouterReasoning(openrouterRequestModel, effort)
        if(reasoning){
            body.reasoning = reasoning
        }
    }

    if(arg.modelInfo.flags.includes(LLMFlags.deepSeekThinkingToggle)){
        if((arg.thinkingOverrides?.deepseekThinking ?? db.deepseekThinkingType) === 'enabled'){
            body.thinking = { type: 'enabled' }
            body.reasoning_effort = db.deepseekReasoningEffort ?? 'high'
            delete body.temperature
            delete body.top_p
            delete body.frequency_penalty
            delete body.presence_penalty
        }
        else{
            body.thinking = { type: 'disabled' }
        }
    }

    if(arg.tools && arg.tools.length > 0){
        body.tools = arg.tools.map(tool => {
            return {
                type: 'function',
                function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: simplifySchema(tool.inputSchema),
                }
            }
        })
    }

    if(aiModel === 'reverse_proxy' && db.reverseProxyOobaMode){
        const OobaBodyTemplate = db.reverseProxyOobaArgs

        const keys = Object.keys(OobaBodyTemplate)
        for(const key of keys){
            if(OobaBodyTemplate[key] !== undefined && OobaBodyTemplate[key] !== null){
                body[key] = OobaBodyTemplate[key]
            }
        }

    }

    if(supportsInlayImage()){
        // inlay models doesn't support logit_bias
        // OpenAI's gpt based llm model supports both logit_bias and inlay image
        if(!(
            aiModel.startsWith('gpt') || 
            (aiModel == 'reverse_proxy' && (
                db.proxyRequestModel?.startsWith('gpt') ||
                (db.proxyRequestModel === 'custom' && db.customProxyRequestModel.startsWith('gpt'))
            )))){
            delete body.logit_bias
        }
    }

    let replacerURL = aiModel === 'nanogpt' ? (db.nanogptUseSubscriptionEndpoint ? 'https://nano-gpt.com/api/subscription/v1/chat/completions' : 'https://nano-gpt.com/api/v1/chat/completions') :
        aiModel === 'openrouter' ? "https://openrouter.ai/api/v1/chat/completions" :
        (arg.customURL) ?? ('https://api.openai.com/v1/chat/completions')

    if(arg.modelInfo?.endpoint){
        replacerURL = arg.modelInfo.endpoint
    }

    let risuIdentify = false
    if(replacerURL.startsWith("risu::")){
        risuIdentify = true
        replacerURL = replacerURL.replace("risu::", '')
    }

    if(aiModel === 'reverse_proxy' && db.autofillRequestUrl){
        if(replacerURL.endsWith('v1')){
            replacerURL += '/chat/completions'
        }
        else if(replacerURL.endsWith('v1/')){
            replacerURL += 'chat/completions'
        }
        else if(!(replacerURL.endsWith('completions') || replacerURL.endsWith('completions/'))){
            if(replacerURL.endsWith('/')){
                replacerURL += 'v1/chat/completions'
            }
            else{
                replacerURL += '/v1/chat/completions'
            }
        }
    }

    if(db.openAIFlexProcessing && shouldUseOpenAIFlexProcessing(aiModel, replacerURL, arg.modelInfo.provider)){
        body.service_tier = 'flex'
    }

    // The field is chosen first and only the chosen one is resolved, so an unset reference in a
    // field this model does not use cannot fail the request.
    const chosenKey = await sendPinnedOr(arg, async () => arg.modelInfo?.keyIdentifier
        ? await sendKeyLine(arg, `OaiCompAPIKeys:${arg.modelInfo.keyIdentifier}`)
        : (arg.key != null
            ? await sendArgKey(arg)
            : await sendKeyLine(arg, aiModel === 'nanogpt' ? 'nanogptKey' : aiModel === 'reverse_proxy' ?  'proxyKey' : (aiModel === 'openrouter' ? 'openrouterKey' : 'openAIKey'))))
    let headers = {
        "Authorization": "Bearer " + chosenKey,
        "Content-Type": "application/json"
    }
    if(aiModel === 'openrouter'){
        headers["X-Title"] = 'RisuTanium'
        headers["HTTP-Referer"] = 'https://github.com/yor42/RisuTanium'
    }
    if(aiModel === 'nanogpt' && db.nanogptProvider){
        headers["X-Provider"] = db.nanogptProvider
    }
    if(risuIdentify){
        headers["X-Proxy-Risu"] = 'RisuAI'
    }
    if(arg.multiGen){
        // Check if tools are enabled - multiGen with tools is not supported
        if(arg.tools && arg.tools.length > 0){
            return {
                type: 'fail',
                result: language.errors.multiGenWithTools
            }
        }
        body.n = db.genTime
    }
    
    // Set before the additional parameters, so a user parameter overrides it.
    const cacheKey = openAIPromptCacheKey(replacerURL, arg.subject?.origin)
    if(cacheKey){
        body.prompt_cache_key = cacheKey
    }
    if(arg.useStreaming && wantsStreamUsage(replacerURL)){
        body.stream_options = { include_usage: true }
    }
    body = applyAdditionalParameters(body, headers, requestAdditionalParameters(arg))

    // Some aux flows are intentionally non-streaming (e.g. memory/translate).
    // If custom Additional Parameters contains stream=true, force non-stream mode back.
    if(!arg.useStreaming){
        body.stream = false
    }

    const localNetworkOptions = getLocalNetworkRequestOptions(replacerURL, db, false)
    const streamingLocalNetworkOptions = getLocalNetworkRequestOptions(replacerURL, db, true)

    if(arg.useStreaming){
        body.stream = true
        let urlHost = new URL(replacerURL).host
        if(urlHost.includes("localhost") || urlHost.includes("172.0.0.1") || urlHost.includes("0.0.0.0")){
            if(!isTauri && !isNodeServer){
                return {
                    type: 'fail',
                    result: language.errors.localStreamingBlocked,
                }
            }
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
        // One rule for the stored blob and the live read: the record is replayed exactly as this request reads it.
        const rule = openAIParseContextOf(arg, db)
        const owner = bindStreamGrant(arg.nativeReplyGrant, arg.chatId, {
            kind: 'openai-chat-stream',
            deepSeekThinkingOutput: rule.deepSeekThinkingOutput,
            extractJson: rule.extractJson,
            jsonSchema: rule.jsonSchema,
            multiGen: rule.multiGen,
        }, { modelKey: arg.replyUsageModelKey ?? '', inputEstimate: arg.usageInputEstimate })
        const probe = owner ? createStreamProbe(owner.key) : undefined
        if(owner){
            // Stop and a chat delete reach the request through this signal, also before the consumer pushes.
            arg.abortSignal?.addEventListener('abort', () => endOwnedRead(owner.key), { once: true })
        }
        // Everything up to the hand-off is covered: a throw here means the page stopped reading the owned request.
        try {
            const da = await fetchNative(replacerURL, {
                body: JSON.stringify(body),
                method: "POST",
                headers: headers,
                signal: arg.abortSignal,
                chatId: arg.chatId,
                interceptor: 'openai_streaming',
                networkRoute: streamingLocalNetworkOptions.networkRoute,
                requestTimeoutMs: streamingLocalNetworkOptions.requestTimeoutMs,
                nativeReply: owner,
                pumpProbe: probe,
            })

            const failedHead = async (extra: { keyLimited?: ReturnType<typeof limitedField> }): Promise<requestDataResponse> => {
                const text = await textifyReadableStream(da.body)
                const result = reportsServerAnswers(arg, replacerURL) ? serverAnswerText(text, da.status) : text
                if(!owner){
                    return { type: "fail", result, ...extra }
                }
                // The attempt is over and its record is not the reply: it is removed before any retry pushes.
                await retireOwnedStream(owner.key)
                const stamp = probe?.stamp ?? null
                if(stamp !== null && isAnnouncedFailure(stamp, knowledgeOfStamp(stamp, da.status))){
                    return { type: "fail", result, ...extra, endsTurn: true }
                }
                return { type: "fail", result, ...extra }
            }

            if(da.status !== 200){
                return await failedHead({ keyLimited: limitedField(arg, da.status) })
            }

            if (!da.headers.get('Content-Type').includes('text/event-stream')){
                return await failedHead({})
            }

            addFetchLog({
                body: body,
                response: "Streaming",
                success: true,
                url: replacerURL,
                status: da.status,
            })

            const first = readRound(rule, arg)

            // An owned source is left open by a server error, so that the reply waits for its record to close.
            const piped = da.body.pipeTo(first.transtream.writable, { preventCancel: Boolean(owner) }).catch(() => {})
            const endSource = owner
                ? (cancelled:AbortSignal) => piped.then(() => awaitSourceEnd(da.body, [cancelled, arg.abortSignal]))
                : undefined

            return {
                type: 'streaming',
                result: wrapToolStream(first.transtream.readable, body, headers, replacerURL, arg, first.serverError, first.received, streamingLocalNetworkOptions, owner?.key, endSource)
            }
        } catch (error) {
            if(owner){
                endOwnedRead(owner.key)
            }
            throw error
        }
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

    return requestHTTPOpenAI(replacerURL, body, headers, arg, localNetworkOptions)

}

export async function requestHTTPOpenAI(
    replacerURL:string,
    body:any,
    headers:Record<string,string>,
    arg:RequestDataArgumentExtended,
    networkOptions: LocalNetworkRequestOptions = {}
):Promise<requestDataResponse>{
    
    const db = getDatabase()
    const parseContext = openAIParseContextOf(arg, db)
    // An owned request keeps its reply in a record the next launch can read; a body preview sends nothing.
    const nativeReply = arg.previewBody ? null : bindGrant(arg.nativeReplyGrant, parseContext)
    const res = await globalFetch(replacerURL, {
        body: body,
        headers: headers,
        abortSignal: arg.abortSignal,
        chatId: arg.chatId,
        interceptor: 'openai_basic',
        networkRoute: networkOptions.networkRoute,
        requestTimeoutMs: networkOptions.requestTimeoutMs,
        deliverWhileFrozen: true,
        nativeReply,
    })

    function processTextResponse(dat: OpenAIChatBody):string{
        return processOpenAIChatText(dat, parseContext, arg.subject)
    }

    const dat = res.data as any

    // An announced failure ends the turn: the reply's own record has told the person already.
    if(res.nativeFinal && !res.ok){
        return {
            type: 'fail',
            result: (language.errors.httpError + `${dat?.error?.message ?? JSON.stringify(res.data)}`),
            endsTurn: true,
        }
    }

    if(res.ok){
        reportChatUsage(arg, dat)
        try {
            // Collect all tool_calls from all choices
            let allToolCalls: ToolCall[] = []
            if(dat.choices) {
                for(const choice of dat.choices) {
                    if(choice.message?.tool_calls && choice.message.tool_calls.length > 0) {
                        allToolCalls = allToolCalls.concat(choice.message.tool_calls)
                    }
                }
            }
            
            // Replace choices[0].message.tool_calls with all collected tool calls
            if(dat.choices?.[0]?.message && allToolCalls.length > 0) {
                dat.choices[0].message.tool_calls = allToolCalls
            }

            if(dat.choices?.[0]?.message?.tool_calls && dat.choices[0].message.tool_calls.length > 0){
                const toolCalls = dat.choices[0].message.tool_calls as ToolCall[]

                const round = beginToolRound(arg)
                if(round !== 'go'){
                    return gateResult(round, arg.toolLoop)
                }

                const messages = body.messages as OpenAIChatExtra[]

                messages.push(dat.choices[0].message)

                // Read once, before the content below is emptied. A JSON extraction over a null content gives null.
                const roundText = processTextResponse(dat) ?? ''
                const keepMarks = keepRound(arg, roundText, !!db.simplifiedToolUse)

                // Remove the last message content if simplifiedToolUse is enabled
                if(db.simplifiedToolUse && messages[messages.length - 1].content) {
                    messages[messages.length - 1].content = ''
                }
                
                const callCodes: string[] = []
                const callImages: ResultImage[] = []

                for(const toolCall of toolCalls){
                    const blockGate = toolBlockGate(arg)
                    if(blockGate !== 'go'){
                        return gateResult(blockGate, arg.toolLoop)
                    }
                    if(!toolCall.function || !toolCall.function.name || toolCall.function.arguments === undefined || toolCall.function.arguments === null){
                        continue
                    }
                    try {
                        const functionArgs = toolCall.function.arguments ? JSON.parse(toolCall.function.arguments) : {}
                        if(arg.tools && arg.tools.length > 0){
                            const tool = arg.tools.find(t => t.name === toolCall.function.name)
                            if(!tool){
                                messages.push({
                                    role:'tool',
                                    content: 'No tool found with name: ' + toolCall.function.name,
                                    tool_call_id: toolCall.id
                                })
                            }
                            else{
                                const parsed = functionArgs
                                const used = await callTool(tool.name, parsed, {subject: arg.subject, mcpURL: tool.mcpURL, toolLoop: arg.toolLoop, ...imageCallContext(arg.modelInfo)})
                                const x = used.filter(m => m.type === 'text')
                                if(x.length > 0){
                                    messages.push({
                                        role: 'tool',
                                        content: x[0].text,
                                        tool_call_id: toolCall.id
                                    })
                                    callImages.push(...resultImagesOf(used))
                                    // A call the Stop overtook is not remembered.
                                    if(arg.rememberToolUsage && !runAborted(arg)){
                                        callCodes.push(await encodeToolCall({
                                            call: {
                                                id: toolCall.id,
                                                name: toolCall.function.name,
                                                arg: toolCall.function.arguments
                                            },
                                            response: x
                                        }))
                                        keepMarks(callCodes.join('\n\n'))
                                    }
                                }
                                else{
                                    messages.push({
                                        role: 'tool',
                                        content: 'Tool call failed with no text response',
                                        tool_call_id: toolCall.id
                                    })
                                }
                            }
                        }
                    } catch (error) {
                        messages.push({
                            role: 'tool',
                            content: 'Tool call failed with error: ' + error,
                            tool_call_id: toolCall.id
                        })
                    }
                }                
                
                if(callImages.length > 0){
                    messages.push(imageMessage(callImages, db.gptVisionQuality))
                }

                body.messages = messages

                // Send the next request recursively
                let resRec
                let attempt = 0
                
                do {
                    // The first attempt is also the gate before the follow-up request itself.
                    if (toolBlockGate(arg) !== 'go') {
                        break
                    }
                    attempt++
                    resRec = await requestHTTPOpenAI(replacerURL, body, headers, arg, networkOptions)

                    if (resRec.type != 'fail' || resRec.endsTurn) {
                        break
                    }
                } while (attempt <= db.requestRetrys) // Retry up to db.requestRetrys times

                // A Stop that landed during the last attempt, or a spent budget, must not reach the alert below.
                const afterRetries = toolBlockGate(arg)
                if(afterRetries !== 'go'){
                    return gateResult(afterRetries, arg.toolLoop)
                }
                if(resRec.type === 'fail' && resRec.endsTurn){
                    return resRec
                }

                const callCode = callCodes.join('\n\n')

                // Combine the tool call results with the main response (does not include text response if simplifiedToolUse is enabled)
                const result = joinParts(db.simplifiedToolUse ? '' : roundText, callCode)
                        
                if(resRec.type === 'fail') {
                    alertError(`Failed to fetch model response after tool execution`)
                    return {
                        type: 'success',
                        result: result
                    }
                } else if(resRec.type === 'success') {
                    return {
                        type: 'success',
                        result: joinParts(result, resRec.result)
                    }
                }
                        
                return resRec
            }
                    
            return parseOpenAIChatBody(dat, parseContext, arg.subject)

        } catch (error) {                    
            return {
                type: 'fail',
                result: (language.errors.httpError + `${JSON.stringify(dat)}`)
            }
        }
    }
    
    if(dat.error && dat.error.message){
        return {
            type: 'fail',
            result: (language.errors.httpError + `${dat.error.message}`),
            keyLimited: limitedField(arg, res.status)
        }
    }

    return {
        type: 'fail',
        keyLimited: limitedField(arg, res.status),
        result: (language.errors.httpError + `${JSON.stringify(res.data)}`)
    }
}

export async function requestOpenAILegacyInstruct(arg:RequestDataArgumentExtended):Promise<requestDataResponse>{
    const formated = arg.formated
    const db = getDatabase()
    const maxTokens = arg.maxTokens
    const temperature = arg.temperature
    const prompt = formated.filter(m => m.content?.trim()).map(m => {
        let author = '';

        if(m.role == 'system'){
            m.content = m.content.trim();
        }

        console.log(m.role +":"+m.content);
        switch (m.role) {
            case 'user': author = 'User'; break;
            case 'assistant': author = 'Assistant'; break;
            case 'system': author = 'Instruction'; break;
            default: author = m.role; break;
        }

        return `\n## ${author}\n${m.content.trim()}`;
        //return `\n\n${author}: ${m.content.trim()}`;
    }).join("") + `\n## Response\n`;

    if(arg.previewBody){
        return {
            type: 'success',
            result: JSON.stringify({
                error: "This model is not supported in preview mode"
            })
        }
    }

    let body:any = {
        model: "gpt-3.5-turbo-instruct",
        prompt: prompt,
        max_tokens: maxTokens,
        temperature: temperature,
        top_p: 1,
        stop:["User:"," User:", "user:", " user:"],
        presence_penalty: arg.PresensePenalty || (db.PresensePenalty / 100),
        frequency_penalty: arg.frequencyPenalty || (db.frequencyPenalty / 100),
    }

    let headers:any = {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + (arg.key != null ? await sendArgKey(arg) : await sendKeyLine(arg, 'openAIKey'))
    }

    body = applyAdditionalParameters(body, headers, getAdditionalParameters(arg.aiModel))

    const response = await globalFetch(arg.customURL ?? "https://api.openai.com/v1/completions", {
        body: body,
        headers: headers,
        chatId: arg.chatId,
        abortSignal: arg.abortSignal,
        deliverWhileFrozen: true
    });

    if(!response.ok){
        return {
            type: 'fail',
            result: (language.errors.httpError + `${JSON.stringify(response.data)}`),
            keyLimited: limitedField(arg, response.status)
        }
    }
    const text:string = response.data.choices[0].text
    return {
        type: 'success',
        result: text.replace(/##\n/g, '')
    }
    
}

// Whether this request's server answers are read for their message: a live run on OpenAI's own host, or one that
// offers tools on any host.
function reportsServerAnswers(arg:RequestDataArgumentExtended, url:string):boolean {
    return arg.liveRunStream === true && (isOfficialOpenAIURL(url) || (arg.tools?.length ?? 0) > 0)
}

// The text of a refused answer: the server error of a JSON body, else the raw body, else the status.
function serverAnswerText(body:string, status:number):string {
    let message:string|null = null
    try {
        message = serverErrorMessage(JSON.parse(body))
    } catch (error) {}
    return language.errors.httpError + (message ?? (body || `HTTP ${status}`))
}

// The read of one round: the transform, the server error it met, if any, and what the server sent, which a follow-up
// sends back. Without `collect` that stays empty.
function readRound(rule:Parameters<typeof openAIChatStreamTransform>[0], arg:RequestDataArgumentExtended, collect = true){
    let serverError:string|null = null
    const received:OpenAIChatReceived = {}
    const transtream = openAIChatStreamTransform(rule, {
        subject: arg.subject,
        onUsage: (usage) => arg.usageMeter?.report(usage),
        onServerError: (message) => { serverError = message },
        received: collect ? received : undefined,
    })
    return { transtream, serverError: () => serverError, received }
}

// The live read of a stream: the shared transform with the rule and the io this request holds. A replay of a recovered
// record calls `openAIChatStreamTransform` with the rule stored in its blob instead.
function getTranStream(arg:RequestDataArgumentExtended):TransformStream<Uint8Array, StreamResponseChunk> {
    return readRound(openAIParseContextOf(arg, getDatabase()), arg, false).transtream
}

export const __testOpenAIChatStream = { getTranStream }

/**
 * The reply of a streamed request, with the tool rounds it asks for. The loop runs without waiting for a reader.
 * `cancel()` ends it: nothing more is emitted, no further tool or request starts, and the returned promise settles
 * after the running call has ended, without rejecting. An owned stream only stops emitting; its source is left to the
 * owned read. A failure is raised only once the queued text has been taken, so the text is never lost. After a server
 * error of the first round, `endFirstSource` ends an owned source before the failure is raised; a cancel during that
 * wait ends the source too.
 */
function wrapToolStream(
    stream: ReadableStream<StreamResponseChunk>,
    body:any,
    headers:Record<string,string>,
    replacerURL:string,
    arg:RequestDataArgumentExtended,
    firstServerError:() => string|null,
    firstReceived:OpenAIChatReceived,
    networkOptions: LocalNetworkRequestOptions = {},
    ownedKey?: string,
    endFirstSource?: (cancelled:AbortSignal) => Promise<void>
):ReadableStream<StreamResponseChunk> {
    let cancelled = false
    const cancelling = new AbortController()
    let reader = stream.getReader()
    // What a cancel ends: the stream being read, or a refused follow-up's body.
    let source:{ cancel():Promise<void> } = reader
    let wake = () => {}
    let running:Promise<void> = Promise.resolve()

    const fail = async (controller:ReadableStreamDefaultController<StreamResponseChunk>, error:unknown) => {
        // An error drops every queued chunk, so it waits until the reader has taken them all.
        while(!cancelled && (controller.desiredSize ?? 1) <= 0){
            await new Promise<void>((resolve) => { wake = resolve })
        }
        if(!cancelled){
            controller.error(error)
        }
    }

    const run = async (controller:ReadableStreamDefaultController<StreamResponseChunk>) => {
        const db = getDatabase()
        let serverError = firstServerError
        let received = firstReceived
        // Only the first round's request is owned.
        let endSource = endFirstSource
        let prefix = ''
        let lastValue:StreamResponseChunk|undefined
        // A tool round is running or its next text has not come: chunks carry the round mark. Only a live run sets it.
        let marked = false

        const endForGate = (gate:'aborted'|'cap') => gate === 'cap' ? fail(controller, capError(arg.toolLoop)) : endStreamForGate(controller, gate)

        const readRefused = async (response:Response) => {
            const bodyReader = response.body?.getReader()
            if(!bodyReader){
                return ''
            }
            source = bodyReader
            const decoder = new TextDecoder()
            let text = ''
            try {
                // A reader loop, not Response.text(): it goes on while the page is hidden and frozen.
                while(!cancelled){
                    const { done, value } = await bodyReader.read()
                    if(done){
                        break
                    }
                    text += decoder.decode(value, { stream: true })
                }
            } catch (error) {}
            return text + decoder.decode()
        }

        while(true){
            let {done, value} = await reader.read()
            if(cancelled){
                return
            }

            let content = value?.['0'] || ''
            if(done){
                const failure = serverError()
                if(failure !== null){
                    await endSource?.(cancelling.signal)
                    return fail(controller, new Error(language.errors.httpError + failure))
                }
                value = lastValue ?? {'0': ''}
                content = value?.['0'] || ''

                // A call without a name is not sent back, so it gets no answer either.
                const sentBack = received.round
                const toolCalls = Object.values<ReceivedToolCall>(sentBack?.calls ?? {}).filter((call):call is ReceivedToolCall & { name:string } => Boolean(call.name))
                if(toolCalls.length > 0){
                    if(ownedKey !== undefined){
                        // Round 1's request has ended and its record is not the reply: it is removed before the follow-up.
                        await retireOwnedStream(ownedKey)
                        if(cancelled){
                            return
                        }
                    }
                    arg.usageMeter?.trail?.noteToolRound(content + toolCalls.map(call => call.name + call.args).join(''))
                    const round = beginToolRound(arg)
                    if(round !== 'go'){
                        return endForGate(round)
                    }
                    if(arg.liveRunStream){
                        marked = true
                        controller.enqueue({"0": prefix + content, [TOOL_ROUND_KEY]: '1'})
                    }
                    const messages = body.messages as OpenAIChatExtra[]
                    // The arguments sent back are always valid JSON: empty ones are {}, and broken ones are {} and not run.
                    const prepared = toolCalls.map(call => {
                        const text = call.args.trim() === '' ? '{}' : call.args
                        // A server that sent no id gets null back.
                        const sent = { id: call.id as string, name: call.name, received: call.args, extras: call.extras, functionExtras: call.functionExtras }
                        try {
                            return { ...sent, args: text, parsed: JSON.parse(text), valid: true }
                        } catch (error) {
                            return { ...sent, args: '{}', parsed: null, valid: false }
                        }
                    })

                    // The message goes back as the server sent it: the raw text, each thought member in the field it came
                    // in, and the extra members of each call. A server gets no field it did not send first.
                    const assistantMessage: OpenAIChatExtra = {
                        role: 'assistant',
                        content: (db.simplifiedToolUse ? '' : sentBack?.content ?? ''),
                        tool_calls: prepared.map(call => ({
                            id: call.id,
                            type: 'function',
                            function: {
                                name: call.name,
                                arguments: call.args,
                                ...call.functionExtras
                            },
                            ...call.extras
                        }))
                    }
                    if(sentBack?.reasoning_content !== undefined){
                        assistantMessage.reasoning_content = sentBack.reasoning_content
                    }
                    if(sentBack?.reasoning !== undefined){
                        assistantMessage.reasoning = sentBack.reasoning
                    }
                    if(sentBack?.reasoning_details !== undefined){
                        assistantMessage.reasoning_details = sentBack.reasoning_details
                    }

                    messages.push(assistantMessage)

                    const callCodes: string[] = []
                    const answers: string[] = []
                    const callImages: ResultImage[] = []

                    for(const call of prepared){
                        if(cancelled){
                            return
                        }
                        const blockGate = toolBlockGate(arg)
                        if(blockGate !== 'go'){
                            return endForGate(blockGate)
                        }
                        let answer:string
                        let response:Awaited<ReturnType<typeof callTool>>|null = null
                        try {
                            const tool = arg.tools?.find(t => t.name === call.name)
                            if(!call.valid){
                                answer = 'Tool call failed: the arguments are not valid JSON: ' + call.received
                            }
                            else if(!tool){
                                answer = 'No tool found with name: ' + call.name
                            }
                            else{
                                const used = await callTool(tool.name, call.parsed, {subject: arg.subject, mcpURL: tool.mcpURL, toolLoop: arg.toolLoop, ...imageCallContext(arg.modelInfo)})
                                const x = used.filter(m => m.type === 'text')
                                if(x.length > 0){
                                    answer = x[0].text
                                    response = x
                                    callImages.push(...resultImagesOf(used))
                                }
                                else{
                                    answer = 'Tool call failed with no text response'
                                }
                            }
                        } catch (error) {
                            answer = 'Tool call failed with error: ' + error
                        }
                        if(cancelled){
                            return
                        }
                        messages.push({
                            role: 'tool',
                            content: answer,
                            tool_call_id: call.id
                        })
                        answers.push(answer)
                        if(response && arg.rememberToolUsage){
                            try {
                                callCodes.push(await encodeToolCall({
                                    call: {
                                        id: call.id,
                                        name: call.name,
                                        arg: call.args
                                    },
                                    response: response
                                }))
                                if(!cancelled){
                                    // Sent now, before the next call starts: a Stop drops whatever is sent later. It keeps
                                    // the round's text, which is on screen, also with simplified tool usage.
                                    const soFar = prefix + (content ? content + '\n\n' : '') + callCodes.join('\n\n')
                                    controller.enqueue(marked ? {"0": soFar, [TOOL_ROUND_KEY]: '1'} : {"0": soFar})
                                }
                            } catch (error) {
                                // Only the remembered mark is lost: the call already has its answer.
                                console.error(error)
                            }
                        }
                    }
                    if(cancelled){
                        return
                    }

                    if(callImages.length > 0){
                        messages.push(imageMessage(callImages, db.gptVisionQuality))
                    }

                    body.messages = messages

                    const reportsRefusal = reportsServerAnswers(arg, replacerURL)
                    let resRec
                    let attempt = 0
                    let errorFlag = true
                    let refusal = ''

                    do {
                        // The first attempt is also the gate before the follow-up request itself.
                        if(cancelled){
                            return
                        }
                        if(toolBlockGate(arg) !== 'go'){
                            break
                        }
                        attempt++
                        resRec = await fetchNative(replacerURL, {
                            body: JSON.stringify(body),
                            method: "POST",
                            headers: headers,
                            signal: arg.abortSignal,
                            chatId: arg.chatId,
                            interceptor: 'openai_tool',
                            networkRoute: networkOptions.networkRoute,
                            requestTimeoutMs: networkOptions.requestTimeoutMs
                        })
                        if(cancelled){
                            resRec.body?.cancel().catch(() => {})
                            return
                        }

                        if(resRec.status == 200 && resRec.headers.get('Content-Type').includes('text/event-stream')) {
                            addFetchLog({
                                body: body,
                                response: "Streaming",
                                success: true,
                                url: replacerURL,
                                status: resRec.status,
                            })

                            errorFlag = false
                            break
                        }
                        if(reportsRefusal){
                            refusal = await readRefused(resRec)
                        }
                    } while (attempt <= db.requestRetrys) // Retry up to db.requestRetrys times

                    if(cancelled){
                        return
                    }
                    // A Stop that landed during the last attempt, or a spent budget, must not reach the alert below.
                    const afterRetries = toolBlockGate(arg)
                    if(afterRetries !== 'go'){
                        return endForGate(afterRetries)
                    }

                    if(errorFlag){
                        if(reportsRefusal){
                            return fail(controller, new Error(serverAnswerText(refusal, resRec.status)))
                        }
                        alertError(`Failed to fetch model response after tool execution`)
                        return controller.close()
                    }

                    const next = readRound(openAIParseContextOf(arg, getDatabase()), arg)
                    resRec.body.pipeTo(next.transtream.writable).catch(() => {})

                    reader = next.transtream.readable.getReader()
                    source = reader
                    serverError = next.serverError
                    received = next.received
                    endSource = undefined
                    // A follow-up stream that yields no chunk must end the reply, not replay this round's calls.
                    lastValue = undefined

                    const roundText = db.simplifiedToolUse ? '' : content
                    if(arg.liveRunStream){
                        // Text already shown stays as it is: each part is followed by one blank line.
                        for(const part of [roundText, callCodes.join('\n\n')]){
                            if(part){
                                prefix += part + '\n\n'
                            }
                        }
                    }
                    else{
                        prefix += (roundText ? roundText + '\n\n' : '') + callCodes.join('\n\n')
                    }
                    arg.usageMeter?.trail?.noteFollowUp(answers, prefix.length)
                    controller.enqueue(marked ? {"0": prefix, [TOOL_ROUND_KEY]: '1'} : {"0": prefix})

                    continue
                }
                return controller.close()
            }

            lastValue = value

            // Every generation key goes on: the consumer turns each into a reroll candidate. Only
            // generation 0 carries the tool-round prefix, since tool rounds read generation 0 alone.
            const chunk:StreamResponseChunk = {"0": arg.liveRunStream ? prefix + content : (prefix ? prefix + '\n\n' : '') + content}
            for(const key in value){
                if(key !== '0' && /^\d+$/.test(key)){
                    chunk[key] = value[key]
                }
            }
            // The last round's finish reason rides on the rebuilt chunk; it is metadata, not a generation.
            if(value[FINISH_REASON_KEY]){
                chunk[FINISH_REASON_KEY] = value[FINISH_REASON_KEY]
            }
            if(marked){
                if(content === ''){
                    chunk[TOOL_ROUND_KEY] = '1'
                }
                else{
                    marked = false
                }
            }
            controller.enqueue(chunk)
        }
    }

    return new ReadableStream<StreamResponseChunk>({
        start(controller) {
            // Not returned: the stream must be able to call `pull` while the loop runs.
            running = run(controller).catch((error) => fail(controller, error))
        },
        pull() {
            wake()
        },
        cancel() {
            cancelled = true
            cancelling.abort()
            wake()
            if(ownedKey !== undefined){
                return
            }
            source.cancel().catch(() => {})
            return running
        }
    })
}