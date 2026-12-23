/**
 * Frozen reference copies of the chat, Gemini and Responses stream readers as they behaved at 1a581ccc3, before the
 * line-join and bare-CR change of #2661: the bodies are verbatim, with the function names changed. They are the oracle of
 * `streamReplayJoinParity.test.ts` and are never edited to match new code. They import only helpers whose bodies that change
 * leaves unchanged.
 */
import { v4 } from 'uuid'
import { extractJSON } from '../../templates/jsonSchema'
import { parseGoogleUsage, parseOpenAIChatUsage, parseResponsesUsage } from '../../../usage/usageParse'
import type { TokenUsage } from '../../../usage/usageTypes'
import type { RunSubject } from '../../chatOrigin'
import type { StreamResponseChunk } from '../request'
import type { OpenAIChatReadRule } from '../openAI/chatBodyParse'
import type { OpenAIChatStreamIo } from '../openAI/chatStreamTransform'
import { FINISH_REASON_KEY, finishReasonOf } from '../finishReason'
import { extractResponsesFunctionCalls, extractResponsesTextWith, type ResponsesReadRule, type ResponsesStreamIo } from '../openAI/responsesStreamTransform'
import type { ResponseFunctionCallItem } from '../openAI/types'
import {
    initGeminiStreamState,
    type GeminiSignatureRecord,
    type GeminiSignatureRule,
    type GeminiStreamIo,
} from '../geminiStreamTransform'

type OpenAIStreamState = {
    readed:{[key:string]:string}
    reasoning:string
    // The last non-null usage object seen on a complete line; a later `usage: null` never erases it.
    usage?:object
}

export function frozenOpenAIChatStreamTransform(
    rule:OpenAIChatReadRule,
    io:OpenAIChatStreamIo,
):TransformStream<Uint8Array, StreamResponseChunk> {
    // Only the incomplete last line crosses a read boundary. Each complete line is folded into
    // `committed` once; the incomplete tail is folded into a throwaway copy.
    let carry:Uint8Array = new Uint8Array([])
    const committed:OpenAIStreamState = {readed: {}, reasoning: ""}
    let doneSnap:OpenAIStreamState|null = null
    let pendingSnap:OpenAIStreamState|null = null
    let reasoningFromStructured = false

    const appendStreamingFragment = (current:string, incoming?:string) => {
        if(!incoming){
            return current
        }
        if(incoming.length > current.length && incoming.startsWith(current)){
            return incoming
        }
        return current + incoming
    }

    const copyState = (state:OpenAIStreamState):OpenAIStreamState => ({readed: {...state.readed}, reasoning: state.reasoning})

    // Emits fresh copies of `state`. It throws exactly where the `[DONE]` and final emissions always
    // threw, before any enqueue.
    const emit = (state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>) => {
        const readed = {...state.readed}
        let reasoningContent = state.reasoning
        const JSONreaded:{[key:string]:string} = {}
        if(rule.deepSeekThinkingOutput && !reasoningFromStructured){
            readed["0"] = readed["0"].replace(/(.*)\<\/think\>/gms, (m, p1) => {
                reasoningContent = p1
                return ""
            })

            if(reasoningContent){
                reasoningContent = reasoningContent.replace(/\<think\>/gm, '')
            }
        }
        if(rule.extractJson !== null && rule.jsonSchema){
            for(const key in readed){
                const extracted = extractJSON(readed[key], rule.extractJson, {subject: io.subject})
                JSONreaded[key] = extracted
            }
            console.log(JSONreaded)
            control.enqueue(JSONreaded)
        }
        else if(reasoningContent){
            const chunk:Record<string,string> = {
                "0": `<Thoughts>\n${reasoningContent}\n</Thoughts>\n${readed["0"] ?? ''}`,
            }
            if(readed["__tool_calls"]){
                chunk["__tool_calls"] = readed["__tool_calls"]
            }
            if(readed[FINISH_REASON_KEY]){
                chunk[FINISH_REASON_KEY] = readed[FINISH_REASON_KEY]
            }
            control.enqueue(chunk)
        }
        else{
            control.enqueue(readed)
        }
    }

    // Folds one line into `state`. A `[DONE]` line emits at once: 'done' when that completed, 'threw' when
    // the emission threw (the throw is swallowed and the state is unchanged).
    // A line takes one optional space after `data:` and loses one trailing CR (CRLF streams); LF stays the only line end.
    const applyLine = (rawLine:string, state:OpenAIStreamState, control:TransformStreamDefaultController<StreamResponseChunk>):'done'|'threw'|'line' => {
        const data = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
        if(data.startsWith("data:")){
            try {
                const rawChunk = data.slice(data.charAt(5) === " " ? 6 : 5)
                if(rawChunk === "[DONE]"){
                    try {
                        emit(state, control)
                    } catch (error) {
                        return 'threw'
                    }
                    return 'done'
                }
                const readed = state.readed
                const parsedChunk = JSON.parse(rawChunk)
                const choices = parsedChunk.choices
                const chunkUsage:unknown = parsedChunk.usage
                if(typeof chunkUsage === 'object' && chunkUsage !== null){
                    state.usage = chunkUsage
                }
                for(const choice of choices){
                    // First in the loop body: a final choice without a delta throws at the read below and must still report its reason.
                    if(typeof choice?.finish_reason === 'string' && choice.finish_reason !== ''){
                        readed[FINISH_REASON_KEY] = choice.finish_reason
                    }
                    const chunk = choice.delta.content ?? choice.text
                    if(chunk){
                        if(rule.multiGen){
                            const ind = choice.index.toString()
                            if(!readed[ind]){
                                readed[ind] = ""
                            }
                            readed[ind] = appendStreamingFragment(readed[ind], chunk)
                        }
                        else{
                            if(!readed["0"]){
                                readed["0"] = ""
                            }
                            readed["0"] = appendStreamingFragment(readed["0"], chunk)
                        }
                    }
                    // Check for tool calls in the delta
                    if(choice?.delta?.tool_calls){
                        if(!readed["__tool_calls"]){
                            readed["__tool_calls"] = JSON.stringify({})
                        }
                        const toolCallsData = JSON.parse(readed["__tool_calls"])

                        for(const toolCall of choice.delta.tool_calls) {
                            const index = toolCall.index ?? 0
                            const toolCallId = toolCall.id

                            // Initialize tool call data if not exists
                            if(!toolCallsData[index]) {
                                toolCallsData[index] = {
                                    id: toolCallId || null,
                                    type: 'function',
                                    function: {
                                        name: null,
                                        arguments: ''
                                    }
                                }
                            }

                            // Update tool call data incrementally
                            if(toolCall.id) {
                                toolCallsData[index].id = toolCall.id
                            }
                            if(toolCall.function?.name) {
                                toolCallsData[index].function.name = toolCall.function.name
                            }
                            if(toolCall.function?.arguments) {
                                toolCallsData[index].function.arguments = appendStreamingFragment(toolCallsData[index].function.arguments, toolCall.function.arguments)
                            }
                        }

                        readed["__tool_calls"] = JSON.stringify(toolCallsData)
                    }
                    const reasoningChunk = choice?.delta?.reasoning_content ?? choice?.delta?.reasoning
                    if(reasoningChunk){
                        reasoningFromStructured = true
                        state.reasoning = appendStreamingFragment(state.reasoning, reasoningChunk)
                    }
                }
            } catch (error) {}
        }
        return 'line'
    }

    return new TransformStream<Uint8Array, StreamResponseChunk>({
        transform(chunk, control) {
            // A `[DONE]` whose emission threw is re-tested first, against the current sticky flag.
            if(pendingSnap){
                try {
                    emit(pendingSnap, control)
                    doneSnap = pendingSnap
                    pendingSnap = null
                    return
                } catch (error) {}
            }
            if(doneSnap){
                try {
                    emit(doneSnap, control)
                } catch (error) {}
                return
            }
            try {
                const combined = new Uint8Array(carry.length + chunk.length);
                combined.set(carry, 0);
                combined.set(chunk, carry.length);
                const lastLF = combined.lastIndexOf(0x0A)
                if(lastLF >= 0){
                    const datas = Buffer.from(combined.subarray(0, lastLF)).toString().split('\n')
                    carry = combined.slice(lastLF + 1)
                    for(const data of datas){
                        const outcome = applyLine(data, committed, control)
                        if(outcome === 'done'){
                            doneSnap = committed
                            return
                        }
                        if(outcome === 'threw' && !pendingSnap){
                            pendingSnap = copyState(committed)
                        }
                    }
                }
                else{
                    carry = combined
                }

                let current = committed
                if(carry.length > 0){
                    current = copyState(committed)
                    if(applyLine(Buffer.from(carry).toString(), current, control) === 'done'){
                        return
                    }
                }
                emit(current, control)
            } catch (error) {

            }
        },
        flush() {
            // Only complete lines are committed, so the tail copy never contributes usage. One report per stream;
            // a stream without parsable usage reports nothing.
            try {
                const usage = parseOpenAIChatUsage(committed.usage)
                if(usage){
                    io.onUsage?.(usage)
                }
            } catch (error) {}
        }
    })
}

/**
 * Applies one complete or incomplete SSE line to `readed`. Returns true for a `[DONE]` line, which ends the
 * stream; a malformed line throws, as `JSON.parse` does. A signature that becomes a token is handed to `onSignature`
 * right before its token is appended; the reader itself writes nothing.
 */
function frozenApplyGeminiLine(
    line:string,
    readed:{[key:string]:string},
    sig:GeminiSignatureRule,
    onSignature?:(record:GeminiSignatureRecord) => void
):boolean {
    // One optional space follows `data:`; a trailing CR is removed by the trim. A bare `data:` is not yet a data line: it
    // is what a read cut right after the colon leaves in the tail, and it must not suppress that read's emission.
    const bare = line === 'data:' || line === 'data:\r';
    if (line.startsWith('data:') && !bare) {
        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') return true;

        const jsonData = JSON.parse(dataStr);

        if (jsonData.candidates?.[0]?.content?.parts) {
            const parts = jsonData.candidates[0].content.parts;
            for (const part of parts) {
                if (part.text) {
                    readed["__thoughts"] += readed["__last_thought"];
                    readed["__last_thought"] = "";
                    if (part.thought){
                        readed["__last_thought"] = part.text;
                    }
                    else {
                        readed["0"] += part.text;
                    }
                    if (part.thoughtSignature) {
                        readed["__sign_text"] = part.thoughtSignature;
                        if(sig.saveSignatures){
                            const sigId = v4()
                            onSignature?.({
                                id: sigId,
                                signature: {
                                    source: sig.signatureSource,
                                    sourceFormat: sig.signatureFormat,
                                    signatures: [{
                                        type: 'text',
                                        content: part.text,
                                    }]
                                }
                            })
                            readed["0"] += `{{inlayeddata::${sigId}}}`;
                        }
                    }
                }
                if (part.functionCall) {
                    const toolCallsData = JSON.parse(readed["__tool_calls"]);
                    toolCallsData.push(part.functionCall);
                    readed["__tool_calls"] = JSON.stringify(toolCallsData);
                    if(part.thoughtSignature){
                        readed["__sign_function"] = part.thoughtSignature;
                        const sigId = v4()

                        if(sig.saveSignatures){
                            onSignature?.({
                                id: sigId,
                                signature: {
                                    source: sig.signatureSource,
                                    sourceFormat: sig.signatureFormat,
                                    signatures: [{
                                        type: 'function',
                                        content: `${part.functionCall.name}(${JSON.stringify(part.functionCall.args)})`,
                                    }]
                                }
                            })
                            readed["0"] += `{{inlayeddata::${sigId}}}`;
                        }
                    }
                }
            }
        }

        if(jsonData.usageMetadata){
            readed['__usageMetadata'] = JSON.stringify(jsonData.usageMetadata)
        }
        if(jsonData.modelStatus){
            readed['__modelStatus'] = JSON.stringify(jsonData.modelStatus)
        }
        const finishReason = finishReasonOf(jsonData.candidates?.[0]?.finishReason)
        if(finishReason !== undefined){
            readed[FINISH_REASON_KEY] = finishReason
        }
    }
    return false
}

export function frozenGeminiStreamTransform(
    rule: GeminiSignatureRule,
    io: GeminiStreamIo,
):TransformStream<Uint8Array, StreamResponseChunk> {
    // Only the incomplete last line is kept between reads: each complete line is folded into `committed`
    // once, and the tail is applied to a copy so it never changes what later reads see.
    let carry = '';
    // A committed `[DONE]` or malformed line ends all emission for good.
    let halted = false;
    const committed = initGeminiStreamState();
    // One decoder per stream, so a character split across chunks is joined instead of replaced.
    const decoder = new TextDecoder();
    return new TransformStream<Uint8Array, StreamResponseChunk>({
        transform(chunk, control) {
            if (halted) return;
            carry += decoder.decode(chunk, {stream: true});
            const lastBreak = carry.lastIndexOf('\n');
            if (lastBreak >= 0) {
                const complete = carry.slice(0, lastBreak).split('\n');
                carry = carry.slice(lastBreak + 1);
                try {
                    for (const line of complete) {
                        if (frozenApplyGeminiLine(line, committed, rule, io.onSignature)) {
                            halted = true;
                            return;
                        }
                    }
                } catch (error) {
                    halted = true;
                    return;
                }
            }

            // The enqueued object is fresh: `wrapToolStream` mutates what it receives.
            const readed = {...committed};
            try {
                if (frozenApplyGeminiLine(carry, readed, rule, io.onSignature)) return;
                control.enqueue(readed)
            } catch (error) {

            }
        },
        flush() {
            carry += decoder.decode();
            // The cumulative usage of the committed lines only, parsed once.
            const rawUsage = committed['__usageMetadata']
            if(rawUsage){
                try {
                    const usage = parseGoogleUsage(JSON.parse(rawUsage))
                    if(usage){
                        io.onUsage?.(usage)
                    }
                } catch (error) {}
            }
        }
    });
}

export function frozenResponsesStreamTransform(rule:ResponsesReadRule, io:ResponsesStreamIo):TransformStream<Uint8Array, StreamResponseChunk>{
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let reasoning = ''
    let error = ''
    let completedUsage:unknown = null
    // The provider's end state of the response: the completed status, or the reason an incomplete response stopped.
    let stopReason = ''
    const calls:Record<string, ResponseFunctionCallItem> = {}

    const appendReasoning = (incoming?:string) => {
        if(!incoming){
            return
        }
        if(reasoning.endsWith(incoming)){
            return
        }
        if(reasoning){
            reasoning += "\n\n"
        }
        reasoning += incoming
    }

    const emit = (controller:TransformStreamDefaultController<StreamResponseChunk>) => {
        let result = text
        if(reasoning){
            result = `<Thoughts>\n\n${reasoning}\n\n</Thoughts>\n${result}`
        }
        if(rule.extractJson !== null && rule.jsonSchema){
            result = extractJSON(result, rule.extractJson, {subject: io.subject})
        }
        const chunk:Record<string,string> = { "0": error || result }
        if(Object.keys(calls).length > 0){
            chunk["__tool_calls"] = JSON.stringify(calls)
        }
        if(stopReason){
            chunk[FINISH_REASON_KEY] = stopReason
        }
        controller.enqueue(chunk)
    }

    const applyEvent = (event:any) => {
        const type = event?.type
        if(type === 'response.output_text.delta' || type === 'response.refusal.delta'){
            text += event.delta ?? ''
        }
        else if(type === 'response.output_text.done' && event.text && !text.endsWith(event.text)){
            text = event.text
        }
        else if(type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning_text.delta' || type === 'response.reasoning.delta'){
            appendReasoning(event.delta)
        }
        else if(type === 'response.reasoning_summary_text.done' || type === 'response.reasoning_text.done'){
            if(event.text && !reasoning.endsWith(event.text)){
                reasoning = event.text
            }
        }
        else if(type === 'response.function_call_arguments.delta'){
            const key = event.call_id ?? event.item_id ?? event.output_index?.toString() ?? '0'
            calls[key] ??= { type: 'function_call', call_id: event.call_id ?? key, name: '', arguments: '' }
            calls[key].arguments += event.delta ?? ''
        }
        else if(type === 'response.output_item.done' && event.item?.type === 'function_call'){
            if(event.item.id){
                delete calls[event.item.id]
            }
            calls[event.item.call_id] = {
                type: 'function_call',
                call_id: event.item.call_id,
                name: event.item.name,
                arguments: event.item.arguments ?? '',
                status: event.item.status
            }
        }
        else if(type === 'response.failed' || type === 'response.error' || type === 'error'){
            error = JSON.stringify(event.error ?? event)
        }
        else if(type === 'response.incomplete'){
            stopReason = finishReasonOf(event.response?.incomplete_details?.reason) ?? 'incomplete'
        }
        else if(type === 'response.completed'){
            stopReason = finishReasonOf(event.response?.status) ?? 'completed'
            completedUsage = event.response?.usage
            const finalText = extractResponsesTextWith(event.response, rule, io.subject)
            if(finalText){
                text = finalText
                if(finalText.startsWith('<Thoughts>')){
                    reasoning = ''
                }
            }
            for(const call of extractResponsesFunctionCalls(event.response)){
                calls[call.call_id] = call
            }
        }
    }

    const processBufferedEvents = (controller:TransformStreamDefaultController<StreamResponseChunk>, final = false) => {
        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() ?? ''
        if(final && buffer.trim()){
            events.push(buffer)
            buffer = ''
        }

        let emitted = false
        for(const rawEvent of events){
            const dataLines = rawEvent.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.replace(/^data:\s?/, ''))
            if(dataLines.length === 0){
                continue
            }
            const data = dataLines.join('\n')
            if(data === '[DONE]'){
                emit(controller)
                emitted = true
                continue
            }
            try{
                applyEvent(JSON.parse(data))
            }
            catch{}
            emit(controller)
            emitted = true
        }
        return emitted
    }

    // One report per HTTP response that carries usage; an unparsable usage reports nothing.
    const reportUsage = () => {
        try{
            const usage = parseResponsesUsage(completedUsage)
            if(usage){
                io.onUsage?.(usage)
            }
        }
        catch{}
    }

    return new TransformStream<Uint8Array, StreamResponseChunk>({
        transform(chunk, controller) {
            buffer += decoder.decode(chunk, { stream: true })
            processBufferedEvents(controller)
        },
        flush(controller) {
            buffer += decoder.decode()
            const emitted = processBufferedEvents(controller, true)
            reportUsage()
            if(!emitted){
                emit(controller)
            }
        }
    })
}

/** The feed of `replayGeminiStream` at 1a581ccc3: one write per LF-terminated line, then the unterminated rest. */
export function frozenGeminiLfWrites(bytes: Uint8Array): Uint8Array[] {
    const writes: Uint8Array[] = []
    let from = 0
    for (let at = bytes.indexOf(0x0A, from); at !== -1; at = bytes.indexOf(0x0A, from)) {
        writes.push(bytes.subarray(from, at + 1))
        from = at + 1
    }
    if (from < bytes.length) {
        writes.push(bytes.subarray(from))
    }
    return writes
}
